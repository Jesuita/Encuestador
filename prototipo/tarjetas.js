// Tarjetas para compartir: un sistema generativo, no imágenes sueltas.
// Capas separadas: normalizar datos → política (qué se puede mostrar) → elegir plantilla → componer SVG.
// Corre en el navegador; el SVG es determinista (texto real, medidas exactas) para exportarlo después a PNG.
// Especificación de diseño: PULSO-design-system.md (v1.0). Las plantillas llevan su código (P01, P02…).

// ---------- Tokens ----------
export const T = {
  negro: "#101010", naranja: "#FF7918", papel: "#F1EFE7", blanco: "#F2F0E9",
  suaveOscuro: "#AAAAAA", suaveClaro: "#555555", pista: "#303030", divisor: "#444444",
  display: "Inter, 'Segoe UI', 'Helvetica Neue', Arial, sans-serif",
  pesada: "Inter, 'Segoe UI Black', 'Segoe UI', 'Arial Black', sans-serif",   // para peso 900: en Windows la variante negra es otra familia
  serif: "Georgia, 'Times New Roman', serif",
  mono: "Consolas, 'SF Mono', 'Roboto Mono', Menlo, monospace",
  dominio: "pulso.uno",
};

export const FORMATOS = {
  cuadrado: { w: 1080, h: 1080, nombre: "1:1 · WhatsApp" },
  vertical: { w: 1080, h: 1350, nombre: "4:5 · feed" },
  historia: { w: 1080, h: 1920, nombre: "9:16 · historias" },
  og: { w: 1200, h: 630, nombre: "OG · vista previa de link" },
};

export const PLANTILLAS = {
  P01: "Dato contundente", P02: "Ya opiné", P03: "Portada editorial", P04: "Radiografía",
  P07: "Meta colectiva", P12: "Versus", P13: "Invitación",
};

// Diferencia (en puntos) por debajo de la cual una binaria se considera pareja. Configurable.
export const PAREJA = 5;
// La meta colectiva se muestra recién desde esta fracción del mínimo: «faltan 198 de 200» desanima, «faltan 50» empuja.
export const META_DESDE = .3;
const metaVisible = d => d.abierta && d.faltan > 0 && d.respuestas >= d.minimo * META_DESDE;

// ---------- Datos: normalizar y decidir qué se puede publicar ----------
// entrada: { pregunta, lugar, estado: "abierta"|"cerrada", publicable, respuestas, minimo, modo: "unica"|"multiple"|"binaria",
//            opciones: [{ label, n }], denominador, respondio, corte (ISO), url }
export function normalizar(e) {
  const num = v => (Number.isFinite(+v) && +v >= 0 ? Math.floor(+v) : 0);
  const respuestas = num(e.respuestas), minimo = Math.max(1, num(e.minimo) || 20);
  const denominador = num(e.denominador) || respuestas;
  const opciones = (e.opciones || []).filter(o => o && String(o.label || "").trim())
    .map(o => ({ label: String(o.label).trim(), n: num(o.n) }))
    .map(o => ({ ...o, pct: denominador ? Math.min(100, (o.n / denominador) * 100) : 0 }))
    .sort((a, b) => b.n - a.n);
  const conDatos = denominador > 0 && opciones.length > 0;
  return {
    pregunta: String(e.pregunta || "").trim(), lugar: String(e.lugar || "").trim(),
    abierta: e.estado !== "cerrada", respuestas, minimo, faltan: Math.max(0, minimo - respuestas), denominador,
    modo: e.modo === "binaria" && opciones.length === 2 ? "binaria" : e.modo === "multiple" ? "multiple" : "unica",
    opciones, respondio: !!e.respondio, gancho: String(e.gancho || "").trim(), corte: e.corte || null, url: e.url || "https://" + T.dominio,
    urlCorta: e.url ? String(e.url).replace(/^https?:\/\/(www\.)?/, "") : "",
    // Política: hay resultados publicables solo si la encuesta los publica, hay denominador y se llegó al mínimo.
    resultados: !!e.publicable && conDatos && respuestas >= minimo,
  };
}

// Plantillas elegibles para estos datos (sección 6 de la especificación, acotada a las implementadas).
export function elegibles(d) {
  const p = [];
  if (d.respondio) p.push("P02");
  if (d.resultados) {
    if (d.modo === "binaria") p.push("P12");
    p.push("P01", "P03", "P04");
  } else {
    if (metaVisible(d)) p.push("P07");
    if (d.abierta) p.push("P13");
  }
  if (!p.length) p.push("P13");
  return [...new Set(p)];
}

