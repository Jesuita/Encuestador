// Acceso a datos. En Vercel usa Supabase por su API REST (sin dependencias) con la clave de servicio,
// que nunca sale del servidor. Para probar en la computadora, PULSO_DB_ARCHIVO guarda todo en un JSON.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { randomUUID } from "node:crypto";

const URL_SB = (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "").trim().replace(/\/+$/, "").replace(/\/rest\/v1$/i, ""); // tolera que peguen la URL de la API
const KEY_SB = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || "";
const ARCHIVO = process.env.PULSO_DB_ARCHIVO || "";

export const baseConfigurada = () => !!((URL_SB && KEY_SB) || ARCHIVO);

export class ErrorBase extends Error {
  constructor(mensaje, codigo) { super(mensaje); this.codigo = codigo; }
}

// ---------- Supabase (PostgREST) ----------
function cabeceras(extra = {}) {
  const h = { apikey: KEY_SB, "content-type": "application/json", ...extra };
  if (!KEY_SB.startsWith("sb_")) h.authorization = `Bearer ${KEY_SB}`; // las claves nuevas (sb_secret_…) van solo en apikey
  return h;
}
async function sb(ruta, { method = "GET", body, headers } = {}) {
  const r = await fetch(`${URL_SB}/rest/v1/${ruta}`, { method, headers: cabeceras(headers), body: body === undefined ? undefined : JSON.stringify(body) });
  if (!r.ok) {
    const t = await r.text().catch(() => "");
    // 42703 / PGRST204: falta una columna (la base es de antes de una actualización del esquema)
    if (/42703|PGRST204/.test(t)) throw new ErrorBase(`Falta una columna en Supabase: ${t.slice(0, 200)}`, "sin_columna");
    // 42P01 / PGRST205: la tabla no existe (falta correr supabase/esquema.sql)
    if (/42P01|PGRST205|PGRST202|does not exist|Could not find the (table|function)/i.test(t)) throw new ErrorBase("Faltan las tablas en Supabase: corré supabase/esquema.sql.", "sin_tablas");
    const e = new ErrorBase(`Error de la base (${r.status}): ${t.slice(0, 200)}`, "base");
    e.status = r.status; e.pgcode = (/"code"\s*:\s*"([^"]+)"/.exec(t) || [])[1] || null;
    throw e;
  }
  return r;
}

// Diagnóstico sin datos sensibles: qué tipo de clave hay cargada y si la dirección tiene la forma esperada.
export function diagnosticoConfig() {
  let clave = KEY_SB ? "otra" : "falta";
  if (KEY_SB.startsWith("sb_secret_")) clave = "sb_secret";
  else if (KEY_SB.startsWith("sb_publishable_")) clave = "sb_publishable (pública: no sirve)";
  else if (KEY_SB.split(".").length === 3) {
    try { const rol = JSON.parse(Buffer.from(KEY_SB.split(".")[1], "base64url").toString()).role; clave = `jwt rol=${rol}${rol === "service_role" ? "" : " (no sirve)"}`; } catch { clave = "jwt ilegible"; }
  }
  const url = !URL_SB ? "falta" : /^https:\/\/[a-z0-9]+\.supabase\.co$/.test(URL_SB) ? "ok" : "forma rara (debe ser https://xxxx.supabase.co)";
  return { url, clave, variable_clave: process.env.SUPABASE_SERVICE_ROLE_KEY ? "SUPABASE_SERVICE_ROLE_KEY" : process.env.SUPABASE_SECRET_KEY ? "SUPABASE_SECRET_KEY" : "ninguna" };
}
async function sbTodo(ruta) { // pagina de a 1000 filas (límite por defecto de Supabase)
  const out = [];
  for (let desde = 0; ; desde += 1000) {
    const r = await sb(ruta, { headers: { range: `${desde}-${desde + 999}`, "range-unit": "items" } });
    const filas = await r.json(); out.push(...filas);
    if (filas.length < 1000) return out;
  }
}
const q = encodeURIComponent;

// ---------- Archivo local (solo desarrollo) ----------
function leer() {
  if (!existsSync(ARCHIVO)) return { organizaciones: [], encuestas: [], respuestas: [], ajustes: {} };
  const d = JSON.parse(readFileSync(ARCHIVO, "utf8")); d.organizaciones ||= []; return d;
}
function escribir(d) { writeFileSync(ARCHIVO, JSON.stringify(d)); }

