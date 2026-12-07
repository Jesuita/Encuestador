// Sesiones del panel. Dos formas de entrar:
// - Cuenta propia (email y contraseña): cookie «pulso_sesion» firmada con HMAC, con el id y la versión de la cuenta.
//   Se cierra sola tras 3 días sin uso y a los 30 días como máximo; cambiar la contraseña cierra las demás sesiones.
// - Contraseña única del equipo (ADMIN_PASSWORD), solo durante la transición: cookie «pulso_admin». Al sacar la
//   variable de Vercel deja de funcionar.
import { createHmac, createHash, timingSafeEqual } from "node:crypto";

const COOKIE = "pulso_admin";
const DURACION = 7 * 24 * 3600; // segundos

export const adminConfigurado = () => !!process.env.ADMIN_PASSWORD;

function secreto() {
  return createHash("sha256").update(`pulso|${process.env.SESSION_SECRET || ""}|${process.env.ADMIN_PASSWORD || ""}|${process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || ""}`).digest();
}
const firmar = txt => createHmac("sha256", secreto()).update(txt).digest("base64url");
const iguales = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && timingSafeEqual(x, y); };

export function passwordCorrecta(p) {
  const real = process.env.ADMIN_PASSWORD;
  if (!real || typeof p !== "string") return false;
  // compara hashes para no filtrar el largo de la contraseña
  return iguales(createHash("sha256").update(p).digest("hex"), createHash("sha256").update(real).digest("hex"));
}

function leerCookie(request, nombre) {
  const c = request.headers.get("cookie") || "";
  for (const parte of c.split(/;\s*/)) { const i = parte.indexOf("="); if (i > 0 && parte.slice(0, i) === nombre) return decodeURIComponent(parte.slice(i + 1)); }
  return null;
}

function esLegado(request) {
  if (!adminConfigurado()) return false;
  const v = leerCookie(request, COOKIE); if (!v) return false;
  const [exp, firma] = v.split(".");
  if (!exp || !firma || !iguales(firma, firmar(exp))) return false;
  return +exp > Date.now() / 1000;
}

const seguro = request => new URL(request.url).protocol === "https:";
export function cookieSesion(request) {
  const exp = Math.floor(Date.now() / 1000) + DURACION;
  return `${COOKIE}=${exp}.${firmar(String(exp))}; Path=/; Max-Age=${DURACION}; HttpOnly; SameSite=Lax${seguro(request) ? "; Secure" : ""}`;
}
export function cookieCierre(request) {
  return `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax${seguro(request) ? "; Secure" : ""}`;
}

// Huella anónima para limitar envíos repetidos: no se puede revertir a la IP y cambia cada día.
export function huella(request, encuestaId) {
  const ip = (request.headers.get("x-forwarded-for") || "").split(",")[0].trim() || request.headers.get("x-real-ip") || "local";
  const dia = new Date().toISOString().slice(0, 10);
  return createHmac("sha256", secreto()).update(`${ip}|${encuestaId}|${dia}`).digest("base64url").slice(0, 22);
}

// Marca de «ya respondió» guardada por el servidor: cookie firmada por encuesta, que la página no puede leer
// ni fabricar. No identifica a nadie: solo dice que desde este navegador ya se respondió esa encuesta.
const DURACION_RESP = 180 * 24 * 3600;
const cookieResp = codigo => `pulso_r_${codigo}`;
export function yaRespondio(request, codigo) {
  const v = leerCookie(request, cookieResp(codigo)); if (!v) return false;
  const [ts, firma] = v.split(".");
  return !!ts && !!firma && iguales(firma, firmar(`resp|${codigo}|${ts}`));
}
export function cookieRespondio(request, codigo) {
  const ts = Date.now().toString(36);
  return `${cookieResp(codigo)}=${ts}.${firmar(`resp|${codigo}|${ts}`)}; Path=/api/publico; Max-Age=${DURACION_RESP}; HttpOnly; SameSite=Lax${seguro(request) ? "; Secure" : ""}`;
}

export const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers } });

// Pedidos que cambian datos: deben venir como JSON (un formulario de otro sitio no puede mandarlo sin permiso del navegador).
export const esJSON = request => (request.headers.get("content-type") || "").toLowerCase().startsWith("application/json");

// ---------- Cuentas propias ----------
const COOKIE_U = "pulso_sesion";
const INACTIVA = 3 * 24 * 3600, MAXIMA = 30 * 24 * 3600, RENOVAR = 3600; // segundos
// Clave aparte de la contraseña del equipo: sacar ADMIN_PASSWORD no cierra las sesiones de las cuentas.
const secretoCuentas = () => createHash("sha256").update(`pulso-cuentas|${process.env.SESSION_SECRET || ""}|${process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || ""}`).digest();
const firmarU = txt => createHmac("sha256", secretoCuentas()).update(txt).digest("base64url");
const ahoraS = () => Math.floor(Date.now() / 1000);

export function cookieUsuario(request, u, inicio = ahoraS()) {
  const datos = `${u.id}.${u.version}.${inicio}.${ahoraS()}`;
  return `${COOKIE_U}=${datos}.${firmarU(datos)}; Path=/; Max-Age=${INACTIVA}; HttpOnly; SameSite=Lax${seguro(request) ? "; Secure" : ""}`;
}
function leerUsuario(request) {
  const v = leerCookie(request, COOKIE_U); if (!v) return null;
  const p = v.split("."); if (p.length !== 5) return null;
  const [id, version, inicio, ultimo, firma] = p;
  if (!iguales(firma, firmarU(p.slice(0, 4).join(".")))) return null;
  const t = ahoraS();
  if (t - +ultimo > INACTIVA || t - +inicio > MAXIMA) return null;
  return { id, version: +version, inicio: +inicio, ultimo: +ultimo };
}

// Quién hace el pedido: { tipo: "usuario", usuario, renovar } | { tipo: "legado" } | null.
// «renovar» es la cookie nueva (con la última actividad) cuando conviene mandarla.
export async function sesion(request) {
  const c = leerUsuario(request);
  if (c) {
    const { usuarioPorId } = await import("./db.js");
    const u = await usuarioPorId(c.id).catch(() => null);
    if (u && u.activo && u.hash && u.version === c.version) {
      return { tipo: "usuario", usuario: u, renovar: ahoraS() - c.ultimo > RENOVAR ? cookieUsuario(request, u, c.inicio) : null };
    }
  }
  return esLegado(request) ? { tipo: "legado" } : null;
}
// Puede usar el panel: por ahora, el equipo de Pulso (cuentas de superadministrador) o la contraseña del equipo.
export const puedePanel = s => !!s && (s.tipo === "legado" || !!s.usuario.superadmin);
export async function esAdmin(request) { return puedePanel(await sesion(request)); }
export const cookiesCierre = request => [cookieCierre(request), `${COOKIE_U}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax${seguro(request) ? "; Secure" : ""}`];
// Datos de la cuenta que puede ver la página (nunca el hash).
export const usuarioPublico = u => u ? { id: u.id, email: u.email, nombre: u.nombre || "", superadmin: !!u.superadmin } : null;
// Conexión, sin guardar la IP: hash con la clave de las cuentas.
export function conexion(request) {
  const ip = (request.headers.get("x-forwarded-for") || "").split(",")[0].trim() || request.headers.get("x-real-ip") || "local";
  return createHmac("sha256", secretoCuentas()).update(`ip|${ip}`).digest("base64url").slice(0, 22);
}
