"""Genera los datos geográficos precargados del prototipo.

1. prototipo/data/localidades.json: provincias y localidades de Argentina
   (API Georef del Estado nacional, datos.gob.ar, licencia CC BY 4.0).
2. prototipo/data/barrios/<id_localidad>.json: barrios con su forma para las
   localidades de PRESETS (OpenStreetMap, © colaboradores de OpenStreetMap, ODbL).
   OpenStreetMap no tiene población por barrio: se reparte la población total
   de la localidad (Censo 2022) en proporción a la superficie de cada barrio y
   se marca como estimada, para reemplazarla por datos censales por radio.

Uso:  python scripts/generar_datos.py
"""
import json
import math
import time
import urllib.parse
import urllib.request
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
DATA = RAIZ / "prototipo" / "data"
GEOREF = "https://apis.datos.gob.ar/georef/api"
OVERPASS = ["https://overpass-api.de/api/interpreter", "https://overpass.private.coffee/api/interpreter"]
UA = {"User-Agent": "pulso-prototipo/0.1"}

# Localidades con barrios precargados.
PRESETS = [
    {
        "localidad_id": "14147010",  # Alta Gracia, Córdoba (Georef)
        "municipio": "Alta Gracia",
        "provincia": "Córdoba",
        "osm_area": '["name"="Alta Gracia"]["boundary"="administrative"]["admin_level"="8"]',
        "admin_level": "9",
        "poblacion": 60373,
        "fuente_poblacion": "Censo 2022 (INDEC), resultados definitivos: 60.373 habitantes",
        "renombrar": {"Córdoba": "Barrio Córdoba"},
        "centro": (-31.65, -64.43),  # para descartar homónimos lejanos
    },
]


def get_json(url, data=None, intentos=4):
    espera = 5
    for i in range(intentos):
        try:
            req = urllib.request.Request(url, data=data, headers=UA)
            with urllib.request.urlopen(req, timeout=200) as r:
                return json.loads(r.read().decode("utf-8"))
        except Exception as e:  # servidor ocupado o respuesta no JSON
            if i == intentos - 1:
                raise
            print(f"  reintento en {espera}s ({e.__class__.__name__})")
            time.sleep(espera)
            espera *= 2


def catalogo():
    prov = get_json(f"{GEOREF}/provincias?campos=id,nombre&max=30")["provincias"]
    locs = get_json(f"{GEOREF}/localidades?campos=id,nombre,provincia.id,departamento.nombre&max=5000")["localidades"]
    prov.sort(key=lambda p: p["nombre"])
    filas = sorted(([l["id"], l["nombre"], l["provincia"]["id"], (l.get("departamento") or {}).get("nombre") or ""] for l in locs), key=lambda f: (f[2], f[1]))
    return {
        "fuente": "API Georef, datos.gob.ar (CC BY 4.0)",
        "provincias": prov,
        "localidades": filas,
        "con_barrios": {p["localidad_id"]: p["municipio"] for p in PRESETS},
    }


def overpass(q):
    cuerpo = urllib.parse.urlencode({"data": q}).encode()
    ultimo = None
    for url in OVERPASS:
        try:
            return get_json(url, cuerpo)
        except Exception as e:
            ultimo = e
    raise ultimo


def anillos(rel):
    segs = [[(p["lon"], p["lat"]) for p in m["geometry"]] for m in rel["members"]
            if m["type"] == "way" and m.get("role") in ("outer", "") and m.get("geometry")]
    out = []
    while segs:
        cur = segs.pop(0)
        cambio = True
        while cambio and cur[0] != cur[-1]:
            cambio = False
            for i, s in enumerate(segs):
                if s[0] == cur[-1]: cur += s[1:]
                elif s[-1] == cur[-1]: cur += s[::-1][1:]
                elif s[-1] == cur[0]: cur = s + cur[1:]
                elif s[0] == cur[0]: cur = s[::-1] + cur[1:]
                else: continue
                segs.pop(i); cambio = True; break
        if len(cur) >= 4:
            out.append(cur)
    return out


def area_km2(r):
    lat0 = math.radians(sum(p[1] for p in r) / len(r))
    kx, ky = 111.32 * math.cos(lat0), 110.57
    return abs(sum(r[i][0] * kx * r[(i + 1) % len(r)][1] * ky - r[(i + 1) % len(r)][0] * kx * r[i][1] * ky for i in range(len(r)))) / 2