// ---------- Operaciones ----------
export async function verificar() {
  if (ARCHIVO) return true;
  await sb("encuestas?select=id&limit=1"); await sb("respuestas?select=id&limit=1"); await sb("ajustes?select=clave&limit=1"); await sb("organizaciones?select=id&limit=1");
  return true;
}

// ---------- Organizaciones ----------
const COLS_O = "id,slug,nombre,tipo,config,marca,verificada,creada";
export async function listarOrganizaciones() {
  if (ARCHIVO) return [...leer().organizaciones].sort((a, b) => (a.creada < b.creada ? -1 : 1));
  return sbTodo(`organizaciones?select=${COLS_O}&order=creada.asc`);
}
export async function organizacion(id) {
  if (ARCHIVO) return leer().organizaciones.find(o => o.id === id) || null;
  const r = await sb(`organizaciones?select=${COLS_O}&id=eq.${q(id)}&limit=1`); return (await r.json())[0] || null;
}
export async function organizacionPorSlug(slug) {
  if (ARCHIVO) return leer().organizaciones.find(o => o.slug === slug) || null;
  const r = await sb(`organizaciones?select=${COLS_O}&slug=eq.${q(slug)}&limit=1`); return (await r.json())[0] || null;
}
export async function crearOrganizacion(o) {
  const fila = { id: o.id, slug: o.slug, nombre: o.nombre, tipo: o.tipo || "municipio", config: o.config || null, verificada: !!o.verificada, creada: new Date().toISOString(), actualizada: new Date().toISOString() };
  if (ARCHIVO) {
    const d = leer(); if (d.organizaciones.some(x => x.slug === fila.slug)) throw new ErrorBase("Esa dirección ya la usa otra organización.", "slug");
    d.organizaciones.push(fila); escribir(d); return fila;
  }
  await sb("organizaciones", { method: "POST", body: fila, headers: { prefer: "return=minimal" } }); return fila;
}
// cambios: { nombre?, tipo?, slug?, config?, marca? }
export async function actualizarOrganizacion(id, cambios) {
  const c = { ...cambios, actualizada: new Date().toISOString() };
  if (ARCHIVO) {
    const d = leer(), o = d.organizaciones.find(x => x.id === id); if (!o) return;
    if (c.slug && d.organizaciones.some(x => x.slug === c.slug && x.id !== id)) throw new ErrorBase("Esa dirección ya la usa otra organización.", "slug");
    Object.assign(o, c); escribir(d); return;
  }
  await sb(`organizaciones?id=eq.${q(id)}`, { method: "PATCH", body: c, headers: { prefer: "return=minimal" } });
}
// Encuestas de antes de las organizaciones: pasan a la indicada.
export async function asignarEncuestasSinOrg(orgId) {
  if (ARCHIVO) { const d = leer(); let n = 0; d.encuestas.forEach(e => { if (!e.org_id) { e.org_id = orgId; n++; } }); if (n) escribir(d); return; }
  const r = await sb("encuestas?select=id&org_id=is.null&limit=1");
  if ((await r.json()).length) await sb("encuestas?org_id=is.null", { method: "PATCH", body: { org_id: orgId }, headers: { prefer: "return=minimal" } });
}

// ---------- Encuestas ----------
const COLS_E = "id,org_id,codigo,estado,datos,actualizada";
export async function listarEncuestas(orgId) {
  if (ARCHIVO) return leer().encuestas.filter(e => !orgId || e.org_id === orgId);
  return sbTodo(`encuestas?select=${COLS_E}${orgId ? `&org_id=eq.${q(orgId)}` : ""}&order=creada.desc`);
}
export async function hayEncuestas() {
  if (ARCHIVO) return leer().encuestas.length > 0;
  const r = await sb("encuestas?select=id&limit=1"); return (await r.json()).length > 0;
}

