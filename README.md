# Pulso: encuestas políticas y de gestión municipal

Plataforma para medir la opinión de los vecinos sobre la gestión municipal y la intención de voto, con muestras por cuotas, resultados ponderados y control de calidad del trabajo de campo.

> Nombre provisorio. El estado del proyecto, las decisiones y los próximos pasos están en [PLAN.md](PLAN.md).

## Contenido

| Ruta | Qué es |
|---|---|
| `PLAN.md` | Plan de producto y de trabajo (documento vivo) |
| `prototipo/index.html` | Prototipo navegable con datos ficticios: resultados, campo y cuotas, vista del vecino |
| `vercel.json` | Le indica a Vercel que publique la carpeta `prototipo/` y el tiempo máximo de la función del asistente |
| `api/generar-encuesta.js` | Asistente IA: función de Vercel que arma un borrador de encuesta con Claude |
| `package.json` | Dependencia del SDK de Anthropic para la función |
| `prototipo/data/` | Catálogo de provincias y localidades y barrios precargados (con mapa) |
| `scripts/generar_datos.py` | Regenera esos datos desde Georef y OpenStreetMap |

## Ver el prototipo en tu computadora

Es un solo archivo HTML sin dependencias de build. Abrilo directamente en el navegador o servilo con:

```powershell
python -m http.server 8765 --directory prototipo
```

y entrá a http://localhost:8765

## Despliegue

El repositorio está conectado a Vercel: cada `git push` a `main` publica una nueva versión del prototipo en https://www.pulso.uno (el dominio `pulso.uno` redirige a `www`). Los links públicos de las encuestas usan el dominio desde el que se abre el panel.

## Configuración del municipio

En **Configuración** se cargan el nombre del municipio, los barrios (o circuitos) con su población, el mapa, la población por sexo y edad y los encuestadores. Se guarda en el navegador y, al aplicarla, el prototipo regenera los datos de ejemplo con esos barrios.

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

Todos los datos del prototipo son ficticios y se generan en el navegador. Municipio, barrios, respuestas y encuestadores son de ejemplo.
