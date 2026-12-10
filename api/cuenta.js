// Cuenta propia y equipo de Pulso. Todo por POST con { op, ... }:
// - recuperar { email }: manda un link para elegir contraseña nueva (vence en 1 hora). Responde igual exista o no la cuenta.
// - ver-link { token }: datos para mostrar el formulario del link (email y si es alta o recuperación).
// - elegir-clave { token, clave }: usa el link (alta o recuperación), guarda la contraseña y deja la sesión abierta.
// - cambiar-clave { actual, nueva } y perfil { nombre }: para la cuenta con sesión abierta.
// - equipo, equipo-alta { email, nombre }, equipo-reenviar { id }, equipo-activo { id, activo }: solo el equipo de Pulso.
import * as db from "../lib/db.js";
import { json, esJSON, sesion, puedePanel, usuarioPublico, cookieUsuario, conexion } from "../lib/auth.js";
import { hashClave, verificarClave, problemaClave, normEmail, emailValido, nuevoToken, hashToken, VENCE } from "../lib/cuentas.js";
import { enviar, plantilla, ErrorCorreo } from "../lib/correo.js";

const hace = min => new Date(Date.now() - min * 60e3).toISOString();
const origen = request => (process.env.SITIO_URL || new URL(request.url).origin).replace(/\/+$/, "");

async function mandarLink(request, u, tipo) {
  const { token, id } = nuevoToken();
  await db.crearToken({ id, usuario_id: u.id, tipo, vence: new Date(Date.now() + VENCE[tipo]).toISOString() });
  const link = `${origen(request)}/admin#clave=${token}`;
  const hola = u.nombre ? `Hola, ${u.nombre}.` : "Hola.";
  const c = tipo === "alta"
    ? { asunto: "Tu cuenta en Pulso", ...plantilla({ titulo: "Te sumaron al equipo de Pulso", link, boton: "Elegir mi contraseña",
        parrafos: [`${hola} Ya tenés una cuenta para entrar al panel de Pulso con este email (${u.email}).`, "Para activarla, elegí tu contraseña desde este link. Vence en 7 días y sirve una sola vez."],
        pie: "Si no esperabas este correo, ignoralo: sin el link nadie puede activar la cuenta." }) }
    : { asunto: "Recuperar tu contraseña de Pulso", ...plantilla({ titulo: "Elegí una contraseña nueva", link, boton: "Elegir contraseña nueva",
        parrafos: [`${hola} Pidieron recuperar la contraseña de tu cuenta de Pulso. Si fuiste vos, elegí una nueva desde este link. Vence en 1 hora y sirve una sola vez.`],
        pie: "Si no lo pediste, ignorá este correo: tu contraseña sigue igual." }) };
  try { return { envio: await enviar({ para: u.email, asunto: c.asunto, html: c.html, texto: c.texto }), link }; }
  catch (e) { if (e instanceof ErrorCorreo) return { envio: "error", link, error: e.message }; throw e; }
}

// Link válido: existe, no se usó, no venció y la cuenta sigue activa.
async function linkValido(token) {
  if (typeof token !== "string" || token.length < 20 || token.length > 100) return null;
  const t = await db.token(hashToken(token));
  if (!t || t.usado || Date.parse(t.vence) < Date.now()) return null;
  const u = await db.usuarioPorId(t.usuario_id);
  return u && u.activo ? { t, u } : null;
}
const LINK_MAL = { error: "link", mensaje: "El link venció o ya se usó. Pedí uno nuevo desde «¿Olvidaste tu contraseña?»." };