// Plantilla por defecto según la intención de quien comparte.
export function elegir(d, intencion = "") {
  const ok = elegibles(d);
  const quiere = { participacion: "P02", progreso: "P07", editorial: "P03", distribucion: "P04", resultado: "P01", invitacion: "P13" }[intencion];
  if (quiere && ok.includes(quiere)) return quiere;
  if (d.respondio && !d.resultados) return metaVisible(d) ? "P07" : "P02";
  if (d.resultados) return d.modo === "binaria" ? "P12" : "P01";
  return ok[0];
}

// ---------- Texto: medir y partir en líneas ----------
let lienzo = null;
function ancho(texto, px, familia, peso = 400) {
  if (typeof document !== "undefined") {
    lienzo = lienzo || document.createElement("canvas").getContext("2d");
    lienzo.font = `${peso} ${px}px ${familia}`;
    return lienzo.measureText(texto).width;
  }
  return texto.length * px * (familia === T.mono ? .55 : peso >= 800 ? .6 : .52);   // estimación sin navegador
}
function partir(texto, px, max, familia, peso) {
  const palabras = texto.split(/\s+/).filter(Boolean), lineas = [];
  let l = "";
  for (const p of palabras) {
    const prueba = l ? l + " " + p : p;
    if (!l || ancho(prueba, px, familia, peso) <= max) l = prueba; else { lineas.push(l); l = p; }
  }
  if (l) lineas.push(l);
  return lineas;
}
// Achica hasta que entre en maxLineas y en el ancho; nunca por debajo de minPx (ahí corta con «…»).
function encajar(texto, { px, minPx, max, lineas: maxL, familia = T.display, peso = 400 }) {
  let t = px, ls;
  for (; t >= minPx; t -= 2) {
    ls = partir(texto, t, max, familia, peso);
    if (ls.length <= maxL && ls.every(x => ancho(x, t, familia, peso) <= max)) return { px: t, lineas: ls };
  }
  t = minPx; ls = partir(texto, t, max, familia, peso);
  if (ls.length > maxL) { ls = ls.slice(0, maxL); let u = ls[maxL - 1]; while (u && ancho(u + "…", t, familia, peso) > max) u = u.replace(/\s*\S+$/, ""); ls[maxL - 1] = u + "…"; }
  return { px: t, lineas: ls };
}

// Tamaño para que un texto de una línea no pase de max.
const tope = (t, px, max, familia = T.pesada, peso = 900) => Math.min(px, px * max / (ancho(t, px, familia, peso) || 1));
const esc = s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const pct = v => Math.round(v) + "%";
const miles = n => n.toLocaleString("es-AR");
const fecha = iso => { const f = iso ? new Date(iso) : null; return f && !isNaN(f) ? f.toLocaleDateString("es-AR", { day: "numeric", month: "short" }).replace(".", "") : ""; };

