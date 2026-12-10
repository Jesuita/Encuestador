// Codificador de GIF animado, sin dependencias. Pensado para las tarjetas de Pulso: pocos colores planos,
// así que una paleta global de 256 colores alcanza, y cada cuadro guarda solo el rectángulo que cambió.
// cuadros: [{ data: Uint8ClampedArray RGBA (w*h*4), ms }]. Devuelve un Uint8Array con el archivo .gif.

export function codificarGIF(cuadros, w, h) {
  const { paleta, indice } = armarPaleta(cuadros);
  const b = new Bytes();
  b.str("GIF89a"); b.u16(w); b.u16(h); b.u8(0xF7); b.u8(0); b.u8(0);   // tabla global de 256 colores
  b.add(paleta);
  b.u8(0x21); b.u8(0xFF); b.u8(11); b.str("NETSCAPE2.0"); b.u8(3); b.u8(1); b.u16(0); b.u8(0);   // loop infinito
  let previo = null;
  for (const c of cuadros) {
    const px = indexar(c.data, indice);
    // Rectángulo que cambió respecto del cuadro anterior (el primero va entero).
    let x0 = 0, y0 = 0, x1 = w - 1, y1 = h - 1;
    if (previo) {
      x0 = w; y0 = h; x1 = -1; y1 = -1;
      for (let y = 0; y < h; y++) for (let x = 0, i = y * w; x < w; x++, i++) if (px[i] !== previo[i]) {
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
      if (x1 < 0) { x0 = y0 = 0; x1 = y1 = 0; }   // idéntico: un píxel, solo para sostener el tiempo
    }
    const cw = x1 - x0 + 1, ch = y1 - y0 + 1, sub = new Uint8Array(cw * ch);
    for (let y = 0; y < ch; y++) sub.set(px.subarray((y0 + y) * w + x0, (y0 + y) * w + x0 + cw), y * cw);
    const demora = Math.max(2, Math.round((c.ms || 50) / 10));
    b.u8(0x21); b.u8(0xF9); b.u8(4); b.u8(0x04); b.u16(demora); b.u8(0); b.u8(0);   // no se borra: el siguiente pinta encima
    b.u8(0x2C); b.u16(x0); b.u16(y0); b.u16(cw); b.u16(ch); b.u8(0);
    b.u8(8); bloques(b, lzw(sub, 8));
    previo = px;
  }
  b.u8(0x3B);
  return b.listo();
}

// Paleta por popularidad (colores agrupados a 5 bits por canal) y tabla para mapear cada color al más cercano.
function armarPaleta(cuadros) {
  const cuenta = new Uint32Array(32768), muestras = [cuadros[0], cuadros[cuadros.length - 1], cuadros[cuadros.length >> 1]];
  for (const c of muestras) { const d = c.data; for (let i = 0; i < d.length; i += 4) cuenta[((d[i] >> 3) << 10) | ((d[i + 1] >> 3) << 5) | (d[i + 2] >> 3)]++; }
  const usados = [];
  for (let i = 0; i < 32768; i++) if (cuenta[i]) usados.push(i);
  usados.sort((a, b) => cuenta[b] - cuenta[a]);
  const elegidos = usados.slice(0, 256);
  const paleta = new Uint8Array(768), rgb = elegidos.map(k => [((k >> 10) & 31) * 8 + 4, ((k >> 5) & 31) * 8 + 4, (k & 31) * 8 + 4]);
  rgb.forEach((c, i) => paleta.set(c, i * 3));
  const indice = new Int16Array(32768).fill(-1);
  return { paleta, indice: { tabla: indice, rgb } };
}
function indexar(d, { tabla, rgb }) {
  const px = new Uint8Array(d.length / 4);
  for (let i = 0, j = 0; i < d.length; i += 4, j++) {
    const k = ((d[i] >> 3) << 10) | ((d[i + 1] >> 3) << 5) | (d[i + 2] >> 3);
    let v = tabla[k];
    if (v < 0) {
      const r = ((k >> 10) & 31) * 8 + 4, g = ((k >> 5) & 31) * 8 + 4, b = (k & 31) * 8 + 4;
      let mejor = 1e9;
      for (let p = 0; p < rgb.length; p++) { const c = rgb[p], e = (c[0] - r) ** 2 + (c[1] - g) ** 2 + (c[2] - b) ** 2; if (e < mejor) { mejor = e; v = p; } }
      tabla[k] = v;
    }
    px[j] = v;
  }
  return px;
}

// LZW de GIF con códigos de largo variable (hasta 12 bits).
function lzw(px, minimo) {
  const out = new Bytes(), clear = 1 << minimo, fin = clear + 1;
  const codigos = new Int32Array(1 << 20), marca = new Int32Array(1 << 20);
  let gen = 1, tam = minimo + 1, sig = fin + 1, acum = 0, nbits = 0;
  const emitir = c => { acum |= c << nbits; nbits += tam; while (nbits >= 8) { out.u8(acum & 255); acum >>>= 8; nbits -= 8; } };
  emitir(clear);
  let pre = px[0];
  for (let i = 1; i < px.length; i++) {
    const k = px[i], clave = (pre << 8) | k;
    if (marca[clave] === gen) { pre = codigos[clave]; continue; }
    emitir(pre);
    if (sig === 4096) { emitir(clear); gen++; sig = fin + 1; tam = minimo + 1; }
    else { if (sig >= (1 << tam)) tam++; codigos[clave] = sig++; marca[clave] = gen; }
    pre = k;
  }
  emitir(pre); emitir(fin);
  if (nbits > 0) out.u8(acum & 255);
  return out.listo();
}
function bloques(b, datos) {
  for (let i = 0; i < datos.length; i += 255) { const n = Math.min(255, datos.length - i); b.u8(n); b.add(datos.subarray(i, i + n)); }
  b.u8(0);
}

class Bytes {
  constructor() { this.buf = new Uint8Array(1 << 16); this.n = 0; }
  lugar(m) { if (this.n + m <= this.buf.length) return; let t = this.buf.length * 2; while (t < this.n + m) t *= 2; const nb = new Uint8Array(t); nb.set(this.buf.subarray(0, this.n)); this.buf = nb; }
  u8(v) { this.lugar(1); this.buf[this.n++] = v; }
  u16(v) { this.u8(v & 255); this.u8((v >> 8) & 255); }
  str(s) { for (let i = 0; i < s.length; i++) this.u8(s.charCodeAt(i)); }
  add(a) { this.lugar(a.length); this.buf.set(a, this.n); this.n += a.length; }
  listo() { return this.buf.slice(0, this.n); }
}
