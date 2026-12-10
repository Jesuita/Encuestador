// Encuestas por invitación (solo el equipo con sesión). Dos formas de repartir los links de un solo uso:
// - generar { encuesta, cantidad }: links para que la organización los reparta (planilla o QR). Pulso no ve contactos.
//   Se devuelven una sola vez: en la base queda solo el hash de cada token.
// - correos { encuesta, emails }: Pulso manda un link a cada email (hasta 100 por pedido) y guarda si respondió, no qué.
// - recordar { encuesta }: manda otro link a quienes no respondieron (hasta 100 por pedido, 3 recordatorios por persona).
// - estado { encuesta }, anular { encuesta, lote }, borrar-correos { encuesta }.
import { randomBytes } from "node:crypto";
import * as db from "../lib/db.js";
import { json, esJSON, sesion, puedePanel } from "../lib/auth.js";
import { hashToken, normEmail, emailValido } from "../lib/cuentas.js";
import { enviarVarios, plantilla, ErrorCorreo } from "../lib/correo.js";
import { orgDeEncuesta } from "../lib/organizaciones.js";

const ID = /^[A-Za-z0-9_-]{1,64}$/, MAX_LINKS = 2000, MAX_CORREOS = 100, MAX_RECORDATORIOS = 3;
const origen = request => (process.env.SITIO_URL || new URL(request.url).origin).replace(/\/+$/, "");
const nuevoLink = () => { const token = randomBytes(16).toString("base64url"); return { token, id: hashToken(token) }; };
const linkDe = (request, codigo, token) => `${origen(request)}/e/${encodeURIComponent(codigo)}#i=${token}`;

export async function POST(request) {
  const s = await sesion(request).catch(() => null);
  if (!puedePanel(s)) return json({ error: "sesion", mensaje: "La sesión venció. Volvé a entrar." }, 401);
  if (!esJSON(request)) return json({ error: "pedido", mensaje: "Pedido inválido." }, 415);
  let b; try { b = await request.json(); } catch { return json({ error: "pedido", mensaje: "El pedido llegó mal formado." }, 400); }
  try {
    const fila = ID.test(b.encuesta || "") ? await db.encuestaPorId(b.encuesta) : null;
    if (!fila) return json({ error: "no_existe", mensaje: "Esa encuesta no existe o todavía no se guardó." }, 404);
    if (!fila.codigo) return json({ error: "sin_codigo", mensaje: "Publicá la encuesta para poder invitar." }, 400);
    const r = await operar(request, b, fila);
    if (s.renovar) r.headers.append("set-cookie", s.renovar);
    return r;
  } catch (e) {
    if (e instanceof ErrorCorreo) return json({ error: "correo", mensaje: e.message }, 503);
    if (e instanceof db.ErrorBase && e.codigo === "sin_tablas") return json({ error: "sin_tablas", mensaje: "Falta actualizar la base: corré otra vez supabase/esquema.sql en Supabase." }, 503);
    console.error(e); return json({ error: "interno", mensaje: "Algo salió mal. Probá de nuevo." }, 500);
  }
}

