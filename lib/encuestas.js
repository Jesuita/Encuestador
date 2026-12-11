// Reglas compartidas por las funciones públicas: qué ve el vecino, cómo se validan las respuestas
// y qué resultados se pueden publicar sin comprometer el anonimato.

export const UMBRAL_MIN = 5;
export const allQ = s => (s.secciones || []).flatMap(sec => sec.preguntas || []);
// Las preguntas electorales se publican solo si la encuesta lo habilita (portada.electorales):
// quien la arma decide, por ejemplo para no publicarlas durante la veda.
export const esPreguntaElectoral = q => q.modelo === "continuidad" || /vot(o|ar|ar[ií]as?|ar[ií]a)|elecci[oó]n|candidat/i.test(q.texto || "");
const oculta = s => q => esPreguntaElectoral(q) && !portada(s).electorales;
export const umbrales = s => {
  const u = (s.config && s.config.participacion && s.config.participacion.umbral) || {};
  return { total: Math.max(UMBRAL_MIN, +u.total || 20), barrio: Math.max(UMBRAL_MIN, +u.barrio || 20) };
};
export const portada = s => ({ visible: false, resultados: false, electorales: false, ...((s.config && s.config.portada) || {}) });
// Cuentan como reales las respuestas web que no quedaron marcadas para revisar.
const esReal = r => (r.origen || "web") === "web" && !r.revisar;

// Lo que se manda al navegador del vecino: sin notas internas del asistente ni datos de trabajo de campo.
export function encuestaPublica(fila) {
  const s = fila.datos || {};
  const c = s.config || {};
  return {
    id: fila.id, codigo: fila.codigo, estado: fila.estado, nombre: s.nombre, descripcion: s.descripcion || "",
    dataset: false, secciones: s.secciones || [],
    config: { inicio: c.inicio, fin: c.fin, objetivo: c.objetivo, unico: c.unico !== false, acceso: c.acceso === "invitacion" ? "invitacion" : "abierta", residencia: !!c.residencia, participacion: c.participacion || {}, portada: portada(s), alias: typeof c.alias === "string" ? c.alias : undefined },
    respuestas: [],
  };
}

export function conteo(s, filas) {
  const reales = filas.filter(esReal), qb = allQ(s).find(q => q.perfil === "barrio"), porBarrio = {};
  if (qb) reales.forEach(r => { const n = qb.opciones[r.a && r.a[qb.id]]; if (n) porBarrio[n] = (porBarrio[n] || 0) + 1; });
  return { total: reales.length, porBarrio };
}

// Igual que conteo(), pero con los números calculados en la base (sin traer todas las respuestas).
export async function conteoDeBase(db, fila) {
  const qb = allQ(fila.datos || {}).find(q => q.perfil === "barrio");
  const c = await db.conteoEncuesta(fila.id, qb ? qb.id : null), porBarrio = {};
  if (qb) Object.entries(c.porOpcion).forEach(([i, n]) => { const nom = qb.opciones[+i]; if (nom) porBarrio[nom] = (porBarrio[nom] || 0) + n; });
  return { total: c.total, porBarrio };
}

// ---------- Validación ----------
const entero = (v, max) => Number.isInteger(v) && v >= 0 && v < max;
export function limpiarRespuesta(s, a) {
  if (!a || typeof a !== "object" || Array.isArray(a)) return null;
  const out = {};
  for (const q of allQ(s)) {
    const v = a[q.id], n = (q.opciones || []).length;
    if (v === undefined || v === null || v === "") continue;
    if (q.tipo === "unica" || q.tipo === "lista") { if (entero(v, n)) out[q.id] = v; }
    else if (q.tipo === "multiple") { if (Array.isArray(v)) { const x = [...new Set(v)].filter(i => entero(i, n)); if (x.length) out[q.id] = x; } }
    else if (q.tipo === "escala") {
      const items = Math.max(1, n);
      // 0 = «No hay», «No sé» o «No lo uso» (si la pregunta lo ofrece): cuenta como respondida y no entra en el promedio.
      if (Array.isArray(v) && v.length === items) out[q.id] = v.map(x => (Number.isInteger(x) && x >= 1 && x <= 5 ? x : x === 0 && q.sinDato ? 0 : null));
    }
    else if (q.tipo === "reparto") {
      if (Array.isArray(v) && v.length === n && v.every(x => Number.isInteger(x) && x >= 0 && x <= 100 && x % 5 === 0) && v.reduce((t, x) => t + x, 0) === 100) out[q.id] = v;
    }
    else if (q.tipo === "mapa") {
      if (v && typeof v === "object" && Number.isFinite(v.x) && Number.isFinite(v.y) && typeof v.b === "string" && v.b.length <= 80)
        out[q.id] = { x: Math.round(v.x * 10) / 10, y: Math.round(v.y * 10) / 10, b: v.b };
    }
    else if (q.tipo === "texto") { if (typeof v === "string" && v.trim()) out[q.id] = v.trim().slice(0, 1000); }
  }
  return Object.keys(out).length ? out : null;
}

