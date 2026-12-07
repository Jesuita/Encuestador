# Pulso: encuestas políticas y de gestión municipal

Plataforma para medir la opinión de los vecinos sobre la gestión municipal y la intención de voto, con muestras por cuotas, resultados ponderados y control de calidad del trabajo de campo.

> Nombre provisorio. El estado del proyecto, las decisiones y los próximos pasos están en [PLAN.md](PLAN.md).

## Contenido

| Ruta | Qué es |
|---|---|
| `PLAN.md` | Plan de producto y de trabajo (documento vivo) |
| `prototipo/index.html` | Landing comercial de Pulso, con el formulario «Pedir una propuesta» |
| `prototipo/app.html` | La app: encuestas abiertas, encuesta, resultados publicados y panel del equipo |
| `vercel.json` | Publica `prototipo/`, define las rutas del sitio y el tiempo máximo del asistente |
| `api/publico.js` | Página pública: encuestas abiertas, encuesta para responder, envío de respuestas y resultados |
| `api/admin.js` | Panel: carga y guarda encuestas, respuestas de prueba y configuración (requiere sesión) |
| `api/sesion.js` | Entrada y salida del panel con la contraseña del equipo |
| `api/contacto.js` | Guarda las consultas del formulario de la landing y las lista en el panel |
| `api/vista.js` | Sirve `/e/CÓDIGO` con la vista previa de esa encuesta para WhatsApp y redes (imagen `og.png`) |
| `prototipo/qr.js` | Genera el código QR del link de cada encuesta (sin librerías externas) |
| `api/generar-encuesta.js` | Asistente IA: arma un borrador de encuesta con Claude |
| `lib/` | Acceso a la base, sesión, organizaciones (clientes) y reglas de publicación de resultados |
| `supabase/esquema.sql` | Tablas de la base. Se puede volver a correr cuando cambia: solo agrega lo que falta |
| `scripts/dev.mjs` | Servidor local que imita a Vercel, con una base en un archivo |
| `package.json` | Dependencia del SDK de Anthropic para la función |
| `prototipo/data/` | Catálogo de provincias y localidades y barrios precargados (con mapa) |
| `scripts/generar_datos.py` | Regenera esos datos desde Georef y OpenStreetMap |

## Páginas del sitio

| Dirección | Qué muestra | Quién entra |
|---|---|---|
| `/` | Landing comercial: qué hace Pulso y formulario para pedir una propuesta | Cualquiera |
| `/encuestas` | Encuestas abiertas y resultados publicados | Cualquiera |
| `/e/CÓDIGO` | La encuesta para responder (es el link que se comparte) | Cualquiera, mientras está en campo |
| `/r/CÓDIGO` | Resultados publicados de una encuesta | Cualquiera, si la encuesta los publica y llegó al mínimo de respuestas |
| `/admin` | Panel del equipo: encuestas, resultados, campo, configuración y consultas recibidas | Con la contraseña del equipo |

En el editor, la pestaña **Participación → Página pública** decide si la encuesta aparece en la portada y si se publican sus resultados. Se publican solo respuestas reales (no las de prueba ni las simuladas), sin ponderar, y nunca las preguntas de perfil, electorales, de texto libre ni de mapa. Cada dispositivo puede responder una vez, y el servidor limita los envíos repetidos desde una misma conexión.

## Puesta en marcha de la base (una sola vez)

Mientras falte este paso, el sitio funciona como antes: una demo que guarda todo en el navegador.

1. En Vercel: proyecto → **Storage → Create Database → Supabase** (o **Marketplace → Supabase**) y conectarla al proyecto. Vercel carga solas las variables `SUPABASE_URL` y `SUPABASE_SERVICE_ROLE_KEY`.
2. En Supabase: **SQL Editor → New query**, pegar el contenido de `supabase/esquema.sql` y **Run**.
3. En Vercel: **Settings → Environment Variables** → agregar `ADMIN_PASSWORD` con la contraseña del equipo (Production y Preview).
4. **Deployments → … → Redeploy**. Entrar a `/admin` con esa contraseña: la primera vez se cargan las encuestas de ejemplo, que no aparecen en la página pública.

