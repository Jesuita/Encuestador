// API del panel (requiere sesión): carga una organización y aplica los cambios que manda el navegador.
// Toda operación se hace dentro de la organización indicada (body.org o ?org=): una encuesta de otra
// organización no se puede leer, editar ni borrar desde acá.
import * as db from "../lib/db.js";
import { json, esJSON, sesion, puedePanel } from "../lib/auth.js";
import { limpiarRespuesta } from "../lib/encuestas.js";
import { asegurarOrganizaciones, orgPublica, marcaValida, slugDe, slugValido, nombreValido, nuevoIdOrg, TIPOS_ORG } from "../lib/organizaciones.js";

const ESTADOS = new Set(["borrador", "campo", "cerrada"]);
// Fotos de opciones: solo imágenes chicas embebidas (el panel las achica a 256 × 256).
const FOTO = /^data:image\/(webp|jpeg|png);base64,[A-Za-z0-9+/=]+$/, FOTO_MAX = 120000;
const limpiarFotos = d => (d.secciones || []).forEach(sec => (sec.preguntas || []).forEach(q => {
  if (!q || !("fotos" in q)) return;
  if (!Array.isArray(q.fotos) || !Array.isArray(q.opciones)) { delete q.fotos; return; }
  q.fotos = q.opciones.map((_, i) => typeof q.fotos[i] === "string" && q.fotos[i].length <= FOTO_MAX && FOTO.test(q.fotos[i]) ? q.fotos[i] : null);
}));
const OG_MAX = 400000, OG_IMG = /^data:image[/]jpeg;base64,[A-Za-z0-9+/=]+$/, OG_V = /^[a-z0-9]{1,40}$/;
const ALIAS = /^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/;
const ID = /^[A-Za-z0-9_-]{1,64}$/, CODIGO = /^[A-Z0-9]{4,12}$/, UUID = /^[0-9a-f-]{36}$/i;

function fallo(e) {
  if (e instanceof db.ErrorBase) {
    if (e.codigo === "slug" || (/slug/i.test(e.message) && /23505|duplicate/i.test(e.message))) return json({ error: "slug", mensaje: "Esa dirección ya la usa otra organización." }, 409);
    if (/23505|duplicate key/i.test(e.message)) return json({ error: "codigo", mensaje: "El código de la encuesta ya está en uso." }, 409);
    if (e.codigo === "sin_tablas") return json({ error: e.codigo, mensaje: "Falta actualizar la base: corré otra vez supabase/esquema.sql en Supabase." }, 503);
    return json({ error: e.codigo, mensaje: e.message }, 503);
  }
  console.error(e); return json({ error: "interno", mensaje: "Error inesperado al guardar." }, 500);
}

// Organización pedida, o la primera si no se indicó o ya no existe.
const elegir = (orgs, id) => orgs.find(o => o.id === id) || orgs[0];

export async function GET(request) { return conSesion(request, leer); }
export async function POST(request) { return conSesion(request, escribirOps); }

// Solo el equipo con sesión abierta. Si la sesión se usó hace rato, renueva la cookie (se cierra sola por inactividad).
async function conSesion(request, fn) {
  const s = await sesion(request).catch(() => null);
  if (!puedePanel(s)) return json({ error: "sesion", mensaje: "La sesión venció. Volvé a entrar." }, 401);
  const r = await fn(request);
  if (s.renovar) r.headers.append("set-cookie", s.renovar);
  return r;
}

