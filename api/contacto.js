// Formulario «Pedir una propuesta» de la landing. POST es público; GET lista las consultas (solo el equipo).
import * as db from "../lib/db.js";
import { json, esJSON, esAdmin, huella } from "../lib/auth.js";

const TIPOS = new Set(["Municipio", "Campaña o partido", "Consultora", "Empresa u organización", "Otro"]);
const txt = (v, max) => (typeof v === "string" ? v.trim().replace(/\s+/g, " ").slice(0, max) : "");

export async function POST(request) {
  if (!esJSON(request)) return json({ error: "pedido", mensaje: "Pedido inválido." }, 415);
  if (!db.baseConfigurada()) return json({ error: "sin_base", mensaje: "El formulario todavía no está activo." }, 503);
  let b; try { b = await request.json(); } catch { return json({ error: "pedido", mensaje: "El pedido llegó mal formado." }, 400); }
  if (b.sitio) return json({ ok: true }); // campo trampa: lo completan solo los robots
  const c = { nombre: txt(b.nombre, 120), organizacion: txt(b.organizacion, 160), contacto: txt(b.contacto, 160),
    tipo: TIPOS.has(b.tipo) ? b.tipo : "Otro", mensaje: typeof b.mensaje === "string" ? b.mensaje.trim().slice(0, 2000) : "" };
  if (!c.nombre || !c.contacto) return json({ error: "datos", mensaje: "Completá tu nombre y un mail o teléfono." }, 400);
  if (!/@|\d{6,}/.test(c.contacto.replace(/[\s()-]/g, ""))) return json({ error: "datos", mensaje: "Dejanos un mail o un teléfono válido." }, 400);
  try {
    const h = huella(request, "contacto");
    if (await db.contarContactosHuella(h, new Date(Date.now() - 864e5).toISOString()) >= 5) return json({ error: "limite", mensaje: "Recibimos varias consultas desde esta conexión. Probá mañana." }, 429);
    await db.guardarContacto({ ...c, huella: h });
    return json({ ok: true });
  } catch (e) {
    console.error(e);
    return json({ error: "base", mensaje: "No pudimos guardar tu consulta. Probá de nuevo en unos minutos." }, 503);
  }
}

export async function GET(request) {
  if (!(await esAdmin(request))) return json({ error: "sesion", mensaje: "Iniciá sesión." }, 401);
  try { return json({ contactos: await db.listarContactos() }); }
  catch (e) { return json({ error: e.codigo || "base", mensaje: e.codigo === "sin_tablas" ? "Falta crear la tabla de consultas en Supabase (supabase/esquema.sql)." : "No se pudieron leer las consultas." }, 503); }
}