export async function encuestaPorCodigo(codigo) {
  if (ARCHIVO) return leer().encuestas.find(e => e.codigo === codigo) || null;
  const r = await sb(`encuestas?select=${COLS_E}&codigo=eq.${q(codigo)}&limit=1`);
  return (await r.json())[0] || null;
}
// Link corto elegido por el equipo (pulso.uno/e/<alias>): se guarda en datos.config.alias
export async function encuestaPorAlias(alias) {
  if (ARCHIVO) return leer().encuestas.find(e => e.datos && e.datos.config && e.datos.config.alias === alias) || null;
  const r = await sb(`encuestas?select=${COLS_E}&datos->config->>alias=eq.${q(alias)}&limit=1`);
  return (await r.json())[0] || null;
}
export async function encuestaPorId(id) {
  if (ARCHIVO) return leer().encuestas.find(e => e.id === id) || null;
  const r = await sb(`encuestas?select=${COLS_E}&id=eq.${q(id)}&limit=1`);
  return (await r.json())[0] || null;
}

export async function guardarEncuesta(e) {
  const fila = { id: e.id, org_id: e.org_id, codigo: e.codigo || null, estado: e.estado, datos: e.datos, actualizada: new Date().toISOString() };
  if (!fila.org_id) delete fila.org_id; // no se le quita la organización a una encuesta existente
  if (ARCHIVO) {
    const d = leer(), i = d.encuestas.findIndex(x => x.id === e.id);
    if (fila.codigo && d.encuestas.some(x => x.codigo === fila.codigo && x.id !== e.id)) throw new ErrorBase("Ese código ya lo usa otra encuesta.", "codigo");
    if (i >= 0) d.encuestas[i] = { ...d.encuestas[i], ...fila }; else d.encuestas.unshift({ ...fila, creada: fila.actualizada });
    escribir(d); return;
  }
  await sb("encuestas?on_conflict=id", { method: "POST", body: fila, headers: { prefer: "resolution=merge-duplicates,return=minimal" } });
}

export async function borrarEncuesta(id) {
  if (ARCHIVO) { const d = leer(); d.encuestas = d.encuestas.filter(x => x.id !== id); d.respuestas = d.respuestas.filter(x => x.encuesta_id !== id); d.invitaciones = (d.invitaciones || []).filter(x => x.encuesta_id !== id); d.invitados = (d.invitados || []).filter(x => x.encuesta_id !== id); escribir(d); return; }
  await sb(`encuestas?id=eq.${q(id)}`, { method: "DELETE", headers: { prefer: "return=minimal" } });
}

// Columnas opcionales de «respuestas», agregadas después de la primera versión del esquema:
// revisar (respuesta sospechosa que queda fuera de los resultados) y zona (país y provincia de la conexión, «AR-X»).
// Si la base todavía no las tiene, todo sigue funcionando sin ellas hasta que se corra el esquema.
const OPCIONALES = ["revisar", "zona"], FALTAN = new Set();
export const columnaRevisar = () => ARCHIVO ? true : !FALTAN.has("revisar");
// Ejecuta fn(columnas disponibles); si la base avisa que falta una, la saca y reintenta.
async function conOpcionales(fn) {
  for (let i = 0; i <= OPCIONALES.length; i++) {
    const cols = OPCIONALES.filter(c => !FALTAN.has(c));
    try { return await fn(cols); } catch (e) {
      const falta = e instanceof ErrorBase && e.codigo === "sin_columna" ? cols.find(c => e.message.includes(c)) : null;
      if (!falta) throw e;
      FALTAN.add(falta);
    }
  }
}
const COLS_R = "id,encuesta_id,a,canal,origen,creada";
const selR = cols => [COLS_R, ...cols].join(",");
export async function respuestasDe(encuestaId) {
  if (ARCHIVO) return leer().respuestas.filter(r => r.encuesta_id === encuestaId);
  return conOpcionales(cols => sbTodo(`respuestas?select=${selR(cols)}&encuesta_id=eq.${q(encuestaId)}&order=creada.asc`));
}
// Cuándo llegó la última respuesta real (web y no marcada para revisar), o null
export async function ultimaRespuesta(encuestaId) {
  const real = r => (r.origen || "web") === "web" && !r.revisar;
  if (ARCHIVO) { const rs = leer().respuestas.filter(r => r.encuesta_id === encuestaId && real(r)); return rs.length ? rs.map(r => r.creada).sort().pop() : null; }
  const filas = await conOpcionales(cols => sbTodo(`respuestas?select=creada,origen${cols.includes("revisar") ? ",revisar" : ""}&encuesta_id=eq.${q(encuestaId)}&origen=eq.web&order=creada.desc&limit=10`));
  const f = filas.find(real); return f ? f.creada : null;
}
// Cuántas respuestas reales llegaron desde un momento (hasta 1000: alcanza para el gancho «N respuestas hoy»)
export async function respuestasDesde(encuestaId, iso) {
  const real = r => (r.origen || "web") === "web" && !r.revisar;
  if (ARCHIVO) return leer().respuestas.filter(r => r.encuesta_id === encuestaId && real(r) && r.creada >= iso).length;
  const filas = await conOpcionales(cols => sbTodo(`respuestas?select=origen${cols.includes("revisar") ? ",revisar" : ""}&encuesta_id=eq.${q(encuestaId)}&origen=eq.web&creada=gte.${q(iso)}&limit=1000`));
  return filas.filter(real).length;
}
// Respuestas de varias encuestas (las de una organización en el panel)
export async function respuestasDeEncuestas(ids) {
  if (!ids.length) return [];
  if (ARCHIVO) { const set = new Set(ids); return leer().respuestas.filter(r => set.has(r.encuesta_id)); }
  const out = [];
  for (let i = 0; i < ids.length; i += 50) {
    const lista = ids.slice(i, i + 50).map(q).join(",");
    const ruta = cols => `respuestas?select=${cols}&encuesta_id=in.(${lista})&order=creada.asc`;
    out.push(...await conOpcionales(cols => sbTodo(ruta(selR(cols)))));
  }
  return out;
}

