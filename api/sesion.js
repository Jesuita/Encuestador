// Sesión del panel: GET informa el estado, POST inicia sesión con la contraseña, DELETE la cierra.
import * as db from "../lib/db.js";
import { json, esJSON, esAdmin, adminConfigurado, passwordCorrecta, cookieSesion, cookieCierre } from "../lib/auth.js";

export async function GET(request) {
  let base = db.baseConfigurada() ? "ok" : "sin_configurar", detalle;
  if (base === "ok") {
    try { await db.verificar(); }
    catch (e) {
      base = e.codigo === "sin_tablas" ? "sin_tablas" : "error";
      detalle = { ...db.diagnosticoConfig(), respuesta: e instanceof db.ErrorBase ? `${e.status || "?"} ${e.pgcode || ""}`.trim() : "sin conexión (revisá SUPABASE_URL)" };
    }
  }
  return json({ admin: esAdmin(request), password: adminConfigurado(), base, ...(detalle ? { detalle } : {}) });
}

export async function POST(request) {
  if (!adminConfigurado()) return json({ error: "sin_password", mensaje: "Falta la variable ADMIN_PASSWORD en Vercel." }, 503);
  if (!esJSON(request)) return json({ error: "pedido", mensaje: "Pedido inválido." }, 415);
  let body; try { body = await request.json(); } catch { body = {}; }
  if (!passwordCorrecta(body.password)) {
    await new Promise(r => setTimeout(r, 800)); // frena los intentos automáticos
    return json({ error: "password", mensaje: "La contraseña no es correcta." }, 401);
  }
  return json({ ok: true }, 200, { "set-cookie": cookieSesion(request) });
}

export async function DELETE(request) {
  return json({ ok: true }, 200, { "set-cookie": cookieCierre(request) });
}