export async function POST(request) {
  if (!esJSON(request)) return json({ error: "pedido", mensaje: "Pedido inválido." }, 415);
  let b; try { b = await request.json(); } catch { return json({ error: "pedido", mensaje: "El pedido llegó mal formado." }, 400); }
  try {
    switch (b.op) {
      case "recuperar": {
        const email = normEmail(b.email);
        if (!emailValido(email)) return json({ error: "email", mensaje: "Revisá el email." }, 400);
        const kE = `recuperar:e:${email}`, kC = `recuperar:c:${conexion(request)}`;
        const [nE, nC] = await Promise.all([db.contarIntentos(kE, hace(60)), db.contarIntentos(kC, hace(60))]);
        if (nE >= 3 || nC >= 10) return json({ error: "limite", mensaje: "Ya pediste varios links. Revisá tu correo (también en spam) o probá en una hora." }, 429);
        await Promise.all([db.registrarIntento(kE), db.registrarIntento(kC)]);
        const u = await db.usuarioPorEmail(email);
        if (u && u.activo) { const r = await mandarLink(request, u, u.hash ? "recuperar" : "alta"); if (r.envio === "error") return json({ error: "correo", mensaje: "No pudimos mandar el correo. Pedile un link a quien administra Pulso." }, 503); }
        return json({ ok: true, mensaje: "Si hay una cuenta con ese email, te mandamos un link para elegir una contraseña nueva. Revisá también la carpeta de spam." });
      }
      case "ver-link": {
        const v = await linkValido(b.token); if (!v) return json(LINK_MAL, 410);
        return json({ ok: true, tipo: v.t.tipo, email: v.u.email, nombre: v.u.nombre || "" });
      }
      case "elegir-clave": {
        const v = await linkValido(b.token); if (!v) return json(LINK_MAL, 410);
        const p = await problemaClave(b.clave, v.u.email); if (p) return json({ error: "clave", mensaje: p }, 400);
        const ahora = new Date().toISOString(), version = (v.u.version || 1) + 1;
        await db.actualizarUsuario(v.u.id, { hash: await hashClave(b.clave), verificado: v.u.verificado || ahora, version, ultimo_ingreso: ahora });
        await db.anularTokens(v.u.id);
        const u = { ...v.u, version };
        return json({ ok: true, usuario: usuarioPublico(u) }, 200, { "set-cookie": cookieUsuario(request, u) });
      }
    }

    // De acá en adelante, con sesión abierta
    const s = await sesion(request);
    if (!s) return json({ error: "sesion", mensaje: "Tu sesión venció. Volvé a entrar." }, 401);
    const yo = s.tipo === "usuario" ? s.usuario : null;
    switch (b.op) {
      case "perfil": {
        if (!yo) return json({ error: "legado", mensaje: "Entraste con la contraseña del equipo: creá tu cuenta para tener perfil." }, 400);
        const nombre = typeof b.nombre === "string" ? b.nombre.trim().slice(0, 80) : "";
        await db.actualizarUsuario(yo.id, { nombre: nombre || null });
        return json({ ok: true, usuario: usuarioPublico({ ...yo, nombre }) });
      }
      case "cambiar-clave": {
        if (!yo) return json({ error: "legado", mensaje: "Entraste con la contraseña del equipo: creá tu cuenta primero." }, 400);
        const k = `ingreso:e:${yo.email}`;
        if (await db.contarIntentos(k, hace(15)) >= 5) return json({ error: "limite", mensaje: "Hubo demasiados intentos. Esperá 15 minutos." }, 429);
        if (!(await verificarClave(typeof b.actual === "string" ? b.actual : "", yo.hash))) { await db.registrarIntento(k); return json({ error: "actual", mensaje: "La contraseña actual no es correcta." }, 400); }
        if (b.nueva === b.actual) return json({ error: "clave", mensaje: "La contraseña nueva tiene que ser distinta de la actual." }, 400);
        const p = await problemaClave(b.nueva, yo.email); if (p) return json({ error: "clave", mensaje: p }, 400);
        const version = (yo.version || 1) + 1;
        await db.actualizarUsuario(yo.id, { hash: await hashClave(b.nueva), version });
        await db.anularTokens(yo.id);
        return json({ ok: true, mensaje: "Listo, cambiaste tu contraseña. Se cerraron las sesiones abiertas en otros dispositivos." }, 200, { "set-cookie": cookieUsuario(request, { ...yo, version }) });
      }
    }

    // Equipo de Pulso
    if (!puedePanel(s)) return json({ error: "permiso", mensaje: "No tenés permiso para esto." }, 403);
    switch (b.op) {
      case "equipo": return json({ ok: true, usuarios: await db.listarUsuarios(), yo: yo ? yo.id : null });
      case "equipo-alta": {
        const email = normEmail(b.email), nombre = typeof b.nombre === "string" ? b.nombre.trim().slice(0, 80) : "";
        if (!emailValido(email)) return json({ error: "email", mensaje: "Revisá el email." }, 400);
        if (await db.usuarioPorEmail(email)) return json({ error: "existe", mensaje: "Ya hay una cuenta con ese email." }, 409);
        const u = await db.crearUsuario({ email, nombre, superadmin: true });
        const r = await mandarLink(request, u, "alta");
        return json({ ok: true, usuario: { ...u, hash: undefined, conClave: false }, ...enviado(r) });
      }
      case "equipo-reenviar": {
        const u = typeof b.id === "string" && await db.usuarioPorId(b.id);
        if (!u) return json({ error: "no_existe", mensaje: "Esa cuenta no existe." }, 404);
        if (!u.activo) return json({ error: "inactiva", mensaje: "La cuenta está desactivada: reactivala primero." }, 400);
        const r = await mandarLink(request, u, u.hash ? "recuperar" : "alta");
        return json({ ok: true, ...enviado(r) });
      }
      case "equipo-activo": {
        const u = typeof b.id === "string" && await db.usuarioPorId(b.id);
        if (!u) return json({ error: "no_existe", mensaje: "Esa cuenta no existe." }, 404);
        if (yo && u.id === yo.id) return json({ error: "propia", mensaje: "No podés desactivar tu propia cuenta." }, 400);
        const activo = !!b.activo;
        if (!activo && u.activo && u.hash) { // no dejar el panel sin nadie que pueda entrar con su cuenta
          const otras = (await db.listarUsuarios()).filter(x => x.id !== u.id && x.activo && x.conClave).length;
          if (!otras) return json({ error: "ultima", mensaje: "Es la única cuenta activa con contraseña: si la desactivás, nadie más puede entrar. Sumá otra persona primero." }, 400);
        }
        await db.actualizarUsuario(u.id, activo ? { activo } : { activo, version: (u.version || 1) + 1 }); // desactivar cierra sus sesiones
        if (!activo) await db.anularTokens(u.id);
        return json({ ok: true });
      }
    }
    return json({ error: "op", mensaje: "Operación desconocida." }, 400);
  } catch (e) {
    console.error(e);
    if (e instanceof ErrorCorreo) return json({ error: "correo", mensaje: e.message }, 503);
    return json({ error: e.codigo || "base", mensaje: e.codigo === "sin_tablas" ? "Faltan las tablas de cuentas en Supabase (corré supabase/esquema.sql)." : "Algo salió mal. Probá de nuevo." }, 503);
  }
}

// Si el correo salió, no hace falta mostrar el link. Si no se pudo mandar (o estamos en local), el panel lo muestra
// para copiarlo y mandarlo a mano: solo lo ve el equipo de Pulso.
function enviado(r) {
  if (r.envio === "enviado") return { envio: "enviado" };
  return { envio: r.envio || "sin_correo", link: r.link || null, aviso: r.error || null };
}
