// Generador de códigos QR sin dependencias: modo byte (UTF-8), corrección de errores M (~15 %), versiones 1 a 10
// (hasta 213 bytes, de sobra para un link). Expone pulsoQR.matriz(texto), pulsoQR.svg(texto) y pulsoQR.png(texto, px).
(function (g) {
  // ---------- Reed-Solomon en GF(256) ----------
  const EXP = new Array(512), LOG = new Array(256);
  for (let i = 0, x = 1; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 256) x ^= 0x11d; }
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
  const mul = (a, b) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);
  function generador(n) {
    let p = [1];
    for (let i = 0; i < n; i++) {
      const q = new Array(p.length + 1).fill(0);
      for (let j = 0; j < p.length; j++) { q[j] ^= p[j]; q[j + 1] ^= mul(p[j], EXP[i]); }
      p = q;
    }
    return p;
  }
  function correccion(datos, n) {
    const gen = generador(n), res = new Array(n).fill(0);
    for (const d of datos) {
      const f = d ^ res.shift(); res.push(0);
      if (f) for (let j = 0; j < n; j++) res[j] ^= mul(gen[j + 1], f);
    }
    return res;
  }

  // Nivel M: [corrección por bloque, bloques grupo 1, datos por bloque grupo 1, bloques grupo 2, datos por bloque grupo 2]
  const BLOQUES = [null, [10, 1, 16, 0, 0], [16, 1, 28, 0, 0], [26, 1, 44, 0, 0], [18, 2, 32, 0, 0], [24, 2, 43, 0, 0],
    [16, 4, 27, 0, 0], [18, 4, 31, 0, 0], [22, 2, 38, 2, 39], [22, 3, 36, 2, 37], [26, 4, 43, 1, 44]];
  const ALINEACION = [null, [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];
  const MASCARAS = [
    (r, c) => (r + c) % 2 === 0, (r) => r % 2 === 0, (r, c) => c % 3 === 0, (r, c) => (r + c) % 3 === 0,
    (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0, (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
    (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0, (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0,
  ];

  function codewords(bytes, v) {
    const [ec, b1, d1, b2, d2] = BLOQUES[v], cap = b1 * d1 + b2 * d2, bits = [];
    const poner = (val, n) => { for (let i = n - 1; i >= 0; i--) bits.push((val >>> i) & 1); };
    poner(4, 4); poner(bytes.length, v < 10 ? 8 : 16); bytes.forEach(b => poner(b, 8));
    poner(0, Math.min(4, cap * 8 - bits.length));
    while (bits.length % 8) bits.push(0);
    const datos = [];
    for (let i = 0; i < bits.length; i += 8) datos.push(bits.slice(i, i + 8).reduce((a, b) => (a << 1) | b, 0));
    for (let p = 0; datos.length < cap; p ^= 1) datos.push(p ? 0x11 : 0xec);
    const bloques = [];
    for (let i = 0, k = 0; i < b1 + b2; i++) { const n = i < b1 ? d1 : d2; bloques.push(datos.slice(k, k + n)); k += n; }
    const ecs = bloques.map(b => correccion(b, ec)), out = [];
    for (let i = 0; i < Math.max(d1, d2); i++) bloques.forEach(b => { if (i < b.length) out.push(b[i]); });
    for (let i = 0; i < ec; i++) ecs.forEach(e => out.push(e[i]));
    return out;
  }

  function penalidad(m) {
    const n = m.length; let p = 0, oscuros = 0;
    const linea = get => {
      let s = "";
      for (let i = 0; i < n; i++) s += get(i) ? "1" : "0";
      (s.match(/0{5,}|1{5,}/g) || []).forEach(x => { p += x.length - 2; });
      p += 40 * (s.match(/(?=10111010000|00001011101)/g) || []).length;
    };
    for (let i = 0; i < n; i++) { linea(j => m[i][j]); linea(j => m[j][i]); }
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
      if (m[r][c]) oscuros++;
      if (r < n - 1 && c < n - 1 && m[r][c] === m[r][c + 1] && m[r][c] === m[r + 1][c] && m[r][c] === m[r + 1][c + 1]) p += 3;
    }
    return p + 10 * Math.floor(Math.abs(oscuros * 100 / (n * n) - 50) / 5);
  }

  function matriz(texto, soloMascara) { // soloMascara: para pruebas
    const bytes = Array.from(new TextEncoder().encode(texto));
    let v = 1;
    while (v <= 10) { const [, b1, d1, b2, d2] = BLOQUES[v]; if (4 + (v < 10 ? 8 : 16) + bytes.length * 8 <= (b1 * d1 + b2 * d2) * 8) break; v++; }
    if (v > 10) throw new Error("El texto es demasiado largo para el código QR.");
    const n = 17 + 4 * v, m = Array.from({ length: n }, () => new Array(n).fill(false)), fn = Array.from({ length: n }, () => new Array(n).fill(false));
    const fijo = (r, c, val) => { m[r][c] = val; fn[r][c] = true; };
    // Buscadores, separadores, sincronización, alineación y módulo oscuro
    [[0, 0], [0, n - 7], [n - 7, 0]].forEach(([r0, c0]) => {
      for (let dr = -1; dr <= 7; dr++) for (let dc = -1; dc <= 7; dc++) {
        const r = r0 + dr, c = c0 + dc; if (r < 0 || c < 0 || r >= n || c >= n) continue;
        const dentro = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
        fijo(r, c, dentro && (dr === 0 || dr === 6 || dc === 0 || dc === 6 || (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4)));
      }
    });
    for (let i = 8; i < n - 8; i++) { fijo(6, i, i % 2 === 0); fijo(i, 6, i % 2 === 0); }
    const al = ALINEACION[v], ult = al.length - 1;
    al.forEach((r, i) => al.forEach((c, j) => {
      if ((i === 0 && j === 0) || (i === 0 && j === ult) || (i === ult && j === 0)) return;
      for (let dr = -2; dr <= 2; dr++) for (let dc = -2; dc <= 2; dc++) fijo(r + dr, c + dc, Math.max(Math.abs(dr), Math.abs(dc)) !== 1);
    }));
    const formato = mask => {
      const d = mask; let rem = d; // nivel M = 00
      for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
      const b = ((d << 10) | rem) ^ 0x5412, bit = i => ((b >>> i) & 1) === 1;
      for (let i = 0; i <= 5; i++) fijo(i, 8, bit(i));
      fijo(7, 8, bit(6)); fijo(8, 8, bit(7)); fijo(8, 7, bit(8));
      for (let i = 9; i < 15; i++) fijo(8, 14 - i, bit(i));
      for (let i = 0; i < 8; i++) fijo(8, n - 1 - i, bit(i));
      for (let i = 8; i < 15; i++) fijo(n - 15 + i, 8, bit(i));
      fijo(n - 8, 8, true);
    };
    formato(0); // reserva las zonas de formato
    if (v >= 7) {
      let rem = v;
      for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
      const b = (v << 12) | rem;
      for (let i = 0; i < 18; i++) { const val = ((b >>> i) & 1) === 1, a = n - 11 + (i % 3), c = Math.floor(i / 3); fijo(c, a, val); fijo(a, c, val); }
    }
    // Datos en zigzag desde la esquina inferior derecha
    const bits = []; codewords(bytes, v).forEach(cw => { for (let i = 7; i >= 0; i--) bits.push(((cw >>> i) & 1) === 1); });
    let k = 0, arriba = true;
    for (let c = n - 1; c > 0; c -= 2) {
      if (c === 6) c--;
      for (let t = 0; t < n; t++) {
        const r = arriba ? n - 1 - t : t;
        for (let d = 0; d < 2; d++) { const cc = c - d; if (fn[r][cc]) continue; m[r][cc] = k < bits.length ? bits[k] : false; k++; }
      }
      arriba = !arriba;
    }
    // Elige la máscara con menor penalidad
    let mejor = null, pMejor = Infinity;
    MASCARAS.forEach((f, mask) => {
      if (soloMascara !== undefined && mask !== soloMascara) return;
      const base = m.map(fila => fila.slice());
      for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (!fn[r][c] && f(r, c)) m[r][c] = !m[r][c];
      formato(mask);
      const p = penalidad(m);
      if (p < pMejor) { pMejor = p; mejor = m.map(fila => fila.slice()); }
      for (let r = 0; r < n; r++) m[r] = base[r];
    });
    return mejor;
  }

  function svg(texto, margen = 4) {
    const m = matriz(texto), n = m.length + margen * 2; let d = "";
    m.forEach((fila, r) => fila.forEach((on, c) => { if (on) d += `M${c + margen} ${r + margen}h1v1h-1z`; }));
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n} ${n}" shape-rendering="crispEdges"><rect width="${n}" height="${n}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
  }

  // PNG para descargar (necesita el navegador). px = ancho aproximado de la imagen.
  function png(texto, px = 1200, margen = 4) {
    const m = matriz(texto), n = m.length + margen * 2, esc = Math.max(1, Math.floor(px / n));
    const cv = document.createElement("canvas"); cv.width = cv.height = n * esc;
    const ctx = cv.getContext("2d"); ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, cv.width, cv.height); ctx.fillStyle = "#000";
    m.forEach((fila, r) => fila.forEach((on, c) => { if (on) ctx.fillRect((c + margen) * esc, (r + margen) * esc, esc, esc); }));
    return cv.toDataURL("image/png");
  }

  g.pulsoQR = { matriz, svg, png };
})(typeof window !== "undefined" ? window : globalThis);
