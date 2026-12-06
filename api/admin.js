// API del panel (requiere sesión): carga todo y aplica los cambios que manda el navegador.
import * as db from "../lib/db.js";
import { json, esJSON, esAdmin } from "../lib/auth.js";
import { limpiarRespuesta } from "../lib/encuestas.js";

const ESTADOS = new Set(["borrador", "campo", "cerrada"]);
const ID = /^[A-Za-z0-9_-]{1,64}$/, CODIGO = /^[A-Z0-9]{4,12}$/, UUID = /^[0-9a-f-]{36}$/i;

function fallo(e) {
  if (e instanceof db.ErrorBase) {
    if (/23505|duplicate key/i.test(e.message)) return json({ error: "codigo", mensaje: "El código de la encuesta ya está en uso." }, 409);
    return json({ error: e.codigo, mensaje: e.message }, 503);
  }
  console.error(e); return json({ error: "interno", mensaje: "Error inesperado al guardar." }, 500);
}

export async function GET(request) {
  if (!esAdmin(request)) return json({ error: "sesion", mensaje: "Iniciá sesión." }, 401);
  try {
    const [filas, resp, config] = await Promise.all([db.listarEncuestas(), db.todasLasRespuestas(), db.leerAjuste("municipio")]);
    const por = {};
    resp.forEach(r => (por[r.encuesta_id] ||= []).push({ id: r.id, ts: Date.parse(r.creada), canal: r.canal, a: r.a,
      ...(r.origen === "simulada" ? { sim: true } : r.origen === "prueba" ? { prueba: true } : {}), ...(r.revisar ? { rev: r.revisar } : {}) }));
    const encuestas = filas.map(f => ({ ...f.datos, id: f.id, codigo: f.codigo, estado: f.estado, respuestas: por[f.id] || [] }));
    return json({ encuestas, config, revisar: db.columnaRevisar() });
  } catch (e) { return fallo(e); }
}

export async function POST(request) {
  if (!esAdmin(request)) return json({ error: "sesion", mensaje: "La sesión venció. Volvé a entrar." }, 401);
  if (!esJSON(request)) return json({ error: "pedido", mensaje: "Pedido inválido." }, 415);
  let body; try { body = await request.json(); } catch { return json({ error: "pedido", mensaje: "El pedido llegó mal formado." }, 400); }
  const ops = Array.isArray(body.ops) ? body.ops : [];
  const ids = {};
  try {
    const cache = {};
    for (const op of ops) {
      if (op.op === "guardar") {
        const e = op.encuesta || {};
        if (!ID.test(e.id || "") || !ESTADOS.has(e.estado) || (e.codigo && !CODIGO.test(e.codigo))) return json({ error: "datos", mensaje: "Una encuesta tiene datos inválidos." }, 400);
        const { respuestas, ...datos } = e;
        await db.guardarEncuesta({ id: e.id, codigo: e.codigo || null, estado: e.estado, datos });
        cache[e.id] = datos;
      } else if (op.op === "borrar") {
        if (ID.test(op.id || "")) await db.borrarEncuesta(op.id);
      } else if (op.op === "respuestas") {
        if (!ID.test(op.id || "") || !Array.isArray(op.respuestas)) continue;
        let datos = cache[op.id];
        if (!datos) { const f = (await db.listarEncuestas()).find(x => x.id === op.id); datos = f && f.datos; }
        if (!datos) continue;
        const filas = op.respuestas.slice(0, 5000).map(r => ({ a: limpiarRespuesta(datos, r.a) || {}, canal: String(r.canal || "Online").slice(0, 30),
          origen: r.sim ? "simulada" : "prueba", creada: Number.isFinite(r.ts) ? new Date(r.ts).toISOString() : undefined }));
        ids[op.id] = await db.insertarRespuestas(op.id, filas);
      } else if (op.op === "revisar") {
        // El equipo decide sobre respuestas marcadas: «cuenta» (valor null) o «descartada»
        if (!ID.test(op.id || "") || !Array.isArray(op.ids) || ![null, "descartada"].includes(op.valor)) return json({ error: "datos", mensaje: "Pedido de revisión inválido." }, 400);
        if (!db.columnaRevisar()) return json({ error: "sin_columna", mensaje: "Falta actualizar la base: corré otra vez supabase/esquema.sql en Supabase." }, 409);
        await db.marcarRevision(op.id, op.ids.filter(x => typeof x === "string" && UUID.test(x)).slice(0, 5000), op.valor);
      } else if (op.op === "config") {
        const v = op.valor;
        if (!v || !Array.isArray(v.barrios) || v.barrios.length < 2) return json({ error: "datos", mensaje: "Configuración inválida." }, 400);
        await db.guardarAjuste("municipio", v);
      }
    }
    return json({ ok: true, ids });
  } catch (e) { return fallo(e); }
}
