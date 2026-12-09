# Genera prototipo/og.png (1200x630), la imagen de vista previa al compartir un link.
# WhatsApp muestra la miniatura recortada al cuadrado del centro: la marca entra entera en ese cuadrado de 630x630.
from PIL import Image, ImageDraw, ImageFont, ImageFilter
import math

W, H, S = 1200, 630, 2                     # se dibuja al doble y se achica para suavizar bordes
w, h = W * S, H * S
NARANJA, TINTA, SUAVE = (255, 122, 26), (228, 227, 222), (154, 154, 148)

img = Image.new("RGB", (w, h), (10, 10, 11))
luz = Image.new("L", (w, h), 0)
ImageDraw.Draw(luz).ellipse([w * .2, -h * .45, w * .8, h * .75], fill=40)
img.paste((255, 255, 255), mask=luz.filter(ImageFilter.GaussianBlur(160 * S)))
d = ImageDraw.Draw(img)

# Palabra: que ocupe ~88% del cuadrado central
f = ImageFont.truetype("C:/Windows/Fonts/seguibl.ttf", 100)
caja = 560 * S
tam = int(100 * caja / d.textlength("PULSO", font=f))
f = ImageFont.truetype("C:/Windows/Fonts/seguibl.ttf", tam)
# interletrado ajustado, como en el sitio
esp = -0.012 * tam
letras = "PULSO"
anchos = [d.textlength(c, font=f) for c in letras]
total = sum(anchos) + esp * (len(letras) - 1)
x = (w - total) / 2
bb = d.textbbox((0, 0), "PULSO", font=f)
y = h * .42 - (bb[1] + bb[3]) / 2
pos = []
for c, a in zip(letras, anchos):
    d.text((x, y), c, font=f, fill=TINTA)
    pos.append((x, a)); x += a + esp

# Centro del dibujo de la O
ob = d.textbbox((pos[4][0], y), "O", font=f)
cx, cy = (ob[0] + ob[2]) / 2, (ob[1] + ob[3]) / 2

# Electrocardiograma debajo de la palabra (para que PULSO se lea limpia en la miniatura): late y termina en una punta bajo la O
cy = ob[3] + 70 * S
amp = 52 * S
x0 = pos[0][0]
sx = cx - 150 * S
pico = [(0, 0), (8, -.08), (16, 0), (30, 0), (38, .1), (48, -.95), (60, 1), (70, -.35), (78, 0), (92, 0), (102, -.15), (112, 0)]
pts = [(x0, cy), (sx - 30 * S, cy)] + [(sx - 30 * S + px * S * .9, cy + py * amp) for px, py in pico] + [(cx, cy)]
grueso = 8 * S
d.line(pts, fill=NARANJA, width=grueso, joint="curve")
for p in (pts[0],):
    d.ellipse([p[0] - grueso / 2, p[1] - grueso / 2, p[0] + grueso / 2, p[1] + grueso / 2], fill=NARANJA)
r = grueso * 1.4
d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=NARANJA)

# Bajada dentro del cuadrado y textos chicos en los costados (solo se ven en la vista grande)
fb = ImageFont.truetype("C:/Windows/Fonts/segoeui.ttf", 30 * S)
t = "Encuestas de opinión"
d.text(((w - d.textlength(t, font=fb)) / 2, cy + 70 * S), t, font=fb, fill=SUAVE)
fm = ImageFont.truetype("C:/Windows/Fonts/consola.ttf", 24 * S)
d.text((70 * S, h - 90 * S), "Anónimas", font=fm, fill=SUAVE)
t = "pulso.uno"
d.text((w - 70 * S - d.textlength(t, font=fm), h - 90 * S), t, font=fm, fill=SUAVE)

img.resize((W, H), Image.LANCZOS).save("prototipo/og.png", optimize=True)
