"""Foto satelital de fondo para la portada «Satélite», alineada con el mapa de barrios precargado.

Vuelve a bajar los barrios de OpenStreetMap (como generar_datos.py) para saber las coordenadas exactas que
usó el mapa, y arma una imagen que cubre el mapa y un margen alrededor, en las mismas coordenadas del SVG:
va de (-M·w, -M·h) a (w + M·w, h + M·h), con M = MARGEN. La portada la pone debajo de los barrios.

Imagen: Sentinel-2 cloudless 2016 de EOX (https://s2maps.eu), licencia CC BY 4.0.
Atribución: «Sentinel-2 cloudless 2016 por EOX IT Services GmbH (contiene datos modificados de Copernicus Sentinel 2016)».

Uso:  python scripts/satelite.py
"""
import io
import json
import math
import sys
import time
import urllib.request
from pathlib import Path

from PIL import Image, ImageChops, ImageEnhance

sys.path.insert(0, str(Path(__file__).resolve().parent))
import generar_datos as gd  # noqa: E402

MARGEN = .35          # cuánto se extiende la foto alrededor del mapa, en proporción a su tamaño
ANCHO = 1600          # ancho de la imagen final, en px
Z = 15                # nivel de teselas (Sentinel-2 tiene 10 m por píxel: más que esto no suma detalle)
BORDE = .2            # franja de cada borde que se funde con el fondo, en proporción al lado
FONDO = (10, 10, 11)  # el negro de la portada (#0a0a0b)
TESELA = "https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/{z}/{y}/{x}.jpg"
SALIDA = gd.DATA / "satelite"


def caja_del_mapa(p):
    """Corre el preset capturando la caja geográfica y la escala que usa proyectar()."""
    caja = {}
    original = gd.proyectar

    def espia(barrios):
        pts = [q for b in barrios for r in b["anillos"] for q in r]
        x0, x1 = min(q[0] for q in pts), max(q[0] for q in pts)
        y0, y1 = min(q[1] for q in pts), max(q[1] for q in pts)
        kx = math.cos(math.radians((y0 + y1) / 2))
        W, pad = 420, 4
        s = (W - 2 * pad) / ((x1 - x0) * kx)
        if (y1 - y0) * s + 2 * pad > 520:
            s = (520 - 2 * pad) / (y1 - y0)
        caja.update(x0=x0, y1=y1, kx=kx, s=s, pad=pad)
        return original(barrios)

    gd.proyectar = espia
    try:
        datos = gd.preset(p)
    finally:
        gd.proyectar = original
    return datos, caja


def merc(lon, lat, z):
    """Lon/lat a píxel global de Web Mercator a nivel z."""
    n = 256 * 2 ** z
    x = (lon + 180) / 360 * n
    y = (1 - math.log(math.tan(math.radians(lat)) + 1 / math.cos(math.radians(lat))) / math.pi) / 2 * n
    return x, y


def tesela(x, y, cache={}):
    if (x, y) not in cache:
        req = urllib.request.Request(TESELA.format(z=Z, x=x, y=y), headers=gd.UA)
        for intento in range(5):
            try:
                with urllib.request.urlopen(req, timeout=30) as r:
                    cache[(x, y)] = Image.open(io.BytesIO(r.read())).convert("RGB")
                break
            except OSError:
                if intento == 4:
                    raise
                time.sleep(2 + 3 * intento)
    return cache[(x, y)]


def desvanecido(tam):
    """Máscara: blanca en el centro y a negro en los bordes, con una curva suave (smoothstep)."""
    w, h = tam
    suave = lambda t: 0 if t <= 0 else 1 if t >= 1 else t * t * (3 - 2 * t)
    fx = Image.new("L", (w, 1)); fx.putdata([round(255 * suave(min(i, w - 1 - i) / (BORDE * w))) for i in range(w)])
    fy = Image.new("L", (1, h)); fy.putdata([round(255 * suave(min(j, h - 1 - j) / (BORDE * h))) for j in range(h)])
    return ImageChops.multiply(fx.resize((w, h)), fy.resize((w, h)))


def main():
    SALIDA.mkdir(exist_ok=True)
    for p in gd.PRESETS:
        datos, c = caja_del_mapa(p)
        actual = json.loads((gd.DATA / "barrios" / f"{p['localidad_id']}.json").read_text(encoding="utf-8"))
        iguales = [b["path"] for b in datos["barrios"]] == [b["path"] for b in actual["barrios"]]
        print(p["municipio"], "· barrios iguales a los publicados:", iguales)
        w, h = actual["mapa"]["w"], actual["mapa"]["h"]
        # Rectángulo de la imagen en coordenadas del mapa, y su tamaño en píxeles
        mx0, my0, mw, mh = -MARGEN * w, -MARGEN * h, w * (1 + 2 * MARGEN), h * (1 + 2 * MARGEN)
        ancho, alto = ANCHO, round(ANCHO * mh / mw)
        a_geo = lambda X, Y: (c["x0"] + (X - c["pad"]) / (c["kx"] * c["s"]), c["y1"] - (Y - c["pad"]) / c["s"])
        lon0, lat0 = a_geo(mx0, my0)
        lon1, lat1 = a_geo(mx0 + mw, my0 + mh)
        # Mosaico de teselas que cubre la caja
        gx0, gy0 = merc(lon0, lat0, Z)
        gx1, gy1 = merc(lon1, lat1, Z)
        tx0, ty0, tx1, ty1 = int(gx0 // 256), int(gy0 // 256), int(gx1 // 256), int(gy1 // 256)
        mosaico = Image.new("RGB", ((tx1 - tx0 + 1) * 256, (ty1 - ty0 + 1) * 256))
        for tx in range(tx0, tx1 + 1):
            for ty in range(ty0, ty1 + 1):
                mosaico.paste(tesela(tx, ty), ((tx - tx0) * 256, (ty - ty0) * 256))
        print(f"  {(tx1 - tx0 + 1) * (ty1 - ty0 + 1)} teselas")
        # Cada fila de la salida es una latitud: en Mercator no van espaciadas parejo, así que se arma fila a fila
        x_a = (gx0 - tx0 * 256, gx1 - tx0 * 256)
        out = Image.new("RGB", (ancho, alto))
        for j in range(alto):
            lat = lat0 + (lat1 - lat0) * (j + .5) / alto
            gy = merc(lon0, lat, Z)[1] - ty0 * 256
            fila = mosaico.crop((round(x_a[0]), int(gy), round(x_a[1]), int(gy) + 1)).resize((ancho, 1), Image.LANCZOS)
            out.paste(fila, (0, j))
        # Más neutra y un poco más oscura: es un fondo, el color lo pone la portada
        out = ImageEnhance.Color(out).enhance(.55)
        out = ImageEnhance.Contrast(out).enhance(1.12)
        # Bordes fundidos con el negro de la portada, para que nunca se vea dónde termina la foto
        out = Image.composite(out, Image.new("RGB", out.size, FONDO), desvanecido(out.size))
        destino = SALIDA / f"{p['localidad_id']}.jpg"
        out.save(destino, quality=84, optimize=True, progressive=True, subsampling=0)
        print(f"  {destino.relative_to(gd.RAIZ)} {ancho}x{alto}, {destino.stat().st_size // 1024} KB")


if __name__ == "__main__":
    main()