// Conteo de respuestas reales de una encuesta, calculado en la base: { total, porOpcion: { "3": 12, ... } }
export async function conteoEncuesta(encuestaId, preguntaId) {
  let filas;
  if (ARCHIVO) {
    const m = {};
    leer().respuestas.filter(r => r.encuesta_id === encuestaId && (r.origen || "web") === "web" && !r.revisar).forEach(r => {
      const k = preguntaId && r.a && r.a[preguntaId] !== undefined && r.a[preguntaId] !== null ? String(r.a[preguntaId]) : null; m[k] = (m[k] || 0) + 1;
    });
    filas = Object.entries(m).map(([opcion, n]) => ({ opcion: opcion === "null" ? null : opcion, n }));
  } else {
    const r = await sb("rpc/conteo_respuestas", { method: "POST", body: { p_encuesta: encuestaId, p_pregunta: preguntaId || null } });
    filas = await r.json();
  }
  const porOpcion = {}; let total = 0;
  filas.forEach(f => { total += +f.n; if (f.opcion !== null) porOpcion[f.opcion] = +f.n; });
  return { total, porOpcion };
}

// filas: [{ a, canal, origen, huella, revisar?, zona?, creada? }] → devuelve los ids en el mismo orden
export async function insertarRespuestas(encuestaId, filas) {
  const rows = filas.map(f => ({ id: randomUUID(), encuesta_id: encuestaId, a: f.a, canal: f.canal || "Online", origen: f.origen || "web", huella: f.huella || null,
    creada: f.creada || new Date().toISOString(), ...(f.revisar ? { revisar: f.revisar } : {}), ...(f.zona ? { zona: f.zona } : {}) }));
  if (ARCHIVO) { const d = leer(); d.respuestas.push(...rows); escribir(d); return rows.map(r => r.id); }
  const usa = OPCIONALES.filter(c => rows.some(r => r[c]));
  const enviar = rs => (async () => { for (let i = 0; i < rs.length; i += 500) await sb("respuestas", { method: "POST", body: rs.slice(i, i + 500), headers: { prefer: "return=minimal" } }); })();
  if (!usa.length) await enviar(rows);
  else await conOpcionales(cols => enviar(rows.map(r => { const x = { ...r }; OPCIONALES.forEach(c => { if (!cols.includes(c)) delete x[c]; }); return x; })));
  return rows.map(r => r.id);
}