// ---------- Composición: bloques apilados ----------
// Cada bloque sabe su alto y se dibuja en (x, y, ancho). La plantilla arma arriba / centro / abajo.
const texto = (t, o) => {
  o = { ...o, familia: o.familia || (o.peso >= 900 ? T.pesada : T.display) };
  const f = encajar(t, o), lh = o.lh || 1.12, alto = f.lineas.length * f.px * lh;
  return {
    alto, px: f.px, lineas: f.lineas, lh,
    svg: (x, y, w) => f.lineas.map((l, i) => {
      const ax = o.alinea === "centro" ? x + w / 2 : o.alinea === "der" ? x + w : x;
      const anchor = o.alinea === "centro" ? ' text-anchor="middle"' : o.alinea === "der" ? ' text-anchor="end"' : "";
      const base = y + i * f.px * lh + (f.px * (lh - 1)) / 2 + f.px * .8;
      return `<text x="${ax.toFixed(1)}" y="${base.toFixed(1)}"${anchor} font-family="${o.familia || (o.peso >= 900 ? T.pesada : T.display)}" font-weight="${o.peso || 400}" font-size="${f.px.toFixed(1)}" fill="${o.color}"${o.track ? ` letter-spacing="${o.track.toFixed(1)}"` : ""}>${esc(l)}</text>`;
    }).join(""),
  };
};
const hueco = alto => ({ alto, svg: () => "" });
const marca = (px, color) => ({ alto: px * .8, svg: (x, y) => `<text x="${x}" y="${y + px * .74}" font-family="${T.pesada}" font-weight="900" font-size="${px}" letter-spacing="${-px * .04}" fill="${color}">PULSO</text>` });
function linea(ancho_, alto, color, avance = 1, latido = 0) {   // motivo de pulso de la marca: un latido y la punta
  return {
    alto, svg: (x, y, w) => {
      const L = Math.min(w, ancho_), m = y + alto * .62, a = alto;
      const pts = [[0, 0], [.52, 0], [.55, -.12], [.58, 0], [.63, 0], [.66, -.62], [.7, .38], [.73, -.24], [.76, 0], [.95, 0]];
      const d = pts.map(([px_, py], i) => `${i ? "L" : "M"}${(x + px_ * L).toFixed(1)} ${(m + py * a).toFixed(1)}`).join(" ");
      const sw = Math.max(4, alto / 9);
      // avance (0–1): la línea se dibuja de izquierda a derecha; la punta aparece al llegar y late.
      if (avance <= 0) return "";
      const trazo = avance < 1 ? ` pathLength="1" stroke-dasharray="1 1" stroke-dashoffset="${(1 - avance).toFixed(4)}"` : "";
      const cx = x + L * .97, punta = avance >= 1 ? `<circle cx="${cx}" cy="${m}" r="${sw * 1.5}" fill="${color}"/>` +
        (latido ? `<circle cx="${cx}" cy="${m}" r="${sw * 1.5 + sw * 5 * latido}" fill="none" stroke="${color}" stroke-width="${sw * .6}" opacity="${(1 - latido).toFixed(3)}"/>` : "") : "";
      return `<path d="${d}" fill="none" stroke="${color}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"${trazo}/>${punta}`;
    },
  };
}
function barra(frac, alto, color, fondo, latido = 0) {
  const f = Math.max(0, Math.min(1, frac));
  // latido (0–1): un anillo que sale de la punta y se desvanece (solo en las tarjetas animadas).
  const anillo = (x, y, w) => { if (!latido || f <= 0) return ""; const cx = x + Math.max(alto, w * f) - alto / 2, cy = y + alto / 2;
    return `<circle cx="${cx}" cy="${cy}" r="${alto / 2 + alto * 1.6 * latido}" fill="none" stroke="${color}" stroke-width="${alto * .22}" opacity="${(1 - latido).toFixed(3)}"/>`; };
  return { alto, svg: (x, y, w) => `<rect x="${x}" y="${y}" width="${w}" height="${alto}" rx="${alto / 2}" fill="${fondo}"/>${f > 0 ? `<rect x="${x}" y="${y}" width="${Math.max(alto, w * f)}" height="${alto}" rx="${alto / 2}" fill="${color}"/>` : ""}${anillo(x, y, w)}` };
}
// Pie: marca a la izquierda; CTA (o dominio) a la derecha.
function pie(k, { color, cta, ctaFondo, ctaTexto }) {
  const m = marca(44 * k, color), px = 30 * k, alto = Math.max(m.alto, px * 2.2);
  return {
    alto, svg: (x, y, w) => {
      let s = `<g transform="translate(0 ${(alto - m.alto) / 2})">${m.svg(x, y)}</g>`;
      if (cta) {
        const tw = ancho(cta, px, T.display, 800), bw = tw + px * 1.6, bh = px * 2.1, bx = x + w - bw, by = y + (alto - bh) / 2;
        s += `<rect x="${bx}" y="${by}" width="${bw}" height="${bh}" rx="${bh / 2}" fill="${ctaFondo}"/><text x="${bx + bw / 2}" y="${by + bh / 2 + px * .35}" text-anchor="middle" font-family="${T.display}" font-weight="800" font-size="${px}" fill="${ctaTexto}">${esc(cta)}</text>`;
      } else s += `<text x="${x + w}" y="${y + alto / 2 + px * .35}" text-anchor="end" font-family="${T.mono}" font-size="${px}" fill="${color}">${T.dominio}</text>`;
      return s;
    },
  };
}
function apilar(bloques, x, y, w) { let s = "", c = y; for (const b of bloques) { s += b.svg(x, c, w); c += b.alto; } return { svg: s, alto: c - y }; }
const altoDe = bs => bs.reduce((t, b) => t + b.alto, 0);

// Caja de contenido por formato. OG: todo dentro del cuadrado central (WhatsApp recorta ahí).
function caja(fmt) {
  const { w, h } = FORMATOS[fmt];
  if (fmt === "og") { const lado = h; return { x: (w - lado) / 2 + lado * .07, y: lado * .08, w: lado * .86, h: lado * .84, k: lado / 1080 }; }
  const mx = w * .075, top = fmt === "historia" ? 250 : h * .07, bot = fmt === "historia" ? 250 : h * .07;
  return { x: mx, y: top, w: w - mx * 2, h: h - top - bot, k: fmt === "historia" ? 1.3 : fmt === "vertical" ? 1.1 : 1 };
}
function contexto(d, extra) {
  return [d.lugar, extra].filter(Boolean).join(" · ").toUpperCase();
}
const nResp = d => `${miles(d.respuestas)} ${d.respuestas === 1 ? "respuesta" : "respuestas"}`;
const corteTxt = d => (d.corte ? `corte ${fecha(d.corte)}` : "");

