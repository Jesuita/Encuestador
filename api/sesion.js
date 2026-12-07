// Sesión del panel: GET informa el estado, POST entra (email y contraseña, o la contraseña del equipo
// mientras exista ADMIN_PASSWORD), DELETE sale.
import * as db from "../lib/db.js";
import { json, esJSON, adminConfigurado, passwordCorrecta, cookieSesion, cookiesCierre, sesion, puedePanel, usuarioPublico, cookieUsuario, conexion } from "../lib/auth.js";
import { verificarClave, normEmail } from "../lib/cuentas.js";
import { correoConfigurado } from "../lib/correo.js";

export async function GET(request) {
  let base = db.baseConfigurada() ? "ok" : "sin_configurar", detalle, s = null;
  if (base === "ok") {
    try { await db.verificar(); }
    catch (e) {
      base = e.codigo === "sin_tablas" ? "sin_tablas" : "error";
      detalle = { ...db.diagnosticoConfig(), respuesta: e instanceof db.ErrorBase ? `${e.status || "?"} ${e.pgcode || ""}`.trim() : "sin conexión (revisá SUPABASE_URL)" };
    }
  }
  if (base === "ok") s = await sesion(request).catch(() => null);
  const cuentas = base === "ok" && await db.listarUsuarios().then(() => true, () => false); // false: falta crear las tablas de cuentas
  const headers = s && s.renovar ? { "set-cookie": s.renovar } : {};
  return json({ admin: puedePanel(s), usuario: usuarioPublico(s && s.usuario), legado: !!s && s.tipo === "legado",
    password: adminConfigurado(), cuentas, correo: correoConfigurado(), base, ...(detalle ? { detalle } : {}) }, 200, headers);
}

const espera = ms => new Promise(r => setTimeout(r, ms));
const hace = min => new Date(Date.now() - min * 60e3).toISOString();
const MAX_EMAIL = 5, MAX_CONEXION = 30, VENTANA = 15; // intentos fallidos por email y por conexión cada 15 minutos

export async function POST(request) {
  if (!esJSON(request)) return json({ error: "pedido", mensaje: "Pedido inválido." }, 415);
  let body; try { body = await request.json(); } catch { body = {}; }
  const email = normEmail(body.email);

  // Contraseña única del equipo (transición)
  if (!email) {
    if (!adminConfigurado()) return json({ error: "email", mensaje: "Escribí tu email." }, 400);
    if (!passwordCorrecta(body.password)) { await espera(800); return json({ error: "password", mensaje: "La contraseña no es correcta." }, 401); }
    return json({ ok: true }, 200, { "set-cookie": cookieSesion(request) });
  }

  const kE = `ingreso:e:${email}`, kC = `ingreso:c:${conexion(request)}`;
  try {
    const [nE, nC] = await Promise.all([db.contarIntentos(kE, hace(VENTANA)), db.contarIntentos(kC, hace(VENTANA))]);
    if (nE >= MAX_EMAIL || nC >= MAX_CONEXION) return json({ error: "limite", mensaje: "Hubo demasiados intentos. Esperá 15 minutos o recuperá la contraseña." }, 429);
    const u = await db.usuarioPorEmail(email);
    const ok = await verificarClave(typeof body.password === "string" ? body.password : "", u && u.hash);
    if (!ok || !u) {
      await Promise.all([db.registrarIntento(kE), db.registrarIntento(kC)]);
      await espera(600);
      return json({ error: "password", mensaje: "El email o la contraseña no son correctos." }, 401);
    }
    if (!u.activo) return json({ error: "inactiva", mensaje: "Esta cuenta está desactivada. Hablá con quien administra Pulso." }, 403);
    await Promise.all([db.borrarIntentos(kE), db.actualizarUsuario(u.id, { ultimo_ingreso: new Date().toISOString() })]);
    return json({ ok: true, usuario: usuarioPublico(u) }, 200, { "set-cookie": cookieUsuario(request, u) });
  } catch (e) {
    console.error(e);
    return json({ error: e.codigo || "base", mensaje: e.codigo === "sin_tablas" ? "Faltan las tablas de cuentas en Supabase (corré supabase/esquema.sql)." : "No se pudo entrar. Probá de nuevo." }, 503);
  }
}

export async function DELETE(request) {
  const h = new Headers({ "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  cookiesCierre(request).forEach(c => h.append("set-cookie", c));
  return new Response(JSON.stringify({ ok: true }), { status: 200, headers: h });
}
