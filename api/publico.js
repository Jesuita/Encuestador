// API pública: encuestas abiertas (de una organización o de todas), encuesta para responder,
// envío de respuestas y resultados publicados. Cada encuesta muestra el nombre y los barrios de su organización.
import * as db from "../lib/db.js";
import { json, esJSON, huella, yaRespondio, cookieRespondio } from "../lib/auth.js";
import { hashToken } from "../lib/cuentas.js";
import { orgDeEncuesta, orgPublica, configPublica, listadoDe } from "../lib/organizaciones.js";
import { allQ, esPreguntaElectoral, encuestaPublica, conteo, conteoDeBase, limpiarRespuesta, resultadosVecino, resultadosPublicos, resultadosDisponibles, resumen, portada, umbrales,
  limiteConexion, senalesSospecha, zonaDe, RAFAGA } from "../lib/encuestas.js";

const CODIGO = /^[A-Z0-9]{4,12}$/, SLUG = /^[a-z0-9-]{1,40}$/, TOKEN = /^[A-Za-z0-9_-]{20,64}$/;
const porInvitacion = fila => !!(fila.datos && fila.datos.config && fila.datos.config.acceso === "invitacion");
// Hora de la respuesta redondeada a la hora: en las encuestas por invitación evita emparejarla con el uso de un link.
const horaRedonda = () => { const d = new Date(); d.setUTCMinutes(0, 0, 0); return d.toISOString(); };

function errorBase(e) {
  if (e instanceof db.ErrorBase) return json({ error: e.codigo, mensaje: e.codigo === "sin_tablas" ? "El sitio todavía no está listo." : "No se pudo consultar la base." }, 503);
  console.error(e); return json({ error: "interno", mensaje: "Error inesperado." }, 500);
}

// Datos para los ganchos de las tarjetas de encuestas abiertas, sin revelar a nadie: qué barrios ya tienen al menos
// 3 respuestas (con menos se sabría que «alguien de ahí respondió») y la hora de la última, redondeada a 10 minutos
// y solo si fue en las últimas 48 horas. Si algo falla, la tarjeta sale igual sin ganchos.
async function ganchos(fila) {
  try {
    const qb = allQ(fila.datos || {}).find(q => q.perfil === "barrio");
    const hoy0 = new Date(Date.parse(new Date(Date.now() - 3 * 36e5).toISOString().slice(0, 10) + "T03:00:00Z")).toISOString(); // medianoche en Argentina
    const [c, ult, hoy] = await Promise.all([qb ? conteoDeBase(db, fila) : null, db.ultimaRespuesta(fila.id), db.respuestasDesde(fila.id, hoy0)]);
    const out = { publica: !!portada(fila.datos).resultados };
    if (qb && qb.opciones.length > 1) {
      out.barrios = { total: qb.opciones.length, con: Object.entries(c.porBarrio).filter(([, n]) => n >= 3).map(([b]) => b) };
      // Barrio que va primero: con al menos 5 respuestas y solo, sin empate
      const orden = Object.entries(c.porBarrio).sort((a, b) => b[1] - a[1]);
      if (orden[0] && orden[0][1] >= 5 && (!orden[1] || orden[0][1] > orden[1][1])) out.lider = orden[0][0];
    }
    if (hoy >= 10) out.hoy = hoy;
    // Algunas preguntas, para mostrar de qué se trata (nunca las de intención de voto ni las de perfil)
    out.muestra = allQ(fila.datos || {}).filter(q => !q.perfil && !esPreguntaElectoral(q) && q.texto && q.texto.length <= 120).map(q => q.texto).slice(0, 12);
    const t = ult ? Date.parse(ult) : NaN;
    if (t && Date.now() - t < 48 * 36e5) out.ultima = new Date(Math.floor(t / 6e5) * 6e5).toISOString();
    return out;
  } catch (e) { console.error("ganchos", e); return {}; }
}