// ---------- Animación ----------
// a = { t: avance 0–1, l: latido 0–1 }. FINAL es la tarjeta quieta, igual al PNG.
const FINAL = { t: 1, l: 0 };
const suave = t => 1 - (1 - t) ** 3;   // arranca rápido y frena al llegar
// Guion de cuadros: pausa con la barra vacía, llenado con freno, latido en la punta y una pausa larga con el dato final.
export function guion() {
  const c = [{ t: 0, l: 0, ms: 500 }];
  for (let i = 1; i <= 24; i++) c.push({ t: i / 24, l: 0, ms: 50 });
  for (let i = 1; i <= 10; i++) c.push({ t: 1, l: i / 10, ms: 50 });
  c.push({ t: 1, l: 0, ms: 2800 });
  return c;
}

// ---------- Plantillas ----------
// Cada una devuelve { fondo, arriba: [], centro: [], abajo: [] } en unidades de una composición de 1080 px × k.
const P = {
  // P01 — Dato contundente: naranja pleno, cifra enorme.
  // Animada: la cifra sube desde 0.
  P01(d, k, w, a = FINAL) {
    const o = d.opciones[0], e = suave(a.t);
    return {
      fondo: T.naranja,
      arriba: [texto(contexto(d, nResp(d)), { px: 30 * k, minPx: 22 * k, max: w, lineas: 2, familia: T.mono, peso: 700, color: T.negro })],
      centro: [
        texto(d.pregunta, { px: 44 * k, minPx: 30 * k, max: w, lineas: 3, peso: 700, color: T.negro, lh: 1.18 }), hueco(26 * k),
        texto(pct(o.pct * e), { px: 300 * k, minPx: 180 * k, max: w, lineas: 1, peso: 900, color: T.negro, lh: .95, track: -8 * k }), hueco(14 * k),
        texto(`de quienes respondieron eligió «${o.label}»`, { px: 52 * k, minPx: 36 * k, max: w, lineas: 3, peso: 800, color: T.negro, lh: 1.15 }),
      ],
      abajo: [pie(k, { color: T.negro, cta: d.abierta ? "¿Coincidís? Respondé" : null, ctaFondo: T.negro, ctaTexto: T.naranja })],
    };
  },
  // P02 — Ya opiné: participación sin revelar la respuesta.
  // Animada: la línea de pulso se dibuja y la punta late.
  P02(d, k, w, a = FINAL) {
    return {
      fondo: T.negro,
      arriba: [texto(contexto(d, "Consulta anónima"), { px: 30 * k, minPx: 22 * k, max: w, lineas: 2, familia: T.mono, color: T.suaveOscuro })],
      centro: [
        texto("Ya", { px: 230 * k, minPx: 150 * k, max: w, lineas: 1, peso: 900, color: T.blanco, lh: .92, track: -7 * k }),
        texto("opiné.", { px: 230 * k, minPx: 150 * k, max: w, lineas: 1, peso: 900, color: T.naranja, lh: .92, track: -7 * k }), hueco(30 * k),
        linea(w * .7, 70 * k, T.naranja, suave(a.t), a.l), hueco(30 * k),
        texto(d.pregunta, { px: 50 * k, minPx: 34 * k, max: w, lineas: d.gancho ? 3 : 4, peso: 700, color: T.blanco, lh: 1.18 }),
        ...(d.gancho ? [hueco(26 * k), texto(d.gancho, { px: 32 * k, minPx: 24 * k, max: w, lineas: 3, familia: T.mono, color: T.naranja, lh: 1.3 })] : []),
      ],
      abajo: [pie(k, { color: T.blanco, cta: d.abierta ? "¿Y vos? Respondé" : null, ctaFondo: T.naranja, ctaTexto: T.negro })],
    };
  },
  // P03 — Portada editorial: papel, titular serif, palabra clave resaltada.
  // Animada: el resaltado se pinta como un marcador.
  P03(d, k, w, a = FINAL) {
    const o = d.opciones[0], v = o.pct, e = suave(a.t);
    const frase = v >= 95 ? "Casi todos" : v >= 70 ? "Siete de cada diez" : v >= 62 ? "Dos de cada tres" : v >= 52 ? "Más de la mitad" : v >= 48 ? "La mitad" : v >= 40 ? "Casi la mitad" : v >= 30 ? "Uno de cada tres" : v >= 22 ? "Uno de cada cuatro" : `El ${pct(v)}`;
    const titular = `${frase} de quienes respondieron eligió ${o.label.toLowerCase()}.`;
    const tit = texto(titular, { px: 92 * k, minPx: 54 * k, max: w, lineas: 5, familia: T.serif, peso: 700, color: T.negro, lh: 1.08 });
    // Resaltado: el rótulo de la opción, aunque el titular lo haya partido en varias líneas.
    const clave = o.label.toLowerCase(), desde = titular.indexOf(clave), hasta = desde + clave.length;
    const resaltado = {
      alto: tit.alto, svg: (x, y, w2) => {
        let s = "", pos = 0;
        tit.lineas.forEach((l, i) => {
          const ini = Math.max(desde, pos), fin = Math.min(hasta, pos + l.length);
          if (desde >= 0 && ini < fin) {
            const x0 = x + ancho(l.slice(0, ini - pos), tit.px, T.serif, 700), x1 = x + ancho(l.slice(0, fin - pos), tit.px, T.serif, 700);
            const top = y + i * tit.px * tit.lh + (tit.px * (tit.lh - 1)) / 2 + tit.px * .02;
            s += `<rect x="${x0 - 6 * k}" y="${top}" width="${Math.max(0, (x1 - x0 + 12 * k) * e)}" height="${tit.px * .98}" fill="${T.naranja}"/>`;
          }
          pos += l.length + 1;
        });
        return s + tit.svg(x, y, w2);
      },
    };
    const cabecera = {
      alto: 70 * k, svg: (x, y, w2) => marca(44 * k, T.negro).svg(x, y) +
        `<text x="${x + w2}" y="${y + 34 * k}" text-anchor="end" font-family="${T.mono}" font-size="${26 * k}" fill="${T.suaveClaro}">${esc(contexto(d, fecha(d.corte)))}</text>` +
        `<rect x="${x}" y="${y + 58 * k}" width="${w2}" height="${4 * k}" fill="${T.negro}"/>`,
    };
    const fuente = texto(`${pct(v)} · ${nResp(d)} · consulta voluntaria, no representativa`, { px: 26 * k, minPx: 20 * k, max: w, lineas: 2, familia: T.mono, color: T.suaveClaro });
    return {
      fondo: T.papel,
      arriba: [cabecera],
      centro: [texto(d.pregunta, { px: 38 * k, minPx: 28 * k, max: w, lineas: 3, familia: T.serif, color: T.suaveClaro, lh: 1.2 }), hueco(24 * k), resaltado],
      abajo: [fuente, hueco(18 * k), d.abierta ? { alto: 46 * k, svg: (x, y, w2) => `<text x="${x + w2}" y="${y + 34 * k}" text-anchor="end" font-family="${T.display}" font-weight="800" font-size="${32 * k}" fill="${T.negro}">¿Y vos? ${T.dominio}</text><rect x="${x + w2 - ancho("¿Y vos? " + T.dominio, 32 * k, T.display, 800)}" y="${y + 42 * k}" width="${ancho("¿Y vos? " + T.dominio, 32 * k, T.display, 800)}" height="${4 * k}" fill="${T.naranja}"/>` } : hueco(0)],
    };
  },
  // P04 — Radiografía: anillo con la principal y barras con todas las opciones (hasta 4 + «Otras», agregado real).
  // Animada: el anillo y las barras crecen y la cifra sube.
  P04(d, k, w, a = FINAL) {
    const top = d.opciones[0], e = suave(a.t);
    let ops = d.opciones.slice(0, 4);
    const resto = d.opciones.slice(4);
    if (resto.length) ops = [...ops, { label: `Otras (${resto.length})`, n: resto.reduce((t, o) => t + o.n, 0), pct: resto.reduce((t, o) => t + o.pct, 0) }];
    const r = 120 * k, grosor = 34 * k;
    const anillo = {
      alto: r * 2 + grosor, svg: (x, y, w2) => {
        const cx = x + r + grosor / 2, cy = y + r + grosor / 2, C = 2 * Math.PI * r, f = Math.min(1, top.pct / 100) * e;
        return `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${T.pista}" stroke-width="${grosor}"/>` +
          (f > 0 ? `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${T.naranja}" stroke-width="${grosor}" stroke-dasharray="${(C * f).toFixed(1)} ${C.toFixed(1)}" transform="rotate(-90 ${cx} ${cy})"${f < 1 ? ' stroke-linecap="butt"' : ""}/>` : "") +
          `<text x="${cx}" y="${cy + 30 * k}" text-anchor="middle" font-family="${T.pesada}" font-weight="900" font-size="${tope(pct(top.pct), 86 * k, r * 1.55).toFixed(1)}" letter-spacing="${-3 * k}" fill="${T.blanco}">${pct(top.pct * e)}</text>` +
          texto(top.label, { px: 54 * k, minPx: 34 * k, max: w2 - r * 2 - grosor - 40 * k, lineas: 3, peso: 800, color: T.blanco, lh: 1.1 }).svg(x + r * 2 + grosor + 40 * k, cy - 60 * k, w2);
      },
    };
    const filas = ops.map((o, i) => {
      const px = 32 * k, h = 18 * k;
      return {
        alto: px * 1.3 + h + 22 * k, svg: (x, y, w2) =>
          `<text x="${x}" y="${y + px}" font-family="${T.display}" font-weight="${i ? 500 : 800}" font-size="${px}" fill="${T.blanco}">${esc(encajar(o.label, { px, minPx: px, max: w2 - 140 * k, lineas: 1 }).lineas[0])}</text>` +
          `<text x="${x + w2}" y="${y + px}" text-anchor="end" font-family="${T.display}" font-weight="800" font-size="${px}" fill="${T.blanco}">${pct(o.pct)}</text>` +
          barra(o.pct / 100 * e, h, i ? T.suaveOscuro : T.naranja, T.pista).svg(x, y + px * 1.3, w2),
      };
    });
    const nota = d.modo === "multiple" ? " · se podía elegir más de una" : "";
    return {
      fondo: T.negro,
      arriba: [texto(contexto(d, nResp(d)) + nota.toUpperCase(), { px: 28 * k, minPx: 22 * k, max: w, lineas: 2, familia: T.mono, color: T.suaveOscuro })],
      centro: [texto(d.pregunta, { px: 46 * k, minPx: 32 * k, max: w, lineas: 3, peso: 800, color: T.blanco, lh: 1.15 }), hueco(36 * k), anillo, hueco(36 * k), ...filas],
      abajo: [pie(k, { color: T.blanco, cta: d.abierta ? "Sumá tu opinión" : null, ctaFondo: T.naranja, ctaTexto: T.negro })],
    };
  },
  // P07 — Meta colectiva: el mínimo de respuestas como objetivo compartido.
  // Animada: la barra se llena hasta donde va, el contador sube y la punta late. «Faltan N» queda fijo (el dato real).
  P07(d, k, w, a = FINAL) {
    const faltan = d.faltan, e = suave(a.t), van = Math.round(d.respuestas * e);
    return {
      fondo: T.negro,
      arriba: [texto(contexto(d, "Consulta anónima"), { px: 30 * k, minPx: 22 * k, max: w, lineas: 2, familia: T.mono, color: T.suaveOscuro })],
      centro: [
        texto(`Faltan ${miles(faltan)} ${faltan === 1 ? "respuesta" : "respuestas"} para conocer el resultado.`, { px: 96 * k, minPx: 60 * k, max: w, lineas: 4, peso: 900, color: T.blanco, lh: 1.02, track: -2 * k }),
        hueco(44 * k), barra(d.respuestas / d.minimo * e, 28 * k, T.naranja, T.pista, a.l), hueco(16 * k),
        { alto: 40 * k, svg: (x, y, w2) => `<text x="${x}" y="${y + 30 * k}" font-family="${T.mono}" font-size="${28 * k}" fill="${T.suaveOscuro}">${miles(van)} de ${miles(d.minimo)}</text><text x="${x + w2}" y="${y + 30 * k}" text-anchor="end" font-family="${T.mono}" font-size="${28 * k}" fill="${T.suaveOscuro}">mínimo para publicar</text>` },
        hueco(44 * k), texto(d.pregunta, { px: 46 * k, minPx: 32 * k, max: w, lineas: 3, peso: 700, color: T.blanco, lh: 1.18 }),
      ],
      abajo: [pie(k, { color: T.blanco, cta: "Sumá tu respuesta", ctaFondo: T.naranja, ctaTexto: T.negro })],
    };
  },
  // P12 — Versus: binaria con dos cifras y una barra proporcional (las áreas no codifican nada: la barra sí).
  // Animada: las cifras suben y la barra se corre desde el medio hasta la proporción real.
  P12(d, k, w, an = FINAL) {
    const [a, b] = d.opciones, dif = Math.abs(a.pct - b.pct), e = suave(an.t);
    const lado = (o, color, x, y, ancho_, der) => {
      const tx = der ? x + ancho_ : x, anchor = der ? ' text-anchor="end"' : "";
      return `<text x="${tx}" y="${y + 190 * k}"${anchor} font-family="${T.pesada}" font-weight="900" font-size="${tope(pct(o.pct), 210 * k, ancho_).toFixed(1)}" letter-spacing="${-7 * k}" fill="${color}">${pct(o.pct * e)}</text>` +
        texto(o.label, { px: 52 * k, minPx: 34 * k, max: ancho_, lineas: 2, peso: 800, color, lh: 1.1, alinea: der ? "der" : null }).svg(x, y + 216 * k, ancho_);
    };
    const duelo = {
      alto: 360 * k, svg: (x, y, w2) => {
        const mitad = (w2 - 40 * k) / 2;
        return lado(a, T.naranja, x, y, mitad, false) + lado(b, T.blanco, x + mitad + 40 * k, y, mitad, true);
      },
    };
    const partida = {
      alto: 34 * k, svg: (x, y, w2) => {
        const fa = .5 + (a.pct / (a.pct + b.pct || 1) - .5) * e, g = 8 * k;
        return `<rect x="${x}" y="${y}" width="${Math.max(0, w2 * fa - g / 2)}" height="${34 * k}" fill="${T.naranja}"/><rect x="${x + w2 * fa + g / 2}" y="${y}" width="${Math.max(0, w2 * (1 - fa) - g / 2)}" height="${34 * k}" fill="${T.blanco}"/>`;
      },
    };
    const lectura = dif < PAREJA ? "Una consulta muy pareja." : null;
    return {
      fondo: T.negro,
      arriba: [texto(contexto(d, nResp(d)), { px: 28 * k, minPx: 22 * k, max: w, lineas: 2, familia: T.mono, color: T.suaveOscuro })],
      centro: [texto(d.pregunta, { px: 58 * k, minPx: 36 * k, max: w, lineas: 3, peso: 800, color: T.blanco, lh: 1.14 }), hueco(50 * k), duelo, hueco(10 * k), partida,
        ...(lectura ? [hueco(34 * k), texto(lectura, { px: 40 * k, minPx: 30 * k, max: w, lineas: 1, peso: 700, color: T.naranja })] : [])],
      abajo: [pie(k, { color: T.blanco, cta: d.abierta ? "¿Qué opinás?" : null, ctaFondo: T.naranja, ctaTexto: T.negro })],
    };
  },
  // P13 — Invitación: la pregunta es la protagonista; sin cifras.
  // Animada: la línea de pulso se dibuja y la punta late.
  P13(d, k, w, a = FINAL) {
    return {
      fondo: T.negro,
      arriba: [texto(contexto(d, d.abierta ? "Consulta abierta" : "Consulta cerrada"), { px: 30 * k, minPx: 22 * k, max: w, lineas: 2, familia: T.mono, color: T.suaveOscuro })],
      centro: [linea(w * .55, 70 * k, T.naranja, suave(a.t), a.l), hueco(36 * k), texto(d.pregunta, { px: 96 * k, minPx: 54 * k, max: w, lineas: 6, peso: 900, color: T.blanco, lh: 1.04, track: -2 * k })],
      abajo: [pie(k, { color: T.blanco, cta: d.abierta ? "Sumá tu opinión" : null, ctaFondo: T.naranja, ctaTexto: T.negro })],
    };
  },
};

