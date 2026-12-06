// Acceso a datos. En Vercel usa Supabase por su API REST (sin dependencias) con la clave de servicio,
// que nunca sale del servidor. Para probar en la computadora, PULSO_DB_ARCHIVO guarda todo en un JSON.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { randomUUID } from "node:crypto";

const URL_SB = (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "").trim().replace(/\/+$/, "").replace(/\/rest\/v1$/i, ""); // tolera que peguen la URL de la API
const KEY_SB = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || "";
const ARCHIVO = process.env.PULSO_DB_ARCHIVO || "";

export const baseConfigurada = () => !!((URL_SB && KEY_SB) || ARCHIVO);

export class ErrorBase extends Error {
  constructor(mensaje, codigo) { super(mensaje); this.codigo = codigo; }
}

// ---------- Supabase (PostgREST) ----------
function cabeceras(extra = {}) {
  const h = { apikey: KEY_SB, "content-type": "application/json", ...extra };
  if (!KEY_SB.startsWith("sb_")) h.authorization = `Bearer ${KEY_SB}`; // las claves nuevas (sb_secret_…) van solo en apikey
  return h;
}
async function sb(ruta, { method = "GET", body, headers } = {}) {
  const r = await fetch(`${URL_SB}/rest/v1/${ruta}`, { method, headers: cabeceras(headers), body: body === undefined ? undefined : JSON.stringify(body) });
  if (!r.ok) {
    const t = await r.text().catch(() => "");
    // 42703 / PGRST204: falta una columna (la base es de antes de una actualización del esquema)
    if (/42703|PGRST204/.test(t)) throw new ErrorBase(`Falta una columna en Supabase: ${t.slice(0, 200)}`, "sin_columna");
    // 42P01 / PGRST205: la tabla no existe (falta correr supabase/esquema.sql)
    if (/42P01|PGRST205|does not exist|Could not find the table/i.test(t)) throw new ErrorBase("Faltan las tablas en Supabase: corré supabase/esquema.sql.", "sin_tablas");
    const e = new ErrorBase(`Error de la base (${r.status}): ${t.slice(0, 200)}`, "base");
    e.status = r.status; e.pgcode = (/"code"\s*:\s*"([^"]+)"/.exec(t) || [])[1] || null;
    throw e;
  }
  return r;
}

// Diagnóstico sin datos sensibles: qué tipo de clave hay cargada y si la dirección tiene la forma esperada.
export function diagnosticoConfig() {
  let clave = KEY_SB ? "otra" : "falta";
  if (KEY_SB.startsWith("sb_secret_")) clave = "sb_secret";
  else if (KEY_SB.startsWith("sb_publishable_")) clave = "sb_publishable (pública: no sirve)";
  else if (KEY_SB.split(".").length === 3) {
    try { const rol = JSON.parse(Buffer.from(KEY_SB.split(".")[1], "base64url").toString()).role; clave = `jwt rol=${rol}${rol === "service_role" ? "" : " (no sirve)"}`; } catch { clave = "jwt ilegible"; }
  }
  const url = !URL_SB ? "falta" : /^https:\/\/[a-z0-9]+\.supabase\.co$/.test(URL_SB) ? "ok" : "forma rara (debe ser https://xxxx.supabase.co)";
  return { url, clave, variable_clave: process.env.SUPABASE_SERVICE_ROLE_KEY ? "SUPABASE_SERVICE_ROLE_KEY" : process.env.SUPABASE_SECRET_KEY ? "SUPABASE_SECRET_KEY" : "ninguna" };
}
async function sbTodo(ruta) { // pagina de a 1000 filas (límite por defecto de Supabase)
  const out = [];
  for (let desde = 0; ; desde += 1000) {
    const r = await sb(ruta, { headers: { range: `${desde}-${desde + 999}`, "range-unit": "items" } });
    const filas = await r.json(); out.push(...filas);
    if (filas.length < 1000) return out;
  }
}
const q = encodeURIComponent;

// ---------- Archivo local (solo desarrollo) ----------
function leer() {
  if (!existsSync(ARCHIVO)) return { encuestas: [], respuestas: [], ajustes: {} };
  return JSON.parse(readFileSync(ARCHIVO, "utf8"));
}
function escribir(d) { writeFileSync(ARCHIVO, JSON.stringify(d)); }