// ---------- Control de calidad ----------
// Señales de una respuesta sospechosa. No se rechaza: se guarda marcada, queda fuera de los resultados
// y el equipo decide en el panel si cuenta o se descarta.
export const LIMITE_CONEXION = 30; // por defecto, respuestas por día desde una misma conexión
export const RAFAGA = { minutos: 10, max: 2 }; // más de 2 en 10 minutos desde la misma conexión
export const limiteConexion = s => { const v = Math.round(+((s.config || {}).limiteConexion)); return Number.isFinite(v) && v >= 3 ? Math.min(v, 1000) : LIMITE_CONEXION; };
// País y provincia de la conexión, como los informa Vercel: «AR-X» (Córdoba), «AR» o «US». Solo eso: nunca la IP
// ni la ciudad. Es aproximado: los celulares suelen salir a internet por Córdoba capital o Buenos Aires.
export function zonaDe(request) {
  const pais = (request.headers.get("x-vercel-ip-country") || "").toUpperCase().slice(0, 2);
  const prov = (request.headers.get("x-vercel-ip-country-region") || "").toUpperCase().slice(0, 3);
  if (!/^[A-Z]{2}$/.test(pais)) return null;
  return /^[A-Z0-9]{1,3}$/.test(prov) ? `${pais}-${prov}` : pais;
}
export function senalesSospecha(s, a, { segundos, recientes, zona }) {
  const c = s.config || {}, out = [];
  const minSeg = Math.max(0, +c.minSeg || 0);
  if (minSeg && Number.isFinite(segundos) && segundos >= 0 && segundos < minSeg) out.push("rapida");
  if (c.straight !== false) {
    // Mismo puntaje en todos los ítems de todas las escalas (al menos 5 ítems contestados)
    const vals = allQ(s).filter(q => q.tipo === "escala" && !q.perfil).flatMap(q => Array.isArray(a[q.id]) ? a[q.id].filter(x => Number.isInteger(x) && x >= 1) : []);
    if (vals.length >= 5 && vals.every(v => v === vals[0])) out.push("plana");
  }
  if (recientes >= RAFAGA.max) out.push("rafaga");
  // Desde fuera del país: casi nunca es un vecino (o usa una VPN). Otra provincia no se marca: los celulares
  // de Córdoba muchas veces figuran en Buenos Aires.
  if (zona && !zona.startsWith("AR")) out.push("exterior");
  return out;
}

// ---------- «Así respondieron tus vecinos» (al terminar) ----------
export function resultadosVecino(s, filas, a) {
  const reales = filas.filter(esReal), u = umbrales(s), qb = allQ(s).find(q => q.perfil === "barrio");
  const barrioIdx = qb && a ? a[qb.id] : undefined, barrio = qb && Number.isInteger(barrioIdx) ? qb.opciones[barrioIdx] || null : null;
  const delBarrio = barrio ? reales.filter(r => r.a && r.a[qb.id] === barrioIdx) : null;
  const info = { nTotal: reales.length, nBarrio: delBarrio ? delBarrio.length : null, barrio, u, ambito: null, items: [] };
  let rows = null;
  if (delBarrio && delBarrio.length >= u.barrio) { rows = delBarrio; info.ambito = barrio; }
  else if (reales.length >= u.total) { rows = reales; info.ambito = "todo el municipio"; }
  if (!rows) return info;
  allQ(s).filter(q => !q.perfil && (q.tipo === "unica" || q.tipo === "lista") && q.opciones.length <= 8 && !oculta(s)(q)).slice(0, 3).forEach(q => {
    const c = q.opciones.map(() => 0); let n = 0;
    rows.forEach(r => { const i = r.a && r.a[q.id]; if (entero(i, c.length)) { c[i]++; n++; } });
    if (n) info.items.push({ qid: q.id, texto: q.texto, ops: q.opciones, pct: c.map(x => x / n), n });
  });
  return info;
}

// ---------- Resultados publicados en la página principal ----------
export function resultadosDisponibles(s, nReales) {
  return portada(s).resultados && nReales >= umbrales(s).total;
}
export function resultadosPublicos(s, filas) {
  const reales = filas.filter(esReal), preguntas = [];
  allQ(s).filter(q => !q.perfil && !oculta(s)(q)).forEach(q => {
    const ops = q.opciones || [];
    const vals = reales.map(r => r.a && r.a[q.id]).filter(v => v !== undefined && v !== null);
    if (q.tipo === "unica" || q.tipo === "lista" || q.tipo === "multiple") {
      const c = ops.map(() => 0); let n = 0;
      vals.forEach(v => { const xs = q.tipo === "multiple" ? (Array.isArray(v) ? v : []) : [v]; const ok = xs.filter(i => entero(i, c.length)); if (ok.length) { n++; ok.forEach(i => c[i]++); } });
      if (n) preguntas.push({ tipo: q.tipo, texto: q.texto, n, ops: ops.map((o, i) => ({ o, pct: c[i] / n })) });
    } else if (q.tipo === "escala") {
      const items = ops.length ? ops : [null];
      const res = items.map((it, k) => { const xs = vals.map(v => Array.isArray(v) ? v[k] : null).filter(x => Number.isInteger(x) && x >= 1); return { o: it, n: xs.length, prom: xs.length ? xs.reduce((t, x) => t + x, 0) / xs.length : null }; });
      const n = Math.max(0, ...res.map(r => r.n));
      if (n) preguntas.push({ tipo: "escala", texto: q.texto, n, ops: res });
    } else if (q.tipo === "reparto") {
      const ok = vals.filter(v => Array.isArray(v) && v.length === ops.length);
      if (ok.length) preguntas.push({ tipo: "reparto", texto: q.texto, n: ok.length, ops: ops.map((o, i) => ({ o, prom: ok.reduce((t, v) => t + (+v[i] || 0), 0) / ok.length })) });
    }
    // Texto libre y mapa no se publican: una frase o un punto en el mapa pueden identificar a quien respondió.
  });
  return { n: reales.length, preguntas };
}

// Tarjeta para la página principal.
export function resumen(fila, nReales) {
  const s = fila.datos || {};
  return {
    codigo: fila.codigo, estado: fila.estado, nombre: s.nombre, descripcion: s.descripcion || "",
    preguntas: allQ(s).length, fin: s.config && s.config.fin, n: nReales,
    resultados: resultadosDisponibles(s, nReales),
    faltan: Math.max(0, umbrales(s).total - nReales),
  };
}