// Decisión del equipo sobre respuestas marcadas: null = cuenta normalmente, "descartada" = queda fuera.
export async function marcarRevision(encuestaId, ids, valor) {
  if (!ids.length) return;
  if (ARCHIVO) { const d = leer(), set = new Set(ids); d.respuestas.forEach(r => { if (r.encuesta_id === encuestaId && set.has(r.id)) { if (valor) r.revisar = valor; else delete r.revisar; } }); escribir(d); return; }
  for (let i = 0; i < ids.length; i += 200)
    await sb(`respuestas?encuesta_id=eq.${q(encuestaId)}&id=in.(${ids.slice(i, i + 200).map(q).join(",")})`, { method: "PATCH", body: { revisar: valor }, headers: { prefer: "return=minimal" } });
}

export async function contarHuella(encuestaId, huella, desdeISO) {
  if (ARCHIVO) return leer().respuestas.filter(r => r.encuesta_id === encuestaId && r.huella === huella && r.creada >= desdeISO).length;
  const r = await sb(`respuestas?select=id&encuesta_id=eq.${q(encuestaId)}&huella=eq.${q(huella)}&creada=gte.${q(desdeISO)}`,
    { headers: { prefer: "count=exact", range: "0-0", "range-unit": "items" } });
  const m = /\/(\d+)$/.exec(r.headers.get("content-range") || ""); return m ? +m[1] : 0;
}

export async function leerAjuste(clave) {
  if (ARCHIVO) return leer().ajustes[clave] ?? null;
  const r = await sb(`ajustes?select=valor&clave=eq.${q(clave)}&limit=1`);
  const f = (await r.json())[0]; return f ? f.valor : null;
}
export async function guardarAjuste(clave, valor) {
  if (ARCHIVO) { const d = leer(); d.ajustes[clave] = valor; escribir(d); return; }
  await sb("ajustes?on_conflict=clave", { method: "POST", body: { clave, valor, actualizada: new Date().toISOString() }, headers: { prefer: "resolution=merge-duplicates,return=minimal" } });
}

// ---------- Visitas ----------
// Una por navegador y por día (eso lo cuida la página). Sin nada de la persona: solo día, qué página y cuántas.
const diaAR = () => new Date(Date.now() - 3 * 36e5).toISOString().slice(0, 10); // el día en hora argentina
export async function sumarVisita(clave) {
  const dia = diaAR();
  if (ARCHIVO) { const d = leer(); d.visitas ||= {}; d.visitas[dia + "|" + clave] = (d.visitas[dia + "|" + clave] || 0) + 1; escribir(d); return; }
  try { await sb("rpc/sumar_visita", { method: "POST", body: { p_clave: clave, p_dia: dia } }); }
  catch (e) {
    if (e.codigo !== "sin_tablas") throw e;
    // Mientras no se corra la parte nueva de supabase/esquema.sql: en ajustes (si llegan dos juntas puede perderse una)
    const k = "visitas:" + clave, v = (await leerAjuste(k)) || {}; v[dia] = (v[dia] || 0) + 1; await guardarAjuste(k, v);
  }
}
// { clave: { "AAAA-MM-DD": n } } para las claves pedidas (de la tabla y de lo que haya quedado en ajustes)
export async function visitasDe(claves) {
  const out = {}, sumar = (c, dia, n) => { (out[c] ||= {})[dia] = (out[c][dia] || 0) + n; };
  if (!claves.length) return out;
  if (ARCHIVO) { Object.entries(leer().visitas || {}).forEach(([k, n]) => { const c = k.slice(11); if (claves.includes(c)) sumar(c, k.slice(0, 10), n); }); return out; }
  const lista = cs => q("(" + cs.map(c => '"' + c + '"').join(",") + ")");
  try { (await sbTodo(`visitas?select=dia,clave,n&clave=in.${lista(claves)}`)).forEach(f => sumar(f.clave, f.dia, +f.n)); }
  catch (e) { if (e.codigo !== "sin_tablas") throw e; }
  const r = await sb(`ajustes?select=clave,valor&clave=in.${lista(claves.map(c => "visitas:" + c))}`);
  (await r.json()).forEach(f => Object.entries(f.valor || {}).forEach(([dia, n]) => sumar(f.clave.slice(8), dia, +n || 0)));
  return out;
}

