// Sesión del admin: una contraseña única (ADMIN_PASSWORD) y una cookie firmada con HMAC.
// Cambiar la contraseña invalida todas las sesiones abiertas.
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

export function esAdmin(request) {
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
