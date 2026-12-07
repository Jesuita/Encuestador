// Contraseñas, links de un solo uso y reglas de las cuentas.
import { scrypt, randomBytes, createHash, timingSafeEqual } from "node:crypto";

const N = 16384, R = 8, P = 1, LARGO = 64;
const scryptP = (clave, sal) => new Promise((ok, mal) => scrypt(clave.normalize("NFKC"), sal, LARGO, { N, r: R, p: P, maxmem: 64 * 1024 * 1024 }, (e, k) => e ? mal(e) : ok(k)));

export async function hashClave(clave) {
  const sal = randomBytes(16);
  return `s1$${N}$${R}$${P}$${sal.toString("base64url")}$${(await scryptP(clave, sal)).toString("base64url")}`;
}
const FALSO = "s1$16384$8$1$AAAAAAAAAAAAAAAAAAAAAA$" + "A".repeat(86);
// Sin cuenta, igual calcula un hash: así la demora no revela si el email existe.
export async function verificarClave(clave, hash) {
  const [v, , , , sal, h] = String(hash || FALSO).split("$");
  if (v !== "s1" || typeof clave !== "string") return false;
  const k = await scryptP(clave, Buffer.from(sal, "base64url")), real = Buffer.from(h, "base64url");
  return !!hash && real.length === k.length && timingSafeEqual(real, k);
}

export const normEmail = e => typeof e === "string" ? e.trim().toLowerCase() : "";
export const emailValido = e => e.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e);
export const MIN_CLAVE = 10;

// ¿Aparece en filtraciones conocidas? Consulta Have I Been Pwned por rango: solo viajan los 5 primeros caracteres
// del hash SHA-1, nunca la contraseña ni el hash completo. Si el servicio no responde, no bloquea.
async function filtrada(clave) {
  const h = createHash("sha1").update(clave).digest("hex").toUpperCase(), pre = h.slice(0, 5), suf = h.slice(5);
  try {
    const r = await fetch(`https://api.pwnedpasswords.com/range/${pre}`, { headers: { "add-padding": "true", "user-agent": "pulso-encuestas" }, signal: AbortSignal.timeout(2500) });
    if (!r.ok) return false;
    return (await r.text()).split("\n").some(l => { const [s, n] = l.trim().split(":"); return s === suf && +n > 0; });
  } catch { return false; }
}
// Devuelve un mensaje de error o null si la contraseña sirve.
export async function problemaClave(clave, email) {
  if (typeof clave !== "string" || clave.length < MIN_CLAVE) return `La contraseña tiene que tener al menos ${MIN_CLAVE} caracteres.`;
  if (clave.length > 200) return "La contraseña es demasiado larga.";
  if (email && clave.trim().toLowerCase() === email) return "La contraseña no puede ser tu email.";
  if (await filtrada(clave)) return "Esa contraseña aparece en filtraciones conocidas de otros sitios. Elegí otra.";
  return null;
}

// Link de un solo uso: el token va en el correo; en la base queda solo su hash.
export const hashToken = t => createHash("sha256").update(String(t)).digest("base64url");
export function nuevoToken() { const token = randomBytes(32).toString("base64url"); return { token, id: hashToken(token) }; }
export const VENCE = { alta: 7 * 24 * 3600e3, recuperar: 3600e3 };
