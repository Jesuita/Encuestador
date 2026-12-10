// Imagen para compartir el link de una encuesta (/api/og?c=CODIGO&v=versión): la dibuja el panel al publicarla
// y se guarda en «ajustes». Si todavía no hay, se usa la imagen general del sitio.
import * as db from "../lib/db.js";

const CODIGO = /^[A-Z0-9]{4,12}$/;

export async function GET(request) {
  const p = new URL(request.url).searchParams, codigo = (p.get("c") || "").toUpperCase();
  try {
    const fila = CODIGO.test(codigo) && db.baseConfigurada() ? await db.encuestaPorCodigo(codigo) : null;
    const og = fila && fila.estado !== "borrador" ? await db.leerAjuste("og:" + fila.id) : null;
    if (og && typeof og.img === "string") {
      const datos = Buffer.from(og.img.slice(og.img.indexOf(",") + 1), "base64");
      // Con versión en la dirección, la imagen no cambia nunca: se puede guardar mucho tiempo.
      const cache = p.get("v") ? "public, max-age=86400, s-maxage=31536000, immutable" : "public, max-age=300, s-maxage=3600";
      return new Response(datos, { headers: { "content-type": "image/jpeg", "content-length": String(datos.length), "cache-control": cache } });
    }
  } catch (e) { console.error(e); }
  return new Response(null, { status: 302, headers: { location: "/og.png?v=2", "cache-control": "public, max-age=300" } });
}