// ---------- Render ----------
export function tarjetaSVG(d, plantilla, fmt = "cuadrado", a = FINAL) {
  const F = FORMATOS[fmt], c = caja(fmt);
  // Si la plantilla pide datos que no hay, se cae a la invitación en lugar de inventar.
  if (!elegibles(d).includes(plantilla)) plantilla = elegibles(d)[0];
  const p = P[plantilla](d, c.k, c.w, a);
  // En historias no viaja el texto con el link: la dirección de la encuesta va escrita en la tarjeta.
  if (fmt === "historia" && d.urlCorta) p.abajo = [...p.abajo, hueco(30 * c.k), texto(d.urlCorta, { px: 34 * c.k, minPx: 22 * c.k, max: c.w, lineas: 1, familia: T.mono, peso: 700, color: p.fondo === T.negro ? T.blanco : T.negro, alinea: "centro" })];
  const arriba = apilar(p.arriba, c.x, c.y, c.w);
  const altoAbajo = altoDe(p.abajo), yAbajo = c.y + c.h - altoAbajo;
  // El centro se ubica en el espacio libre; si no entra, se achica todo el bloque (nunca se pierde el pie).
  const libreIni = c.y + arriba.alto + 30 * c.k, libre = yAbajo - 30 * c.k - libreIni, altoC = altoDe(p.centro);
  const esc_ = altoC > libre ? libre / altoC : 1;
  const yC = libreIni + (libre - altoC * esc_) / (fmt === "historia" ? 2.4 : 2);
  const centro = apilar(p.centro, 0, 0, c.w / esc_);
  let fondo = `<rect width="${F.w}" height="${F.h}" fill="${p.fondo}"/>`;
  if (fmt === "og") fondo += `<text x="${F.w - 40}" y="${F.h - 36}" text-anchor="end" font-family="${T.mono}" font-size="20" fill="${p.fondo === T.negro ? T.suaveOscuro : T.suaveClaro}">${T.dominio}</text>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${F.w}" height="${F.h}" viewBox="0 0 ${F.w} ${F.h}" data-plantilla="${plantilla}">${fondo}${arriba.svg}` +
    `<g transform="translate(${c.x} ${yC}) scale(${esc_})">${centro.svg}</g>${apilar(p.abajo, c.x, yAbajo, c.w).svg}</svg>`;
}

