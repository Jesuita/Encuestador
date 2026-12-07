// API pública: encuestas abiertas (de una organización o de todas), encuesta para responder,
// envío de respuestas y resultados publicados. Cada encuesta muestra el nombre y los barrios de su organización.
import * as db from "../lib/db.js";
import { json, esJSON, huella, yaRespondio, cookieRespondio } from "../lib/auth.js";
import { orgDeEncuesta, orgPublica, configPublica } from "../lib/organizaciones.js";
import { encuestaPublica, conteo, conteoDeBase, limpiarRespuesta, resultadosVecino, resultadosPublicos, resultadosDisponibles, resumen, portada, umbrales,
  limiteConexion, senalesSospecha, zonaDe, RAFAGA } from "../lib/encuestas.js";

const CODIGO = /^[A-Z0-9]{4,12}$/, SLUG = /^[a-z0-9-]{1,40}$/;

function errorBase(e) {
  if (e instanceof db.ErrorBase) return json({ error: e.codigo, mensaje: e.codigo === "sin_tablas" ? "El sitio todavía no está listo." : "No se pudo consultar la base." }, 503);
  console.error(e); return json({ error: "interno", mensaje: "Error inesperado." }, 500);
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
      return json({ config, org, encuesta: { codigo: fila.codigo, nombre: fila.datos.nombre, descripcion: fila.datos.descripcion || "", estado: fila.estado, fin: fila.datos.config && fila.datos.config.fin },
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
    const visibles = filas.filter(f => f.estado !== "borrador" && f.codigo && !(f.datos && f.datos.dataset));
    const activas = visibles.filter(f => f.estado === "campo" && portada(f.datos).visible).map(tarjeta);
    const publicados = visibles.filter(f => resultadosDisponibles(f.datos, n[f.id] || 0)).map(tarjeta);
    return json({ config: configPublica(o), org: orgPublica(o), global: !o, activas, publicados });
  } catch (e) { return errorBase(e); }
}

export async function POST(request) {
  if (!db.baseConfigurada()) return json({ error: "sin_base", mensaje: "Falta conectar la base de datos." }, 503);
  if (!esJSON(request)) return json({ error: "pedido", mensaje: "Pedido inválido." }, 415);
  let body; try { body = await request.json(); } catch { return json({ error: "pedido", mensaje: "El pedido llegó mal formado." }, 400); }
  const codigo = String(body.c || "").toUpperCase();
  try {
    const fila = CODIGO.test(codigo) ? await db.encuestaPorCodigo(codigo) : null;
    if (!fila || fila.estado === "borrador") return json({ error: "no_existe", mensaje: "Esta encuesta no existe." }, 404);
    if (fila.estado !== "campo") return json({ error: "cerrada", mensaje: "Esta encuesta ya cerró y no acepta respuestas." }, 409);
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
