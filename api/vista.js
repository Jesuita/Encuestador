// Sirve la página de una encuesta (/e/CODIGO) con la vista previa para WhatsApp, Facebook y X:
// toma app.html y cambia el bloque de etiquetas og por el nombre y la descripción de esa encuesta.
import { readFile } from "node:fs/promises";
import * as db from "../lib/db.js";
import { orgDeEncuesta } from "../lib/organizaciones.js";

const CODIGO = /^[A-Z0-9]{4,12}$/;
const LECTOR = /whatsapp|facebookexternalhit|facebot|meta-externalagent|twitterbot|telegrambot|slackbot|linkedinbot|discordbot|skypeuripreview|pinterest|redditbot|applebot|bingpreview|vkshare|embedly|iframely|viber|signal|line\/|kakaotalk/i;
// La respuesta depende del navegador (página completa o mínima para vistas previas): sin guardarla en la CDN,
// para que nunca le llegue a WhatsApp la página completa ni a un vecino la mínima.
const CABECERAS = { "content-type": "text/html; charset=utf-8", "cache-control": "public, max-age=0, must-revalidate", vary: "User-Agent" };
const escAttr = s => String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

async function plantilla(request) {
  for (const u of [new URL("../prototipo/app.html", import.meta.url), `${process.cwd()}/prototipo/app.html`]) {
    try { return await readFile(u, "utf8"); } catch { /* probar la siguiente */ }
  }
  const r = await fetch(new URL("/app", request.url)); return r.text();
}

export async function GET(request) {
  const url = new URL(request.url);
  const crudo = url.searchParams.get("c") || (/^\/e\/([^/]+)/.exec(url.pathname) || [])[1] || "";
  const codigo = crudo.toUpperCase();
  // Link corto (pulso.uno/e/altagracia): si no es un código, se busca como alias y se redirige al código, que es
  // el link que usa todo lo demás (respuestas, imagen, resultados). Las vistas previas siguen la redirección.
  const alias = crudo.toLowerCase();
  if (/^[a-z0-9-]{3,40}$/.test(alias) && /[a-z-]/.test(alias) && db.baseConfigurada()) {
    try {
      const porCodigo = CODIGO.test(codigo) ? await db.encuestaPorCodigo(codigo) : null;
      const f = porCodigo ? null : await db.encuestaPorAlias(alias);
      if (f && f.codigo && f.estado !== "borrador") {
        const p = new URLSearchParams(url.search); p.delete("c");
        return new Response(null, { status: 302, headers: { location: `/e/${encodeURIComponent(f.codigo)}${p.toString() ? "?" + p : ""}`, "cache-control": "no-store" } });
      }
    } catch (e) { console.error("alias", e); }
  }
  let html = await plantilla(request);
  try {
    const fila = CODIGO.test(codigo) && db.baseConfigurada() ? await db.encuestaPorCodigo(codigo) : null;
    if (fila && fila.estado !== "borrador") {
      const s = fila.datos || {}, o = await orgDeEncuesta(fila).catch(() => null);
      const muni = { municipio: (o && o.config && o.config.municipio) || (o && o.nombre) || "" };
      const nq = (s.secciones || []).reduce((n, x) => n + (x.preguntas || []).length, 0), min = Math.max(1, Math.round(nq * .3));
      const titulo = s.nombre || "Encuesta";
      // WhatsApp muestra unas dos líneas de descripción: primero lo que decide si se abre (anónima y cuánto lleva).
      const corto = (t, max) => t.length > max ? t.slice(0, max - 1).replace(/\s+\S*$/, "") + "…" : t;
      const desc = fila.estado === "cerrada" ? "Esta encuesta ya cerró."
        : corto(`Anónima, ${min === 1 ? "un minuto" : `unos ${min} minutos`}. ${s.descripcion || `Sumá tu opinión${muni.municipio ? " sobre " + muni.municipio : ""}.`}`, 190);
      const enlace = `${url.origin}/e/${encodeURIComponent(fila.codigo)}`;
      // Imagen propia de la encuesta (la dibuja el panel al publicarla); si todavía no hay, la general del sitio.
      const v = typeof s.og === "string" && /^[a-z0-9]{1,40}$/.test(s.og) ? s.og : null;
      const imagen = v ? `${url.origin}/api/og?c=${encodeURIComponent(fila.codigo)}&v=${v}` : `${url.origin}/og.png?v=2`;
      const alt = v ? `${titulo}. Encuesta anónima en Pulso.` : "Pulso, encuestas de opinión";
      const og = `<!--og--><title>${escAttr(titulo)}</title>
<meta name="description" content="${escAttr(desc)}">
<link rel="canonical" href="${escAttr(enlace)}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Pulso">
<meta property="og:locale" content="es_AR">
<meta property="og:title" content="${escAttr(titulo)}">
<meta property="og:description" content="${escAttr(desc)}">
<meta property="og:url" content="${escAttr(enlace)}">
<meta property="og:image" content="${escAttr(imagen)}">
<meta property="og:image:secure_url" content="${escAttr(imagen)}">
<meta property="og:image:type" content="${v ? "image/jpeg" : "image/png"}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${escAttr(alt)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${escAttr(titulo)}">
<meta name="twitter:description" content="${escAttr(desc)}">
<meta name="twitter:image" content="${escAttr(imagen)}"><!--/og-->`;
      // Los lectores de vista previa (WhatsApp, Facebook, X, Telegram…) reciben una página mínima: la completa
      // pesa casi 400 KB (trae toda la app) y algunos la cortan o la abandonan antes de leer las etiquetas.
      if (LECTOR.test(request.headers.get("user-agent") || ""))
        return new Response(`<!doctype html><html lang="es"><head><meta charset="utf-8">${og}</head><body><a href="${escAttr(enlace)}">${escAttr(titulo)}</a></body></html>`, { headers: CABECERAS });
      html = html.replace(/<!--og-->[\s\S]*?<!--\/og-->/, og);
    }
  } catch (e) { console.error(e); /* sin base: se sirve la página igual, con la vista previa genérica */ }
  return new Response(html, { headers: CABECERAS });
}