// ---------- Operaciones ----------
export async function verificar() {
  if (ARCHIVO) return true;
  await sb("encuestas?select=id&limit=1"); await sb("respuestas?select=id&limit=1"); await sb("ajustes?select=clave&limit=1");
  return true;
}

export async function listarEncuestas() {
  if (ARCHIVO) return leer().encuestas;
  return sbTodo("encuestas?select=id,codigo,estado,datos,actualizada&order=creada.desc");
}

export async function encuestaPorCodigo(codigo) {
  if (ARCHIVO) return leer().encuestas.find(e => e.codigo === codigo) || null;
  const r = await sb(`encuestas?select=id,codigo,estado,datos,actualizada&codigo=eq.${q(codigo)}&limit=1`);
  return (await r.json())[0] || null;
}

export async function guardarEncuesta(e) {
  const fila = { id: e.id, codigo: e.codigo || null, estado: e.estado, datos: e.datos, actualizada: new Date().toISOString() };
  if (ARCHIVO) {
    const d = leer(), i = d.encuestas.findIndex(x => x.id === e.id);
    if (fila.codigo && d.encuestas.some(x => x.codigo === fila.codigo && x.id !== e.id)) throw new ErrorBase("Ese código ya lo usa otra encuesta.", "codigo");
    if (i >= 0) d.encuestas[i] = { ...d.encuestas[i], ...fila }; else d.encuestas.unshift({ ...fila, creada: fila.actualizada });
    escribir(d); return;
  }
  await sb("encuestas?on_conflict=id", { method: "POST", body: fila, headers: { prefer: "resolution=merge-duplicates,return=minimal" } });
}

export async function borrarEncuesta(id) {
  if (ARCHIVO) { const d = leer(); d.encuestas = d.encuestas.filter(x => x.id !== id); d.respuestas = d.respuestas.filter(x => x.encuesta_id !== id); escribir(d); return; }
  await sb(`encuestas?id=eq.${q(id)}`, { method: "DELETE", headers: { prefer: "return=minimal" } });
}

// Columna «revisar» (respuestas sospechosas que quedan fuera de los resultados hasta que el equipo decida).
// Si la base es anterior a esa columna, todo sigue funcionando sin marcar nada hasta que se corra el esquema.
let SIN_REV = false;
export const columnaRevisar = () => ARCHIVO ? true : !SIN_REV;
async function conRevisar(con, sin) {
  if (SIN_REV) return sin();
  try { return await con(); } catch (e) {
    if (!(e instanceof ErrorBase && e.codigo === "sin_columna" && /revisar/.test(e.message))) throw e;
    SIN_REV = true; return sin();
  }
}
const COLS_R = "id,encuesta_id,a,canal,origen,creada";
export async function respuestasDe(encuestaId) {
  if (ARCHIVO) return leer().respuestas.filter(r => r.encuesta_id === encuestaId);
  const ruta = cols => `respuestas?select=${cols}&encuesta_id=eq.${q(encuestaId)}&order=creada.asc`;
  return conRevisar(() => sbTodo(ruta(COLS_R + ",revisar")), () => sbTodo(ruta(COLS_R)));
}
export async function todasLasRespuestas() {
  if (ARCHIVO) return leer().respuestas;
  return conRevisar(() => sbTodo(`respuestas?select=${COLS_R},revisar&order=creada.asc`), () => sbTodo(`respuestas?select=${COLS_R}&order=creada.asc`));
}

// filas: [{ a, canal, origen, huella, revisar?, creada? }] → devuelve los ids en el mismo orden
export async function insertarRespuestas(encuestaId, filas) {
  const rows = filas.map(f => ({ id: randomUUID(), encuesta_id: encuestaId, a: f.a, canal: f.canal || "Online", origen: f.origen || "web", huella: f.huella || null,
    creada: f.creada || new Date().toISOString(), ...(f.revisar ? { revisar: f.revisar } : {}) }));
  if (ARCHIVO) { const d = leer(); d.respuestas.push(...rows); escribir(d); return rows.map(r => r.id); }
  const enviar = rs => (async () => { for (let i = 0; i < rs.length; i += 500) await sb("respuestas", { method: "POST", body: rs.slice(i, i + 500), headers: { prefer: "return=minimal" } }); })();
  const conMarca = rows.some(r => r.revisar);
  if (!conMarca) await enviar(rows);
  else await conRevisar(() => enviar(rows), () => enviar(rows.map(({ revisar, ...r }) => r)));
  return rows.map(r => r.id);
}