// { encuestaId: cantidad de respuestas reales } (sin pruebas, simuladas ni marcadas para revisar)
export async function conteosReales() {
  if (!ARCHIVO) {
    const r = await sb("rpc/conteo_por_encuesta", { method: "POST", body: {} });
    const out = {}; (await r.json()).forEach(f => { out[f.encuesta_id] = +f.n; }); return out;
  }
  const out = {}; leer().respuestas.forEach(r => { if ((r.origen || "web") === "web" && !r.revisar) out[r.encuesta_id] = (out[r.encuesta_id] || 0) + 1; }); return out;
}

// ---------- Invitaciones (encuestas por invitación) ----------
// invitaciones: { id (hash del token), encuesta_id, lote, invitado_id, usada, creada }. Nunca se guarda cuándo se usó.
// invitados: { id, encuesta_id, email, respondio, recordatorios, creado }: solo para el envío por correo.
export async function invitacionesDe(encuestaId) {
  if (ARCHIVO) return (leer().invitaciones || []).filter(x => x.encuesta_id === encuestaId);
  return sbTodo(`invitaciones?select=lote,usada,invitado_id&encuesta_id=eq.${q(encuestaId)}`);
}
export async function crearInvitaciones(filas) {
  const rows = filas.map(f => ({ id: f.id, encuesta_id: f.encuesta_id, lote: f.lote, invitado_id: f.invitado_id || null, usada: false, creada: ahora() }));
  if (ARCHIVO) { const d = leer(); (d.invitaciones ||= []).push(...rows); escribir(d); return; }
  for (let i = 0; i < rows.length; i += 500) await sb("invitaciones", { method: "POST", body: rows.slice(i, i + 500), headers: { prefer: "return=minimal" } });
}
export async function invitacion(id) {
  if (ARCHIVO) return (leer().invitaciones || []).find(x => x.id === id) || null;
  const r = await sb(`invitaciones?select=id,encuesta_id,invitado_id,usada&id=eq.${q(id)}&limit=1`); return (await r.json())[0] || null;
}
// Marca la invitación como usada solo si no lo estaba (atómico en la base): devuelve la fila, o null si ya se había usado.
export async function usarInvitacion(id, encuestaId) {
  if (ARCHIVO) {
    const d = leer(), x = (d.invitaciones || []).find(v => v.id === id && v.encuesta_id === encuestaId && !v.usada);
    if (!x) return null; x.usada = true; escribir(d); return x;
  }
  const r = await sb(`invitaciones?id=eq.${q(id)}&encuesta_id=eq.${q(encuestaId)}&usada=is.false`, { method: "PATCH", body: { usada: true }, headers: { prefer: "return=representation" } });
  return (await r.json())[0] || null;
}
export async function liberarInvitacion(id) { // si la respuesta no se pudo guardar, el link vuelve a servir
  if (ARCHIVO) { const d = leer(), x = (d.invitaciones || []).find(v => v.id === id); if (x) { x.usada = false; escribir(d); } return; }
  await sb(`invitaciones?id=eq.${q(id)}`, { method: "PATCH", body: { usada: false }, headers: { prefer: "return=minimal" } });
}
// Quien respondió por correo: se marca y se anulan sus otros links (los de recordatorios).
export async function marcarInvitadoRespondio(invitadoId) {
  if (ARCHIVO) {
    const d = leer(); (d.invitados || []).forEach(v => { if (v.id === invitadoId) v.respondio = true; });
    (d.invitaciones || []).forEach(v => { if (v.invitado_id === invitadoId) v.usada = true; }); escribir(d); return;
  }
  await sb(`invitados?id=eq.${q(invitadoId)}`, { method: "PATCH", body: { respondio: true }, headers: { prefer: "return=minimal" } });
  await sb(`invitaciones?invitado_id=eq.${q(invitadoId)}&usada=is.false`, { method: "PATCH", body: { usada: true }, headers: { prefer: "return=minimal" } });
}
export async function anularLote(encuestaId, lote) { // borra los links sin usar de una tanda
  if (ARCHIVO) { const d = leer(); d.invitaciones = (d.invitaciones || []).filter(v => !(v.encuesta_id === encuestaId && v.lote === lote && !v.usada)); escribir(d); return; }
  await sb(`invitaciones?encuesta_id=eq.${q(encuestaId)}&lote=eq.${q(lote)}&usada=is.false`, { method: "DELETE", headers: { prefer: "return=minimal" } });
}
export async function invitadosDe(encuestaId) {
  if (ARCHIVO) return (leer().invitados || []).filter(x => x.encuesta_id === encuestaId);
  return sbTodo(`invitados?select=id,email,respondio,recordatorios&encuesta_id=eq.${q(encuestaId)}`);
}
export async function crearInvitados(filas) {
  const rows = filas.map(f => ({ id: randomUUID(), encuesta_id: f.encuesta_id, email: f.email, respondio: false, recordatorios: 0, creado: ahora() }));
  if (ARCHIVO) { const d = leer(); (d.invitados ||= []).push(...rows); escribir(d); return rows; }
  await sb("invitados", { method: "POST", body: rows, headers: { prefer: "return=minimal" } }); return rows;
}
export async function sumarRecordatorio(ids) {
  if (!ids.length) return;
  if (ARCHIVO) { const d = leer(), set = new Set(ids); (d.invitados || []).forEach(v => { if (set.has(v.id)) v.recordatorios = (v.recordatorios || 0) + 1; }); escribir(d); return; }
  // PostgREST no suma en un PATCH: se agrupan por cantidad actual
  const actuales = await sbTodo(`invitados?select=id,recordatorios&id=in.(${ids.map(q).join(",")})`), por = {};
  actuales.forEach(v => (por[v.recordatorios || 0] ||= []).push(v.id));
  for (const [n, lista] of Object.entries(por)) await sb(`invitados?id=in.(${lista.map(q).join(",")})`, { method: "PATCH", body: { recordatorios: +n + 1 }, headers: { prefer: "return=minimal" } });
}
export async function borrarInvitados(encuestaId) { // los links ya mandados siguen sirviendo; solo se borran los correos
  if (ARCHIVO) {
    const d = leer(), ids = new Set((d.invitados || []).filter(v => v.encuesta_id === encuestaId).map(v => v.id));
    d.invitados = (d.invitados || []).filter(v => !ids.has(v.id)); (d.invitaciones || []).forEach(v => { if (ids.has(v.invitado_id)) v.invitado_id = null; }); escribir(d); return;
  }
  await sb(`invitados?encuesta_id=eq.${q(encuestaId)}`, { method: "DELETE", headers: { prefer: "return=minimal" } });
}