async function leer(request) {
  try {
    const orgs = await asegurarOrganizaciones();
    const org = elegir(orgs, new URL(request.url).searchParams.get("org"));
    const [filas, todas] = await Promise.all([db.listarEncuestas(org.id), db.hayEncuestas()]);
    const resp = await db.respuestasDeEncuestas(filas.map(f => f.id));
    const por = {};
    resp.forEach(r => (por[r.encuesta_id] ||= []).push({ id: r.id, ts: Date.parse(r.creada), canal: r.canal, a: r.a,
      ...(r.origen === "simulada" ? { sim: true } : r.origen === "prueba" ? { prueba: true } : {}), ...(r.revisar ? { rev: r.revisar } : {}), ...(r.zona ? { z: r.zona } : {}) }));
    const encuestas = filas.map(f => ({ ...f.datos, id: f.id, codigo: f.codigo, estado: f.estado, respuestas: por[f.id] || [] }));
    // Visitas a sus páginas públicas: si fallan, el panel abre igual
    const visitas = await db.visitasDe([...filas.flatMap(f => ["e:" + f.id, "r:" + f.id]), "o:" + org.id, "landing"]).catch(e => { console.error("visitas", e); return {}; });
    return json({ organizaciones: orgs.map(orgPublica), org: orgPublica(org), encuestas, config: org.config || null,
      revisar: db.columnaRevisar(), vacio: !todas, visitas });
  } catch (e) { return fallo(e); }
}

