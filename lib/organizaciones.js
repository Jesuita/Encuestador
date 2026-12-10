// Organizaciones (clientes): direcciones públicas, la organización de cada encuesta y la migración
// automática de los datos de antes (un solo municipio guardado en «ajustes») a la primera organización.
import { randomUUID } from "node:crypto";
import * as db from "./db.js";

export const TIPOS_ORG = ["municipio", "consultora", "campaña", "otra"];
// Palabras que no pueden ser la dirección de una organización (rutas del sitio y nombres propios de Pulso)
const RESERVADAS = new Set(["admin", "api", "app", "e", "r", "encuestas", "resultados", "pulso", "nueva", "nuevo", "login", "registro", "cuenta", "ayuda", "soporte", "www", "static", "og"]);

export const slugDe = txt => String(txt || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
  .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40).replace(/-+$/, "");
export function slugValido(s) {
  if (!/^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/.test(s || "") || s.length < 3) return "La dirección debe tener entre 3 y 40 letras, números o guiones.";
  if (RESERVADAS.has(s)) return "Esa dirección está reservada. Elegí otra.";
  return null;
}
export const nombreValido = n => typeof n === "string" && n.trim().length >= 2 && n.trim().length <= 80;

// Marca propia de la organización: logo (imagen chica embebida, ya achicada en el panel), colores principal y
// secundario, la paleta importada de su archivo de marca y qué se ve arriba (logo, logo y nombre, o solo el nombre).
const LOGO = /^data:image\/(webp|png|jpeg);base64,[A-Za-z0-9+/=]+$/, LOGO_MAX = 200000, COLOR = /^#[0-9a-f]{6}$/;
export const CABECERAS = ["logo", "logo-nombre", "nombre"];
const hex = c => typeof c === "string" && COLOR.test(c.toLowerCase()) ? c.toLowerCase() : null;
export function marcaValida(m) {
  if (!m || typeof m !== "object") return null;
  const logo = typeof m.logo === "string" && m.logo.length <= LOGO_MAX && LOGO.test(m.logo) ? m.logo : null;
  const color = hex(m.color), color2 = hex(m.color2);
  const paleta = Array.isArray(m.paleta) ? [...new Set(m.paleta.map(hex).filter(Boolean))].slice(0, 12) : [];
  const cabecera = CABECERAS.includes(m.cabecera) ? m.cabecera : "logo";
  const portada = portadaValida(m.portada);
  return logo || color || color2 || paleta.length || portada ? { logo, color, color2, paleta, cabecera, portada } : null;
}
// Portada de su página pública: estilo prearmado, fondo, tipografía, textos propios, encuesta destacada y efectos.
export const ESTILOS = ["satelite", "pulso", "minimo", "institucional", "campana", "editorial"], FONDOS = ["liso", "degradado", "mapa", "degradado-mapa", "noche", "satelite"], FUENTES = ["pulso", "serif", "redonda", "condensada"];
// Qué se lista en su página: todo, solo los resultados publicados o nada (las encuestas se abren solo con su link).
export const LISTADOS = ["todo", "resultados", "nada"];
export const listadoDe = o => { const m = o && marcaValida(o.marca); return m && m.portada ? m.portada.listado : "todo"; };
const texto = (t, max) => typeof t === "string" ? t.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "";
// Como texto() pero respeta los párrafos (hasta una línea en blanco entre ellos)
const parrafos = (t, max) => typeof t === "string" ? t.replace(/\r/g, "").split(/\n\s*\n+/).map(x => texto(x, max)).filter(Boolean).join("\n\n").slice(0, max) : "";
export function portadaValida(p) {
  if (!p || typeof p !== "object") return null;
  return {
    estilo: ESTILOS.includes(p.estilo) ? p.estilo : null,
    fondo: FONDOS.includes(p.fondo) ? p.fondo : "liso",
    fuente: FUENTES.includes(p.fuente) ? p.fuente : "pulso",
    titulo: texto(p.titulo, 90), bajada: texto(p.bajada, 280), quienes: parrafos(p.quienes, 700),
    destacar: p.destacar === true, efectos: p.efectos === true,
    listado: LISTADOS.includes(p.listado) ? p.listado : "todo",
  };
}
// Lo que ve el público de una organización: nombre, dirección y marca, sin datos internos.
// conLogo = false en los listados de muchas organizaciones, para no mandar todos los logos.
export const orgPublica = (o, conLogo = true) => {
  if (!o) return null;
  const m = marcaValida(o.marca), marca = m && !conLogo ? { ...m, logo: null, portada: null } : m;
  return { id: o.id, slug: o.slug, nombre: o.nombre, tipo: o.tipo, verificada: !!o.verificada, marca };
};
export function configPublica(o) {
  if (!o || !o.config) return null;
  const { encuestadores, ...resto } = o.config; // los encuestadores son datos internos
  return resto;
}

// Garantiza que haya al menos una organización y que toda encuesta tenga la suya. Devuelve la lista.
export async function asegurarOrganizaciones() {
  let orgs = await db.listarOrganizaciones();
  if (!orgs.length) {
    const config = await db.leerAjuste("municipio").catch(() => null);
    const nombre = (config && config.municipio) || "Mi organización";
    let slug = slugDe(nombre); if (slugValido(slug)) slug = "principal";
    try { await db.crearOrganizacion({ id: nuevoIdOrg(), slug, nombre, tipo: "municipio", config }); }
    catch (e) { if (!/23505|duplicate|slug/i.test(e.message)) throw e; } // otro pedido la creó al mismo tiempo
    orgs = await db.listarOrganizaciones();
  }
  await db.asignarEncuestasSinOrg(orgs[0].id);
  return orgs;
}

// Organización de una encuesta (las anteriores a las organizaciones caen en la primera).
export async function orgDeEncuesta(fila) {
  if (fila && fila.org_id) { const o = await db.organizacion(fila.org_id); if (o) return o; }
  return (await db.listarOrganizaciones())[0] || null;
}

export const nuevoIdOrg = () => "o" + randomUUID().replace(/-/g, "").slice(0, 11);