// ---------- Consultas comerciales (formulario de la landing) ----------
export async function guardarContacto(c) {
  const fila = { id: randomUUID(), ...c, creada: new Date().toISOString() };
  if (ARCHIVO) { const d = leer(); (d.contactos ||= []).unshift(fila); escribir(d); return; }
  await sb("contactos", { method: "POST", body: fila, headers: { prefer: "return=minimal" } });
}
export async function listarContactos() {
  if (ARCHIVO) return leer().contactos || [];
  return sbTodo("contactos?select=id,nombre,organizacion,contacto,tipo,mensaje,creada&order=creada.desc");
}
export async function contarContactosHuella(huella, desdeISO) {
  if (ARCHIVO) return (leer().contactos || []).filter(c => c.huella === huella && c.creada >= desdeISO).length;
  const r = await sb(`contactos?select=id&huella=eq.${q(huella)}&creada=gte.${q(desdeISO)}`, { headers: { prefer: "count=exact", range: "0-0", "range-unit": "items" } });
  const m = /\/(\d+)$/.exec(r.headers.get("content-range") || ""); return m ? +m[1] : 0;
}

// ---------- Cuentas del equipo ----------
// usuarios: la contraseña se guarda solo como hash (scrypt). «version» sube al cambiar la contraseña y cierra las otras sesiones.
const COLS_U = "id,email,nombre,hash,verificado,superadmin,activo,version,creado,ultimo_ingreso";
const ahora = () => new Date().toISOString();
export async function usuarioPorEmail(email) {
  if (ARCHIVO) return (leer().usuarios || []).find(u => u.email === email) || null;
  const r = await sb(`usuarios?select=${COLS_U}&email=eq.${q(email)}&limit=1`); return (await r.json())[0] || null;
}
export async function usuarioPorId(id) {
  if (ARCHIVO) return (leer().usuarios || []).find(u => u.id === id) || null;
  const r = await sb(`usuarios?select=${COLS_U}&id=eq.${q(id)}&limit=1`); return (await r.json())[0] || null;
}
export async function listarUsuarios() {
  const sin = ({ hash, ...u }) => ({ ...u, conClave: !!hash });
  if (ARCHIVO) return (leer().usuarios || []).map(sin).sort((a, b) => (a.creado < b.creado ? -1 : 1));
  return (await sbTodo(`usuarios?select=${COLS_U}&order=creado.asc`)).map(sin);
}
export async function crearUsuario(u) {
  const fila = { id: randomUUID(), email: u.email, nombre: u.nombre || null, hash: null, verificado: null, superadmin: !!u.superadmin, activo: true, version: 1, creado: ahora(), ultimo_ingreso: null };
  if (ARCHIVO) { const d = leer(); (d.usuarios ||= []).push(fila); escribir(d); return fila; }
  await sb("usuarios", { method: "POST", body: fila, headers: { prefer: "return=minimal" } }); return fila;
}
export async function actualizarUsuario(id, cambios) {
  if (ARCHIVO) { const d = leer(); const u = (d.usuarios || []).find(x => x.id === id); if (u) Object.assign(u, cambios); escribir(d); return; }
  await sb(`usuarios?id=eq.${q(id)}`, { method: "PATCH", body: cambios, headers: { prefer: "return=minimal" } });
}