export async function GET(request) {
  if (!db.baseConfigurada()) return json({ error: "sin_base", mensaje: "Falta conectar la base de datos." }, 503);
  const p = new URL(request.url).searchParams;
  try {
    const c = (p.get("c") || "").toUpperCase(), r = (p.get("r") || "").toUpperCase();
    if (c || r) {
      const codigo = c || r;
      const fila = CODIGO.test(codigo) ? await db.encuestaPorCodigo(codigo) : null;
      if (!fila || fila.estado === "borrador") return json({ error: "no_existe", config: null }, 404);
      const o = await orgDeEncuesta(fila), config = configPublica(o), org = orgPublica(o);
      const cnt = await conteoDeBase(db, fila);
      if (c) return json({ config, org, encuesta: encuestaPublica(fila), conteo: cnt, yaRespondio: yaRespondio(request, fila.codigo) });
      const disponible = resultadosDisponibles(fila.datos, cnt.total);
      return json({ config, org, encuesta: { codigo: fila.codigo, nombre: fila.datos.nombre, descripcion: fila.datos.descripcion || "", estado: fila.estado, fin: fila.datos.config && fila.datos.config.fin, invitacion: porInvitacion(fila) },
        disponible, publicados: portada(fila.datos).resultados, faltan: Math.max(0, umbrales(fila.datos).total - cnt.total),
        resultados: disponible ? resultadosPublicos(fila.datos, await db.respuestasDe(fila.id)) : null });
    }
    // Encuestas abiertas: de una organización (?o=dirección) o de todas. Con una sola organización, es la suya.
    const slug = (p.get("o") || "").toLowerCase(), orgs = await db.listarOrganizaciones();
    let o = null;
    if (slug) { o = SLUG.test(slug) ? orgs.find(x => x.slug === slug) : null; if (!o) return json({ error: "no_existe", config: null }, 404); }
    else if (orgs.length <= 1) o = orgs[0] || null;
    const [filas, n] = await Promise.all([db.listarEncuestas(slug ? o.id : null), db.conteosReales()]);
    const porId = new Map(orgs.map(x => [x.id, x]));
    const tarjeta = f => ({ ...resumen(f, n[f.id] || 0), ...(o ? {} : { org: orgPublica(porId.get(f.org_id) || orgs[0], false) }) });
    // Cada organización elige qué se lista: lo que no se lista ni siquiera sale del servidor.
    const listado = new Map(orgs.map(x => [x.id, listadoDe(x)])), deFila = f => listado.get(f.org_id) || listadoDe(orgs[0]);
    const visibles = filas.filter(f => f.estado !== "borrador" && f.codigo && !(f.datos && f.datos.dataset));
    const activas = await Promise.all(visibles.filter(f => deFila(f) === "todo" && f.estado === "campo" && portada(f.datos).visible && !porInvitacion(f))
      .map(async f => ({ ...tarjeta(f), ...await ganchos(f) })));
    const publicados = visibles.filter(f => deFila(f) !== "nada" && resultadosDisponibles(f.datos, n[f.id] || 0)).map(tarjeta);
    // Lo que muestra la página: lo que pidió la organización (en la general, todas), y nunca secciones vacías:
    // sin encuestas abiertas va el texto del link; sin resultados, ni la sección ni el botón.
    const ls = o ? [listadoDe(o)] : orgs.map(listadoDe);
    const pedido = ls.some(x => x === "todo") ? "todo" : ls.some(x => x === "resultados") ? "resultados" : "nada";
    const lista = pedido === "todo" && activas.length ? "todo" : pedido !== "nada" && publicados.length ? "resultados" : "nada";
    return json({ config: configPublica(o), org: orgPublica(o), global: !o, listado: lista, activas, publicados });
  } catch (e) { return errorBase(e); }
}

// Visita a una página pública: la encuesta («e»), sus resultados («r»), la página de una organización («o») o la
// landing («l»). Solo se suma si la página existe; nunca falla para quien navega.
async function visita(b) {
  try {
    const c = String(b.c || "").toUpperCase(), o = String(b.o || "").toLowerCase();
    let clave = null;
    if ((b.t === "e" || b.t === "r") && CODIGO.test(c)) { const f = await db.encuestaPorCodigo(c); if (f && f.estado !== "borrador") clave = b.t + ":" + f.id; }
    else if (b.t === "o" && SLUG.test(o)) { const org = await db.organizacionPorSlug(o); if (org) clave = "o:" + org.id; }
    else if (b.t === "l") clave = "landing";
    if (clave) await db.sumarVisita(clave);
  } catch (e) { console.error("visita", e); }
  return json({ ok: true });
}