async function operar(request, b, fila) {
  switch (b.op) {
    case "estado": return json({ ok: true, ...(await estado(fila.id)) });

    case "generar": {
      const n = Math.floor(+b.cantidad);
      if (!(n >= 1 && n <= MAX_LINKS)) return json({ error: "cantidad", mensaje: `Elegí entre 1 y ${fmt(MAX_LINKS)} links por tanda.` }, 400);
      const lote = new Date().toISOString().slice(0, 19), links = [], filas = [];
      for (let i = 0; i < n; i++) { const l = nuevoLink(); links.push(linkDe(request, fila.codigo, l.token)); filas.push({ id: l.id, encuesta_id: fila.id, lote }); }
      await db.crearInvitaciones(filas);
      return json({ ok: true, lote, ...(await estado(fila.id)), nuevos: links });
    }

    case "anular": {
      if (typeof b.lote !== "string" || !b.lote || b.lote === "correo") return json({ error: "lote", mensaje: "Tanda inválida." }, 400);
      await db.anularLote(fila.id, b.lote);
      return json({ ok: true, ...(await estado(fila.id)) });
    }

    case "correos": {
      if (fila.estado !== "campo") return json({ error: "estado", mensaje: "La encuesta tiene que estar en campo para mandar invitaciones." }, 400);
      const lista = Array.isArray(b.emails) ? b.emails.slice(0, MAX_CORREOS) : [];
      const ya = new Set((await db.invitadosDe(fila.id)).map(v => v.email));
      const nuevos = [], invalidos = [], repetidos = [];
      for (const x of lista) {
        const email = normEmail(x);
        if (!emailValido(email)) invalidos.push(String(x).slice(0, 80));
        else if (ya.has(email)) repetidos.push(email);
        else { ya.add(email); nuevos.push(email); }
      }
      if (nuevos.length) {
        const invitados = await db.crearInvitados(nuevos.map(email => ({ encuesta_id: fila.id, email })));
        await mandar(request, fila, invitados, false);
      }
      return json({ ok: true, enviados: nuevos.length, invalidos, repetidos, ...(await estado(fila.id)) });
    }

    case "recordar": {
      if (fila.estado !== "campo") return json({ error: "estado", mensaje: "La encuesta tiene que estar en campo para mandar recordatorios." }, 400);
      const pendientes = (await db.invitadosDe(fila.id)).filter(v => !v.respondio && (v.recordatorios || 0) < MAX_RECORDATORIOS);
      const tanda = pendientes.slice(0, MAX_CORREOS);
      if (tanda.length) { await mandar(request, fila, tanda, true); await db.sumarRecordatorio(tanda.map(v => v.id)); }
      return json({ ok: true, enviados: tanda.length, quedan: pendientes.length - tanda.length, ...(await estado(fila.id)) });
    }

    case "borrar-correos": {
      await db.borrarInvitados(fila.id);
      return json({ ok: true, ...(await estado(fila.id)) });
    }
  }
  return json({ error: "op", mensaje: "Operación desconocida." }, 400);
}

// Un link nuevo por persona (los anteriores siguen sirviendo hasta que responda con cualquiera).
async function mandar(request, fila, invitados, recordatorio) {
  const o = await orgDeEncuesta(fila).catch(() => null);
  const quien = (o && o.config && o.config.municipio) || (o && o.nombre) || "";
  const nombre = (fila.datos && fila.datos.nombre) || "Encuesta";
  const filas = [], correos = [];
  for (const v of invitados) {
    const l = nuevoLink(), link = linkDe(request, fila.codigo, l.token);
    filas.push({ id: l.id, encuesta_id: fila.id, lote: "correo", invitado_id: v.id });
    const c = plantilla({
      titulo: recordatorio ? `Todavía estás a tiempo: ${nombre}` : nombre,
      parrafos: [
        `${quien ? quien + " te invita" : "Te invitamos"} a responder esta encuesta. Es anónima: nadie, ni quien la organiza, puede ver qué contestaste.`,
        "El link es personal y sirve una sola vez. No lo reenvíes: quien lo use responde en tu lugar.",
      ],
      boton: "Responder la encuesta", link,
      pie: "Recibiste este correo porque te sumaron a la lista de invitados de esta encuesta. Si no querés participar, ignoralo.",
    });
    correos.push({ para: v.email, asunto: recordatorio ? `Recordatorio: ${nombre}` : `Te invitamos a responder: ${nombre}`, html: c.html, texto: c.texto });
  }
  await db.crearInvitaciones(filas); // primero los links, así ningún correo lleva un link que no existe
  await enviarVarios(correos);
}

async function estado(encuestaId) {
  const [inv, invitados] = await Promise.all([db.invitacionesDe(encuestaId), db.invitadosDe(encuestaId)]);
  const lotes = {};
  inv.filter(x => x.lote !== "correo").forEach(x => { const l = lotes[x.lote] ||= { lote: x.lote, total: 0, usadas: 0 }; l.total++; if (x.usada) l.usadas++; });
  const respondieron = invitados.filter(v => v.respondio).length;
  return {
    links: Object.values(lotes).sort((a, b) => (a.lote < b.lote ? 1 : -1)),
    correos: { total: invitados.length, respondieron, pendientes: invitados.filter(v => !v.respondio && (v.recordatorios || 0) < MAX_RECORDATORIOS).length },
  };
}
const fmt = n => n.toLocaleString("es-AR");
