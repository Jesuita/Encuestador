// Servidor local que imita a Vercel: sirve prototipo/, aplica las mismas rutas y ejecuta las funciones de /api.
// Uso: node scripts/dev.mjs [puerto]. Sin Supabase, guarda los datos en .datos-local.json.
import http from "node:http";
import { readFile } from "node:fs/promises";
import { join, extname, resolve, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const PUERTO = +(process.argv[2] || process.env.PORT || 3000);
if (!process.env.SUPABASE_URL) process.env.PULSO_DB_ARCHIVO ||= join(RAIZ, ".datos-local.json");
process.env.ADMIN_PASSWORD ||= "local";
const TIPOS = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon", ".css": "text/css" };
const REESCRITAS = [/^\/admin\/?$/, /^\/encuestas(\/[^/]+)?\/?$/, /^\/app\/?$/, /^\/e\/[^/]+\/?$/, /^\/r\/[^/]+\/?$/];

http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PUERTO}`);
  try {
    const enc = /^\/e\/([^/]+)\/?$/.exec(url.pathname); // igual que en vercel.json: /e/CODIGO pasa por api/vista
    if (enc) url.searchParams.set("c", decodeURIComponent(enc[1]));
    const lis = /^\/encuestas(?:\/([^/]+))?\/?$/.exec(url.pathname); // /encuestas y /encuestas/ORG, también por api/vista
    if (lis) url.searchParams.set("o", lis[1] ? decodeURIComponent(lis[1]) : "");
    const api = enc || lis ? [, "vista"] : /^\/api\/([a-z-]+)$/.exec(url.pathname);
    if (api) {
      const mod = await import(pathToFileURL(join(RAIZ, "api", api[1] + ".js")).href);
      const fn = mod[req.method];
      if (!fn) { res.writeHead(405).end(); return; }
      const chunks = []; for await (const c of req) chunks.push(c);
      const request = new Request(url, { method: req.method, headers: req.headers, body: ["GET", "HEAD"].includes(req.method) ? undefined : Buffer.concat(chunks) });
      const r = await fn(request);
      const h = {}; r.headers.forEach((v, k) => { h[k] = v; });
      const sc = r.headers.getSetCookie ? r.headers.getSetCookie() : []; if (sc.length) h["set-cookie"] = sc;
      res.writeHead(r.status, h).end(Buffer.from(await r.arrayBuffer()));
      return;
    }
    let ruta = REESCRITAS.some(rx => rx.test(url.pathname)) ? "/app.html" : url.pathname === "/" ? "/index.html" : decodeURIComponent(url.pathname);
    const archivo = resolve(RAIZ, "prototipo", "." + ruta);
    if (!archivo.startsWith(resolve(RAIZ, "prototipo"))) { res.writeHead(403).end(); return; }
    const datos = await readFile(archivo).catch(() => null);
    if (!datos) { res.writeHead(404, { "content-type": "text/plain" }).end("No encontrado"); return; }
    res.writeHead(200, { "content-type": TIPOS[extname(archivo)] || "application/octet-stream", "cache-control": "no-store" }).end(datos);
  } catch (e) { console.error(e); res.writeHead(500).end("Error"); }
}).listen(PUERTO, () => console.log(`Pulso local en http://localhost:${PUERTO} (contraseña del admin: ${process.env.ADMIN_PASSWORD === "local" ? "local" : "la de ADMIN_PASSWORD"})`));