def proyectar(barrios):
    """Misma proyección que la pantalla de Configuración: 420 px de ancho, alto hasta 520."""
    pts = [p for b in barrios for r in b["anillos"] for p in r]
    x0, x1 = min(p[0] for p in pts), max(p[0] for p in pts)
    y0, y1 = min(p[1] for p in pts), max(p[1] for p in pts)
    kx = math.cos(math.radians((y0 + y1) / 2))
    W, pad = 420, 4
    s = (W - 2 * pad) / ((x1 - x0) * kx)
    H = (y1 - y0) * s + 2 * pad
    if H > 520:
        s, H = (520 - 2 * pad) / (y1 - y0), 520
    P = lambda p: (pad + (p[0] - x0) * kx * s, pad + (y1 - p[1]) * s)
    for b in barrios:
        d, mejor, mejor_a, bx = "", None, -1, []
        for r in b["anillos"]:
            q = []
            for c in r:
                p = P(c)
                if not q or abs(q[-1][0] - p[0]) + abs(q[-1][1] - p[1]) > .8:
                    q.append(p)
            if len(q) < 3:
                continue
            bx += [p[0] for p in q]
            d += "M" + "L".join(f"{x:.1f},{y:.1f}" for x, y in q) + "Z"
            a = cx = cy = 0
            for i in range(len(q)):
                (xa, ya), (xb, yb) = q[i], q[(i + 1) % len(q)]
                cr = xa * yb - xb * ya
                a += cr; cx += (xa + xb) * cr; cy += (ya + yb) * cr
            if abs(a) > mejor_a:
                mejor_a, mejor = abs(a), (cx / (3 * a), cy / (3 * a)) if a else q[0]
        b["path"], b["lab"], b["bw"] = d, [round(mejor[0], 1), round(mejor[1], 1)], round(max(bx) - min(bx))
    return {"w": W, "h": round(H)}


def preset(p):
    q = f"""[out:json][timeout:120];
area{p['osm_area']}->.a;
relation(area.a)["boundary"="administrative"]["admin_level"="{p['admin_level']}"];
out geom;"""
    rels = overpass(q)["elements"]
    barrios = []
    for e in rels:
        nombre = e["tags"].get("name", "").strip()
        rs = anillos(e)
        if not nombre or not rs:
            continue
        lat = sum(pt[1] for r in rs for pt in r) / sum(len(r) for r in rs)
        lon = sum(pt[0] for r in rs for pt in r) / sum(len(r) for r in rs)
        if abs(lat - p["centro"][0]) > .3 or abs(lon - p["centro"][1]) > .3:
            continue
        nombre = p["renombrar"].get(nombre, nombre)
        if nombre.startswith("Barrio ") and nombre != "Barrio Córdoba":
            nombre = nombre[len("Barrio "):]
        barrios.append({"name": nombre, "anillos": rs, "km2": sum(area_km2(r) for r in rs)})
    total_km2 = sum(b["km2"] for b in barrios)
    mapa = proyectar(barrios)
    salida = []
    for b in sorted(barrios, key=lambda b: b["name"]):
        salida.append({"name": b["name"], "pob": max(1, round(p["poblacion"] * b["km2"] / total_km2)),
                       "km2": round(b["km2"], 3), "path": b["path"], "lab": b["lab"], "bw": b["bw"]})
    return {
        "localidad_id": p["localidad_id"], "municipio": p["municipio"], "provincia": p["provincia"],
        "poblacion_total": p["poblacion"], "poblacion_estimada": True,
        "fuentes": {"poblacion": p["fuente_poblacion"] + "; por barrio, estimada en proporción a la superficie",
                    "barrios": "OpenStreetMap, © colaboradores de OpenStreetMap (ODbL)"},
        "mapa": mapa, "barrios": salida,
    }


def main():
    DATA.mkdir(parents=True, exist_ok=True)
    (DATA / "barrios").mkdir(exist_ok=True)
    print("Catálogo de provincias y localidades (Georef)…")
    cat = catalogo()
    (DATA / "localidades.json").write_text(json.dumps(cat, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"  {len(cat['provincias'])} provincias, {len(cat['localidades'])} localidades")
    for p in PRESETS:
        print(f"Barrios de {p['municipio']} (OpenStreetMap)…")
        datos = preset(p)
        (DATA / "barrios" / f"{p['localidad_id']}.json").write_text(json.dumps(datos, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        print(f"  {len(datos['barrios'])} barrios, mapa {datos['mapa']['w']}x{datos['mapa']['h']}")


if __name__ == "__main__":
    main()