// Links de un solo uso (alta de cuenta y recuperar contraseña). Se guarda el hash del token, nunca el token.
export async function crearToken(t) {
  const fila = { id: t.id, usuario_id: t.usuario_id, tipo: t.tipo, vence: t.vence, usado: null, creado: ahora() };
  if (ARCHIVO) { const d = leer(); (d.tokens ||= []).push(fila); escribir(d); return; }
  await sb("tokens_usuario", { method: "POST", body: fila, headers: { prefer: "return=minimal" } });
}
export async function token(id) {
  if (ARCHIVO) return (leer().tokens || []).find(t => t.id === id) || null;
  const r = await sb(`tokens_usuario?select=id,usuario_id,tipo,vence,usado&id=eq.${q(id)}&limit=1`); return (await r.json())[0] || null;
}
export async function anularTokens(usuarioId) { // usados o no, ninguno de ese usuario vuelve a servir
  if (ARCHIVO) { const d = leer(); (d.tokens || []).forEach(t => { if (t.usuario_id === usuarioId && !t.usado) t.usado = ahora(); }); escribir(d); return; }
  await sb(`tokens_usuario?usuario_id=eq.${q(usuarioId)}&usado=is.null`, { method: "PATCH", body: { usado: ahora() }, headers: { prefer: "return=minimal" } });
}

// Intentos (ingreso fallido, pedidos de recuperación): para frenar a quien prueba contraseñas o manda correos en cadena.
export async function registrarIntento(clave) {
  const fila = { clave, creada: ahora() };
  if (ARCHIVO) { const d = leer(); (d.intentos ||= []).push(fila); d.intentos = d.intentos.filter(x => x.creada >= new Date(Date.now() - 864e5).toISOString()); escribir(d); return; }
  await sb("intentos", { method: "POST", body: fila, headers: { prefer: "return=minimal" } });
}
export async function contarIntentos(clave, desdeISO) {
  if (ARCHIVO) return (leer().intentos || []).filter(x => x.clave === clave && x.creada >= desdeISO).length;
  const r = await sb(`intentos?select=clave&clave=eq.${q(clave)}&creada=gte.${q(desdeISO)}`, { headers: { prefer: "count=exact", range: "0-0", "range-unit": "items" } });
  const m = /\/(\d+)$/.exec(r.headers.get("content-range") || ""); return m ? +m[1] : 0;
}
export async function borrarIntentos(clave) {
  if (ARCHIVO) { const d = leer(); d.intentos = (d.intentos || []).filter(x => x.clave !== clave); escribir(d); return; }
  await sb(`intentos?clave=eq.${q(clave)}`, { method: "DELETE", headers: { prefer: "return=minimal" } });
}
// Solo en local: los correos no salen, quedan guardados para poder abrir los links.
export async function guardarCorreoLocal(c) {
  if (!ARCHIVO) return false;
  const d = leer(); (d.correos ||= []).unshift({ ...c, creado: ahora() }); d.correos = d.correos.slice(0, 50); escribir(d); return true;
}
