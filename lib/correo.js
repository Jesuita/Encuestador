// Envío de correos con Resend (https://resend.com), por su API, sin dependencias.
// Variables en Vercel: RESEND_API_KEY y, opcional, CORREO_REMITENTE (por defecto «Pulso <no-responder@pulso.uno>»).
// En la computadora, sin clave, los correos no salen: quedan en .datos-local.json para poder abrir los links.
import * as db from "./db.js";

export const correoConfigurado = () => !!process.env.RESEND_API_KEY;

export class ErrorCorreo extends Error {}

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// Plantilla con la marca de Pulso: un título, uno o dos párrafos y un botón.
export function plantilla({ titulo, parrafos, boton, link, pie }) {
  const html = `<!doctype html><html lang="es"><body style="margin:0;background:#f4f3ef;font-family:Arial,Helvetica,sans-serif;color:#1c1c1a">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:12px;border:1px solid #e3e1da">
<tr><td style="padding:28px 32px 8px"><span style="display:inline-block;background:#0f5c56;color:#fff;font-weight:bold;border-radius:6px;padding:4px 9px;font-size:14px">Pulso</span></td></tr>
<tr><td style="padding:8px 32px 0"><h1 style="font-size:22px;line-height:1.25;margin:12px 0 8px">${esc(titulo)}</h1>
${parrafos.map(p => `<p style="font-size:15px;line-height:1.55;margin:0 0 14px">${esc(p)}</p>`).join("")}</td></tr>
<tr><td style="padding:6px 32px 8px"><a href="${esc(link)}" style="display:inline-block;background:#0f5c56;color:#ffffff;text-decoration:none;font-weight:bold;border-radius:8px;padding:12px 20px;font-size:15px">${esc(boton)}</a></td></tr>
<tr><td style="padding:10px 32px 28px"><p style="font-size:12.5px;line-height:1.5;color:#6b6a64;margin:0">Si el botón no funciona, copiá este link en el navegador:<br><span style="word-break:break-all">${esc(link)}</span></p>
${pie ? `<p style="font-size:12.5px;line-height:1.5;color:#6b6a64;margin:12px 0 0">${esc(pie)}</p>` : ""}</td></tr>
</table><p style="font-size:12px;color:#8a8982;margin:16px 0 0">Pulso · encuestas de opinión · pulso.uno</p></td></tr></table></body></html>`;
  const texto = `${titulo}\n\n${parrafos.join("\n\n")}\n\n${boton}: ${link}\n${pie ? `\n${pie}\n` : ""}\nPulso · pulso.uno`;
  return { html, texto };
}

// Devuelve "enviado" o "local" (guardado en el archivo de desarrollo). Sin configuración en producción, lanza ErrorCorreo.
export async function enviar({ para, asunto, html, texto }) {
  if (!correoConfigurado()) {
    if (await db.guardarCorreoLocal({ para, asunto, texto })) { console.log(`\n[correo local] Para: ${para}\nAsunto: ${asunto}\n${texto}\n`); return "local"; }
    throw new ErrorCorreo("Falta configurar el envío de correos (RESEND_API_KEY en el servidor).");
  }
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { authorization: `Bearer ${process.env.RESEND_API_KEY}`, "content-type": "application/json" },
    body: JSON.stringify({ from: process.env.CORREO_REMITENTE || "Pulso <no-responder@pulso.uno>", to: [para], subject: asunto, html, text: texto }),
  });
  if (!r.ok) { const t = await r.text().catch(() => ""); console.error("Resend", r.status, t.slice(0, 300)); throw new ErrorCorreo("No se pudo mandar el correo. Probá de nuevo en unos minutos."); }
  return "enviado";
}

// Varios correos de una vez (hasta 100 por pedido a Resend). correos: [{ para, asunto, html, texto }].
// Devuelve "enviado" o "local"; sin configuración en producción, o si Resend rechaza la tanda, lanza ErrorCorreo.
export async function enviarVarios(correos) {
  if (!correos.length) return "enviado";
  if (!correoConfigurado()) {
    let local = false;
    for (const c of correos) local = (await db.guardarCorreoLocal({ para: c.para, asunto: c.asunto, texto: c.texto })) || local;
    if (local) { console.log(`\n[correo local] ${correos.length} correos guardados en .datos-local.json\n`); return "local"; }
    throw new ErrorCorreo("Falta configurar el envío de correos (RESEND_API_KEY en el servidor).");
  }
  const de = process.env.CORREO_REMITENTE || "Pulso <no-responder@pulso.uno>";
  for (let i = 0; i < correos.length; i += 100) {
    const r = await fetch("https://api.resend.com/emails/batch", {
      method: "POST",
      headers: { authorization: `Bearer ${process.env.RESEND_API_KEY}`, "content-type": "application/json" },
      body: JSON.stringify(correos.slice(i, i + 100).map(c => ({ from: de, to: [c.para], subject: c.asunto, html: c.html, text: c.texto }))),
    });
    if (!r.ok) {
      const t = await r.text().catch(() => ""); console.error("Resend batch", r.status, t.slice(0, 300));
      throw new ErrorCorreo(r.status === 429 ? "Resend frenó el envío por cantidad (límite de tu plan). Probá más tarde." : "No se pudieron mandar los correos. Probá de nuevo en unos minutos.");
    }
  }
  return "enviado";
}
