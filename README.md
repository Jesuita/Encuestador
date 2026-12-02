# Pulso: encuestas políticas y de gestión municipal

Plataforma para medir la opinión de los vecinos sobre la gestión municipal y la intención de voto, con muestras por cuotas, resultados ponderados y control de calidad del trabajo de campo.

> Nombre provisorio. El estado del proyecto, las decisiones y los próximos pasos están en [PLAN.md](PLAN.md).

## Contenido

| Ruta | Qué es |
|---|---|
| `PLAN.md` | Plan de producto y de trabajo (documento vivo) |
| `prototipo/index.html` | Prototipo navegable con datos ficticios: resultados, campo y cuotas, vista del vecino |
| `vercel.json` | Le indica a Vercel que publique la carpeta `prototipo/` |

## Ver el prototipo en tu computadora

Es un solo archivo HTML sin dependencias de build. Abrilo directamente en el navegador o servilo con:

```powershell
python -m http.server 8765 --directory prototipo
```

y entrá a http://localhost:8765

## Despliegue

El repositorio está conectado a Vercel: cada `git push` a `main` publica una nueva versión del prototipo.

## Aviso

Todos los datos del prototipo son ficticios y se generan en el navegador. Municipio, barrios, respuestas y encuestadores son de ejemplo.