Con la sesión del panel abierta, el asistente IA ya no pide el código de acceso.

## Probar en tu computadora

Con el sitio completo (página pública, panel y API), usando un archivo como base:

```powershell
node scripts/dev.mjs 3000
```

y entrá a http://localhost:3000 (panel en http://localhost:3000/admin, contraseña `local`). Los datos quedan en `.datos-local.json`.

Solo la demo, sin base: `python -m http.server 8765 --directory prototipo` y entrá a http://localhost:8765

## Despliegue

El repositorio está conectado a Vercel: cada `git push` a `main` publica una nueva versión del prototipo en https://www.pulso.uno (el dominio `pulso.uno` redirige a `www`). Los links públicos de las encuestas usan el dominio desde el que se abre el panel.

## Configuración del municipio

En **Configuración** (dentro del panel) se cargan el nombre del municipio, los barrios (o circuitos) con su población, el mapa, la población por sexo y edad y los encuestadores. Con la base conectada se guarda en el sitio y la usan la página pública y todo el equipo; sin base, se guarda en el navegador. Al aplicarla se regeneran los datos de ejemplo del panel. Las encuestas ya publicadas conservan sus opciones de barrio para no mezclar las respuestas.

- **Provincia y localidad:** se elige de un catálogo con las 24 provincias y 4.037 localidades (API Georef, datos.gob.ar). Si la localidad tiene barrios precargados, se cargan con su mapa. Hoy está precargada **Alta Gracia (Córdoba)**: 37 barrios de OpenStreetMap, con la población por barrio estimada por superficie a partir del total del Censo 2022.
- **Sumar localidades:** agregar la localidad a `PRESETS` en `scripts/generar_datos.py` y correr `python scripts/generar_datos.py`. Los archivos quedan en `prototipo/data/`.
- **Barrios por CSV:** una línea por barrio, `barrio,poblacion` (también acepta `;` y separador de miles con punto).
- **Mapa:** un archivo GeoJSON con polígonos de los barrios. Se elige el campo que tiene el nombre y se asignan las formas a los barrios con el mismo nombre, o se reemplazan los barrios por los del mapa. Sin mapa, el panel muestra un cuadro por barrio.

## Asistente IA («Crear con IA»)

En **Encuestas → Crear con IA** se describe qué se quiere medir y el asistente arma un borrador (secciones, preguntas neutrales, perfil y casos recomendados) que se abre en el editor para revisar.

Funciona solo en el sitio publicado en Vercel, porque necesita la clave de la API, que nunca debe estar en el navegador. Para activarlo:

1. Crear una clave en https://console.anthropic.com (Settings → API Keys) y cargar crédito o definir un límite de gasto.
2. En Vercel: proyecto → **Settings → Environment Variables** → agregar `ANTHROPIC_API_KEY` con la clave (entornos Production y Preview).
3. Recomendado: agregar también `ASISTENTE_TOKEN` con un código de acceso. Así solo puede usar el asistente quien conozca el código, porque el sitio es público.
4. Volver a desplegar: **Deployments → … → Redeploy**.

**Modelos acumulables:** en el asistente se eligen uno o más modelos de contenido (gestión, problemas por barrio, servicios, seguridad, electoral, dirigentes, presupuesto participativo, satisfacción) y de participación (una pregunta por pantalla, resultados para el vecino, mapa, repartir $100, meta colectiva, incentivo colectivo, sorteo). El asistente los combina en una sola encuesta; el sorteo no se puede combinar con una encuesta electoral.

Modelo: Claude Opus 5.5 (`claude-opus-5-5`) con salida estructurada en JSON y respaldo automático ante rechazos. Costo estimado: unos centavos de dólar por encuesta generada.

## Aviso

Los paneles de Resultados y Campo usan datos ficticios generados en el navegador, y las encuestas de ejemplo traen respuestas simuladas. Con la base conectada, las respuestas que llegan por los links públicos son reales.