// Decisión del equipo sobre respuestas marcadas: null = cuenta normalmente, "descartada" = queda fuera.
export async function marcarRevision(encuestaId, ids, valor) {
  if (!ids.length) return;
  if (ARCHIVO) { const d = leer(), set = new Set(ids); d.respuestas.forEach(r => { if (r.encuesta_id === encuestaId && set.has(r.id)) { if (valor) r.revisar = valor; else delete r.revisar; } }); escribir(d); return; }
  for (let i = 0; i < ids.length; i += 200)
    await sb(`respuestas?encuesta_id=eq.${q(encuestaId)}&id=in.(${ids.slice(i, i + 200).map(q).join(",")})`, { method: "PATCH", body: { revisar: valor }, headers: { prefer: "return=minimal" } });
}

export async function contarHuella(encuestaId, huella, desdeISO) {
  if (ARCHIVO) return leer().respuestas.filter(r => r.encuesta_id === encuestaId && r.huella === huella && r.creada >= desdeISO).length;
  const r = await sb(`respuestas?select=id&encuesta_id=eq.${q(encuestaId)}&huella=eq.${q(huella)}&creada=gte.${q(desdeISO)}`,
    { headers: { prefer: "count=exact", range: "0-0", "range-unit": "items" } });
  const m = /\/(\d+)$/.exec(r.headers.get("content-range") || ""); return m ? +m[1] : 0;
}

export async function leerAjuste(clave) {
  if (ARCHIVO) return leer().ajustes[clave] ?? null;
  const r = await sb(`ajustes?select=valor&clave=eq.${q(clave)}&limit=1`);
  const f = (await r.json())[0]; return f ? f.valor : null;
}
export async function guardarAjuste(clave, valor) {
  if (ARCHIVO) { const d = leer(); d.ajustes[clave] = valor; escribir(d); return; }
  await sb("ajustes?on_conflict=clave", { method: "POST", body: { clave, valor, actualizada: new Date().toISOString() }, headers: { prefer: "resolution=merge-duplicates,return=minimal" } });
}

// { encuestaId: cantidad de respuestas reales } (sin pruebas, simuladas ni marcadas para revisar)
export async function conteosReales() {
  const filas = ARCHIVO ? leer().respuestas.filter(r => (r.origen || "web") === "web")
    : await conRevisar(() => sbTodo("respuestas?select=encuesta_id&origen=eq.web&revisar=is.null"), () => sbTodo("respuestas?select=encuesta_id&origen=eq.web"));
  const out = {}; filas.forEach(r => { if (!r.revisar) out[r.encuesta_id] = (out[r.encuesta_id] || 0) + 1; }); return out;
}

// ---------- Consultas comerciales (formulario de la landing) ----------
export async function guardarContacto(c) {
  const fila = { id: randomUUID(), ...c, creada: new Date().toISOString() };
  if (ARCHIVO) { const d = leer(); (d.contactos ||= []).unshift(fila); escribir(d); return; }
  await sb("contactos", { method: "POST", body: fila, headers: { prefer: "return=minimal" } });
}
export async function listarContactos() {
  if (ARCHIVO) return leer().contactos || [];
  return sbTodo("contactos?select=id,nombre,organizacion,contacto,tipo,mensaje,creada&order=creada.desc");
}
export async function contarContactosHuella(huella, desdeISO) {
  if (ARCHIVO) return (leer().contactos || []).filter(c => c.huella === huella && c.creada >= desdeISO).length;
  const r = await sb(`contactos?select=id&huella=eq.${q(huella)}&creada=gte.${q(desdeISO)}`, { headers: { prefer: "count=exact", range: "0-0", "range-unit": "items" } });
  const m = /\/(\d+)$/.exec(r.headers.get("content-range") || ""); return m ? +m[1] : 0;
}