export async function POST(request) {
  if (!db.baseConfigurada()) return json({ error: "sin_base", mensaje: "Falta conectar la base de datos." }, 503);
  if (!esJSON(request)) return json({ error: "pedido", mensaje: "Pedido inválido." }, 415);
  let body; try { body = await request.json(); } catch { return json({ error: "pedido", mensaje: "El pedido llegó mal formado." }, 400); }
  if (body.op === "visita") return visita(body);
  const codigo = String(body.c || "").toUpperCase();
  try {
    const fila = CODIGO.test(codigo) ? await db.encuestaPorCodigo(codigo) : null;
    if (!fila || fila.estado === "borrador") return json({ error: "no_existe", mensaje: "Esta encuesta no existe." }, 404);
    if (fila.estado !== "campo") return json({ error: "cerrada", mensaje: "Esta encuesta ya cerró y no acepta respuestas." }, 409);
    // Encuesta por invitación: el link personal (token) es la única llave. Sin cookie ni huella: otra persona del mismo
    // dispositivo puede responder con su propio link.
    if (porInvitacion(fila)) {
      const i = typeof body.i === "string" && TOKEN.test(body.i) ? hashToken(body.i) : null;
      if (body.op === "invitacion") {
        const inv = i ? await db.invitacion(i) : null;
        return json({ ok: true, estado: !inv || inv.encuesta_id !== fila.id ? "invalida" : inv.usada ? "usada" : "ok" });
      }
      if (!i) return json({ error: "invitacion", mensaje: "Esta encuesta es por invitación: abrila desde tu link personal." }, 403);
      const a = limpiarRespuesta(fila.datos, body.a);
      if (!a) return json({ error: "vacia", mensaje: "La respuesta llegó vacía." }, 400);
      const inv = await db.usarInvitacion(i, fila.id);
      if (!inv) return json({ error: "usada", mensaje: "Este link ya se usó o no es válido." }, 409);
      try {
        const senales = senalesSospecha(fila.datos, a, { segundos: Number.isFinite(+body.t) ? +body.t : NaN, recientes: 0, zona: null });
        await db.insertarRespuestas(fila.id, [{ a, canal: "Online", origen: "web", huella: null, creada: horaRedonda(), revisar: senales.join(" ") || null }]);
      } catch (e) { await db.liberarInvitacion(i).catch(() => {}); throw e; }
      if (inv.invitado_id) await db.marcarInvitadoRespondio(inv.invitado_id).catch(e => console.error(e));
      const part = (fila.datos.config || {}).participacion || {};
      const filas = part.resultados ? await db.respuestasDe(fila.id) : null;
      return json({ ok: true, conteo: filas ? conteo(fila.datos, filas) : await conteoDeBase(db, fila), resultados: filas ? resultadosVecino(fila.datos, filas, a) : null });
    }
    const a = limpiarRespuesta(fila.datos, body.a);
    if (!a) return json({ error: "vacia", mensaje: "La respuesta llegó vacía." }, 400);
    const cfg = fila.datos.config || {};
    // Una respuesta por navegador: la marca firmada que dejó el servidor la última vez
    if (cfg.unico !== false && yaRespondio(request, fila.codigo))
      return json({ error: "repetida", mensaje: "Ya respondiste esta encuesta desde este dispositivo." }, 409);
    const h = huella(request, fila.id), ahora = Date.now();
    const [hoy, recientes] = await Promise.all([
      db.contarHuella(fila.id, h, new Date(ahora - 864e5).toISOString()),
      db.contarHuella(fila.id, h, new Date(ahora - RAFAGA.minutos * 6e4).toISOString()),
    ]);
    if (hoy >= limiteConexion(fila.datos)) return json({ error: "limite", mensaje: "Recibimos muchas respuestas desde esta conexión. Probá más tarde." }, 429);
    const zona = zonaDe(request);
    const senales = senalesSospecha(fila.datos, a, { segundos: Number.isFinite(+body.t) ? +body.t : NaN, recientes, zona });
    await db.insertarRespuestas(fila.id, [{ a, canal: "Online", origen: "web", huella: h, zona, revisar: senales.join(" ") || null }]);
    const part = cfg.participacion || {};
    // Los resultados para el vecino necesitan las respuestas; el contador solo, se calcula en la base.
    const filas = part.resultados ? await db.respuestasDe(fila.id) : null;
    return json({ ok: true, conteo: filas ? conteo(fila.datos, filas) : await conteoDeBase(db, fila), resultados: filas ? resultadosVecino(fila.datos, filas, a) : null },
      200, { "set-cookie": cookieRespondio(request, fila.codigo) });
  } catch (e) { return errorBase(e); }
}