async function escribirOps(request) {
  if (!esJSON(request)) return json({ error: "pedido", mensaje: "Pedido inválido." }, 415);
  let body; try { body = await request.json(); } catch { return json({ error: "pedido", mensaje: "El pedido llegó mal formado." }, 400); }
  const ops = Array.isArray(body.ops) ? body.ops : [];
  const ids = {}, out = {};
  try {
    const orgs = await asegurarOrganizaciones();
    const org = elegir(orgs, typeof body.org === "string" ? body.org : null);
    // Encuestas de esta organización (se consulta una vez por pedido)
    const propias = new Map((await db.listarEncuestas(org.id)).map(f => [f.id, f]));
    const deOtra = async id => !propias.has(id) && !!(await db.encuestaPorId(id));
    for (const op of ops) {
      if (op.op === "guardar") {
        const e = op.encuesta || {};
        if (!ID.test(e.id || "") || !ESTADOS.has(e.estado) || (e.codigo && !CODIGO.test(e.codigo))) return json({ error: "datos", mensaje: "Una encuesta tiene datos inválidos." }, 400);
        if (await deOtra(e.id)) return json({ error: "permiso", mensaje: "Esa encuesta es de otra organización." }, 403);
        const { respuestas, ...datos } = e; limpiarFotos(datos);
        // Link corto: minúsculas, números y guiones; único entre todas las encuestas
        if (datos.config && "alias" in datos.config) {
          const a = typeof datos.config.alias === "string" ? datos.config.alias.trim().toLowerCase() : "";
          if (!a) delete datos.config.alias;
          else {
            if (!ALIAS.test(a) || CODIGO.test(a.toUpperCase()) && !/[a-z]/.test(a)) return json({ error: "alias", mensaje: "El link corto puede tener de 3 a 40 letras, números o guiones, sin espacios ni acentos." }, 400);
            const otra = await db.encuestaPorAlias(a);
            if (otra && otra.id !== e.id) return json({ error: "alias", mensaje: `El link pulso.uno/e/${a} ya lo usa otra encuesta. Elegí otro.` }, 409);
            datos.config.alias = a;
          }
        }
        // Quién puede responder se elige en borrador: publicada, se conserva lo que tenía
        const antes = propias.get(e.id);
        if (antes && antes.estado && antes.estado !== "borrador" && datos.config) {
          const previo = antes.datos && antes.datos.config && antes.datos.config.acceso;
          if (previo) datos.config.acceso = previo; else delete datos.config.acceso;
        }
        await db.guardarEncuesta({ id: e.id, org_id: org.id, codigo: e.codigo || null, estado: e.estado, datos });
        propias.set(e.id, { id: e.id, estado: e.estado, datos });
      } else if (op.op === "og") {
        // Imagen para compartir el link de una encuesta propia (la dibuja el panel): JPEG de 1200 × 630.
        if (!ID.test(op.id || "") || !propias.has(op.id) || typeof op.img !== "string" || op.img.length > OG_MAX || !OG_IMG.test(op.img) || !OG_V.test(op.v || ""))
          return json({ error: "datos", mensaje: "La imagen para compartir no es válida." }, 400);
        await db.guardarAjuste("og:" + op.id, { img: op.img, v: op.v });
      } else if (op.op === "borrar") {
        if (ID.test(op.id || "") && propias.has(op.id)) { await db.borrarEncuesta(op.id); propias.delete(op.id); }
      } else if (op.op === "respuestas") {
        if (!ID.test(op.id || "") || !Array.isArray(op.respuestas) || !propias.has(op.id)) continue;
        const datos = propias.get(op.id).datos;
        const filas = op.respuestas.slice(0, 5000).map(r => ({ a: limpiarRespuesta(datos, r.a) || {}, canal: String(r.canal || "Online").slice(0, 30),
          origen: r.sim ? "simulada" : "prueba", creada: Number.isFinite(r.ts) ? new Date(r.ts).toISOString() : undefined }));
        ids[op.id] = await db.insertarRespuestas(op.id, filas);
      } else if (op.op === "revisar") {
        // El equipo decide sobre respuestas marcadas: «cuenta» (valor null) o «descartada»
        if (!ID.test(op.id || "") || !Array.isArray(op.ids) || ![null, "descartada"].includes(op.valor)) return json({ error: "datos", mensaje: "Pedido de revisión inválido." }, 400);
        if (!propias.has(op.id)) return json({ error: "permiso", mensaje: "Esa encuesta es de otra organización." }, 403);
        if (!db.columnaRevisar()) return json({ error: "sin_columna", mensaje: "Falta actualizar la base: corré otra vez supabase/esquema.sql en Supabase." }, 409);
        await db.marcarRevision(op.id, op.ids.filter(x => typeof x === "string" && UUID.test(x)).slice(0, 5000), op.valor);
      } else if (op.op === "config") {
        const v = op.valor;
        if (!v || !Array.isArray(v.barrios) || v.barrios.length < 2) return json({ error: "datos", mensaje: "Configuración inválida." }, 400);
        await db.actualizarOrganizacion(org.id, { config: v });
      } else if (op.op === "org-marca") {
        const m = op.marca && typeof op.marca === "object" ? op.marca : {};
        if (m.logo && !marcaValida({ logo: m.logo })) return json({ error: "datos", mensaje: "El logo no es una imagen válida o pesa demasiado." }, 400);
        if (m.color && !marcaValida({ color: m.color })) return json({ error: "datos", mensaje: "El color no es válido." }, 400);
        if (m.color2 && !marcaValida({ color2: m.color2 })) return json({ error: "datos", mensaje: "El color secundario no es válido." }, 400);
        const marca = marcaValida(m);
        await db.actualizarOrganizacion(org.id, { marca });
        out.marca = marca;
      } else if (op.op === "org-datos" || op.op === "org-nueva") {
        // Datos de la organización actual, o una organización nueva
        const nombre = String(op.nombre || "").trim(), tipo = TIPOS_ORG.includes(op.tipo) ? op.tipo : "municipio";
        const slug = String(op.slug || slugDe(nombre)).trim().toLowerCase();
        if (!nombreValido(nombre)) return json({ error: "datos", mensaje: "El nombre debe tener entre 2 y 80 caracteres." }, 400);
        const malSlug = slugValido(slug); if (malSlug) return json({ error: "slug", mensaje: malSlug }, 400);
        const otra = await db.organizacionPorSlug(slug);
        if (otra && (op.op === "org-nueva" || otra.id !== org.id)) return json({ error: "slug", mensaje: "Esa dirección ya la usa otra organización." }, 409);
        if (op.op === "org-datos") await db.actualizarOrganizacion(org.id, { nombre, tipo, slug });
        else out.org = orgPublica(await db.crearOrganizacion({ id: nuevoIdOrg(), slug, nombre, tipo, config: null }));
      }
    }
    return json({ ok: true, ids, ...out });
  } catch (e) { return fallo(e); }
}