// ---------- Movimiento: cuadros, reproducción y video ----------
// Cuadros de la animación ya cargados como imágenes (vectoriales: se dibujan nítidos a cualquier tamaño).
export function cuadros(d, plantilla, fmt = "cuadrado") {
  return Promise.all(guion().map(async q => ({ img: await cargar(tarjetaSVG(d, plantilla, fmt, q)), ms: q.ms })));
}
// Reproduce los cuadros en un canvas. loop: repite; si no, se queda en el último y avisa. Devuelve una función para frenar.
export function reproducir(canvas, cs, { loop = true, alTerminar, seguir } = {}) {
  const cx = canvas.getContext("2d"), pintar = img => { cx.clearRect(0, 0, canvas.width, canvas.height); cx.drawImage(img, 0, 0, canvas.width, canvas.height); };
  let i = 0, desde = null, vivo = true;
  // Reloj con temporizador y no con requestAnimationFrame: si la pestaña pasa a segundo plano, la grabación igual termina.
  const tic = () => {
    if (!vivo || (seguir && !seguir())) return;   // seguir: p. ej., que el canvas siga en la página
    const ahora = performance.now();
    if (desde === null) desde = ahora;
    while (ahora - desde >= cs[i].ms) {
      desde += cs[i].ms; i++;
      if (i >= cs.length) { if (!loop) { pintar(cs[cs.length - 1].img); vivo = false; if (alTerminar) alTerminar(); return; } i = 0; }
    }
    pintar(cs[i].img); setTimeout(tic, 1000 / 30);   // se pinta en cada vuelta: el video necesita cuadros aunque la imagen no cambie
  };
  tic();
  return () => { vivo = false; };
}
// Video para historias: se graba la animación del canvas una vez (dura lo que el guion, unos 4,6 s).
const TIPOS_VIDEO = ["video/mp4;codecs=avc1.42E028", "video/mp4;codecs=avc1", "video/mp4", "video/webm;codecs=vp9", "video/webm"];
export const tipoVideo = () => (typeof MediaRecorder === "undefined" || !HTMLCanvasElement.prototype.captureStream ? null : TIPOS_VIDEO.find(t => MediaRecorder.isTypeSupported(t)) || null);
export async function tarjetaVideo(d, plantilla, fmt = "historia", lado = 1080) {
  const tipo = tipoVideo(); if (!tipo) return null;
  const F = FORMATOS[fmt], cv = document.createElement("canvas"); cv.width = lado; cv.height = Math.round(lado * F.h / F.w);
  const cs = await cuadros(d, plantilla, fmt);
  cv.getContext("2d").drawImage(cs[0].img, 0, 0, cv.width, cv.height);
  const stream = cv.captureStream(30), rec = new MediaRecorder(stream, { mimeType: tipo, videoBitsPerSecond: 5e6 }), partes = [];
  rec.ondataavailable = e => { if (e.data && e.data.size) partes.push(e.data); };
  const parado = new Promise(ok => { rec.onstop = ok; });
  rec.start();
  await new Promise(ok => reproducir(cv, cs, { loop: false, alTerminar: ok }));
  await new Promise(ok => setTimeout(ok, 120));   // un respiro para que entre el último cuadro
  rec.stop(); await parado; stream.getTracks().forEach(t => t.stop());
  const mime = tipo.split(";")[0], ext = mime === "video/mp4" ? "mp4" : "webm";
  return new File([new Blob(partes, { type: mime })], `pulso-${plantilla.toLowerCase()}-${fmt}.${ext}`, { type: mime });
}
function cargar(svg) {
  return new Promise((ok, mal) => { const img = new Image(); img.onload = () => ok(img); img.onerror = mal; img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg); });
}

// PNG desde el SVG (para descargar o compartir como archivo). Solo en el navegador.
export function svgAPNG(svg) {
  const m = svg.match(/width="(\d+)" height="(\d+)"/), w = +m[1], h = +m[2];
  return new Promise((ok, mal) => {
    const img = new Image();
    img.onload = () => { const cv = document.createElement("canvas"); cv.width = w; cv.height = h; cv.getContext("2d").drawImage(img, 0, 0); cv.toBlob(b => (b ? ok(b) : mal(new Error("png"))), "image/png"); };
    img.onerror = mal;
    img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  });
}
