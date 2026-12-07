# Plan de trabajo: plataforma de encuestas políticas y de gestión municipal

> Documento vivo. Se actualiza en cada sesión de trabajo: estado, decisiones y próximos pasos.
> Nombre provisorio del producto: **Pulso** (a definir).

**Última actualización:** 2026-12-02
**Estado general:** Fase 0 (definición) completa · Fase 1 (prototipo) terminado, pendiente de mostrar a clientes

---

## 1. Visión

Una plataforma para medir la opinión de los vecinos sobre la gestión municipal y la intención de voto. Se diferencia de Google Forms por la **metodología**: muestras con cuotas, resultados ponderados con margen de error, control de calidad del trabajo de campo y reportes listos para quien toma decisiones.

**Frase de venta (borrador):** "Sabé qué piensa tu ciudad, barrio por barrio, con números que podés defender."

## 2. Clientes objetivo

| Segmento | Qué necesita | Cómo compra |
|---|---|---|
| Municipios (intendencia, comunicación, gabinete) | Medir la gestión, detectar problemas por barrio, seguir la imagen del intendente y de las áreas | Contratación directa o por licitación chica; suscripción mensual |
| Candidatos, partidos, concejales | Intención de voto, conocimiento e imagen, temas de campaña | Por medición, concentrado en año electoral |
| Consultoras chicas y medianas | Herramienta lista (campo + panel) para no armar todo a mano | Licencia mensual por usuario o por volumen |

**Cliente piloto:** a definir (ver sección 10).

## 3. Propuesta de valor

1. **Representatividad:** cuotas por barrio, sexo y edad, más ponderación según el censo.
2. **Confianza:** cada número sale con margen de error y ficha técnica.
3. **Campo auditable:** GPS, hora y duración de cada encuesta presencial para detectar encuestas inventadas.
4. **Territorio:** resultados en un mapa por barrio o circuito electoral.
5. **Velocidad:** del cuestionario al informe en días, no semanas.

## 4. Alcance del MVP

### Incluido
- [ ] Editor de cuestionarios: secciones, opción única, múltiple, escala, texto, preguntas obligatorias
- [ ] Biblioteca de preguntas modelo (gestión, problemas, imagen, intención de voto)
- [ ] Link de respuesta con código único y anti-duplicados
  - [x] Link abierto: una respuesta por dispositivo (marca firmada por el servidor), máximo por día desde una misma conexión configurable y respuestas sospechosas que quedan para revisar en el panel
  - [ ] Links personales de un solo uso, para campañas con lista de contactos
- [ ] Definición de cuotas (barrio × sexo × edad) con avance en vivo y cierre automático
- [ ] Ponderación por post-estratificación y cálculo de margen de error
- [ ] Panel de resultados: indicadores, ranking de problemas, mapa por barrio, cruces, evolución
- [ ] Exportación a Excel y PDF con ficha técnica
- [ ] Varios clientes (multi-tenant) con usuarios y roles

### Fuera del MVP (fases siguientes)
- App de campo sin conexión (GPS, duración, audio opcional)
- Encuestas telefónicas automáticas (IVR) y SMS
- Panel propio de respondentes
- Ponderación por raking con más variables (nivel educativo, voto anterior)

## 5. Metodología (reglas del sistema)

- **Universo:** población de 16 años o más del municipio (padrón o censo 2022).
- **Cuotas:** barrio × sexo × franja de edad (16–29, 30–44, 45–64, 65+).
- **Ponderación:** peso de cada caso = proporción poblacional de su celda / proporción en la muestra.
- **Margen de error:** 1,96 × √(p(1−p)/n efectivo), con n efectivo = (Σw)² / Σw².
- **Calidad:** descartar respuestas en menos de X segundos, con un mismo valor repetido o duplicadas por dispositivo o teléfono.
- **Ficha técnica obligatoria** en cada informe: universo, n, fechas, método, margen de error, ponderación.

## 6. Arquitectura y stack (propuesta)

| Capa | Elección | Motivo |
|---|---|---|
| Front (panel + encuesta) | Next.js + TypeScript | Una sola base para panel y página pública, buen SEO y rendimiento en el celular |
| Backend y base de datos | Supabase (Postgres + Auth + Storage) | Rápido para un MVP, seguridad por fila para separar clientes |
| Cálculos (ponderación) | Funciones SQL o servicio en Python | Ponderación y cruces cerca de los datos |
| Mapas | GeoJSON de barrios o circuitos + MapLibre | Sin costo de licencia |
| Mensajería | API oficial de WhatsApp (Meta) + Resend para mail | Envíos legales y medibles |
| App de campo (fase 2) | PWA sin conexión o React Native | Funciona sin señal y sincroniza después |
| Cobro | Mercado Pago (suscripciones) | Mercado local |

### Modelo de datos (borrador)
- `organizaciones`, `usuarios`, `roles`
- `encuestas` (estado, fechas, universo), `secciones`, `preguntas`, `opciones`
- `cuotas` (encuesta, celda, objetivo)
- `invitaciones` (código, canal, respondió sí/no): **separada de las respuestas**
- `respuestas_cabecera` (encuesta, barrio, sexo, edad, canal, duración, GPS si es campo, peso)
- `respuestas_detalle` (cabecera, pregunta, valor)
- `barrios` (geometría, población por sexo y edad)

## 7. Legal y ética (a validar con abogado)

- [ ] Ley 25.326 de datos personales: registrar las bases ante la AAIP; separar contacto de respuestas
- [ ] Normativa electoral sobre **publicación** de encuestas en los días previos a una elección y registro de encuestadoras
- [ ] Términos de uso que prohíban encuestas de "empuje" (push polling) y la manipulación de resultados
- [ ] Consentimiento para contactos por WhatsApp o SMS; no usar bases compradas
- [ ] Política de privacidad pública y ficha técnica en todo resultado publicado

## 8. Modelo de negocio (hipótesis a validar)

Plan de negocios completo (mercado, competencia, costos, punto de equilibrio, riesgos y validación): https://claude.ai/artifact/Tai4EbHfCSb5hRomxC38rR

**Orden de canales decidido:** primero el piloto online en Alta Gracia, después encuestas por WhatsApp y por último campo territorial por barrios. Cada canal se suma cuando el anterior funciona.

| Producto | Precio tentativo (USD) |
|---|---|
| Medición puntual municipal (online + informe) | 800 – 2.500 |
| Seguimiento mensual (tracking) | 300 – 1.500 / mes |
| Licencia para consultoras | 150 – 600 / mes según volumen |
| Trabajo de campo presencial | Aparte, por caso completado |

## 9. Plan por fases

### Fase 0: Definición ✅
- [x] Analizar referencia (encuestador.ar: Vue/Quasar + Laravel, link con código único, envío por secciones)
- [x] Definir segmento: encuestas políticas y de gestión municipal
- [x] Primer borrador de este plan

### Fase 1: Prototipo de demostración (semanas 1–2)
- [x] Prototipo navegable con datos de ejemplo: vista del vecino, cuotas y campo, panel de resultados
  - Archivo: `prototipo/index.html` · publicado (privado): https://claude.ai/artifact/FTy7LGkiMsRNocAMgJbmEJ
  - **Resultados:** ficha técnica, 4 indicadores con variación vs ola anterior, evaluación por barrio, mapa de aprobación (clic para filtrar), problemas con margen de error, evolución de 6 olas, servicios, cruce edad × sexo
  - **Campo y cuotas:** 32 cuotas barrio × edad con estado, encuestadores con alerta por encuestas cortas o sin GPS, canales y casos descartados
  - **Vista del vecino:** encuesta de 3 pasos que se suma en vivo al panel
- [x] Ponderación (post-estratificación barrio × sexo × edad) y margen de error con n efectivo funcionando, con selector "Ponderado / Sin ponderar"
- [x] Admin y generador de encuestas (demo, se guarda en el navegador con localStorage)
  - **Lista de encuestas:** estado (borrador / en campo / cerrada), respuestas vs objetivo, fechas; acciones editar, resultados, link, responder, duplicar, eliminar
  - **Editor:** secciones y preguntas (opción única, múltiple, lista, escala 1 a 5, texto libre), obligatoria, reordenar, duplicar; vista previa en el celular que sigue a la sección que se edita
  - **Biblioteca de preguntas modelo:** perfil (barrio, sexo, edad), gestión, electoral y abierta
  - **Muestra y configuración:** casos objetivo con margen de error estimado, fechas, canales, cuotas con cálculo de celdas y aviso de celdas chicas, ponderación, controles de calidad
  - **Publicar:** genera el link con código, cerrar y reabrir encuesta
  - **Resultados por encuesta:** gráficos por pregunta, sin ponderar, con botón para simular respuestas
  - La vista del vecino ahora muestra cualquier encuesta; la de diciembre sigue alimentando el panel de Resultados
- [x] Asistente IA «Crear con IA»: se describe qué medir y Claude (Opus 5.5) arma un borrador con secciones, preguntas neutrales, perfil, casos recomendados y notas metodológicas, que se abre en el editor
  - Función de Vercel `api/generar-encuesta.js`; la clave queda en el servidor (variable `ANTHROPIC_API_KEY`), con código de acceso opcional (`ASISTENTE_TOKEN`)
- [x] Configurar `ANTHROPIC_API_KEY` y `ASISTENTE_TOKEN` en Vercel
- [x] Asistente IA probado con un pedido real (generó «Gestión municipal y servicios por barrio»)
- [ ] Revisar la calidad de varias encuestas generadas por el asistente (redacción, neutralidad, extensión)
- [x] Rediseño de interfaces
  - Formulario del vecino: opciones grandes con selección clara, escalas de 1 a 5 en fila completa, aviso en la pregunta que falta responder, encabezado con paso y progreso
  - Página pública de la encuesta, sin el menú del sistema: `?r=CÓDIGO` (o `?e=ID` para borradores); botón "Abrir en pantalla completa"
  - Celular: encabezado compacto con menú deslizable, lista de encuestas como tarjetas, indicadores compactos, sin marco de teléfono
  - Lista de encuestas con menú "Más"; preguntas de perfil resumidas en el editor (las opciones vienen de Configuración)
- [x] **Modelos acumulables en el asistente IA**: se eligen varios a la vez y se combinan en una sola encuesta
  - Contenido (8): gestión municipal, problemas por barrio, servicios, seguridad, electoral, imagen de dirigentes, presupuesto participativo, satisfacción con un servicio
  - Participación (7): una pregunta por pantalla, «Así respondieron tus vecinos», marcá en el mapa, repartí $100, meta colectiva por barrio, incentivo colectivo, sorteo
  - Regla: el sorteo no se combina con encuestas electorales (bloqueado en la pantalla y en el servidor)
  - Tipos de pregunta nuevos: mapa (marcar un lugar) y reparto ($100), con resultados y simulación
  - Pestaña «Participación» en el editor para activar estos formatos en cualquier encuesta
  - «Así respondieron tus vecinos» no muestra preguntas electorales. Umbrales configurables por encuesta: mínimo de respuestas para ver resultados del municipio y mínimo para ver los del barrio (por defecto 20 y 20, nunca menos de 5); debajo del mínimo del barrio se muestran los del municipio y cuántas respuestas faltan
- [ ] Modelos propios por cliente (por ejemplo «Modelo Consultora X») guardados y reutilizables
- [x] Pantalla **Configuración del municipio** (se guarda en el navegador)
  - Nombre y provincia; barrios o circuitos con población (carga manual o CSV `barrio,poblacion`)
  - Mapa: subir un GeoJSON (coordenadas geográficas o proyectadas), elegir el campo con el nombre, asignar formas por nombre o reemplazar los barrios por los del mapa; sin mapa, esquema automático de un cuadro por barrio
  - Población por sexo y franjas de edad (editables) y encuestadores
  - Al aplicar se regeneran los datos de ejemplo; las preguntas de perfil, cuotas, ponderación, filtros, mapa y asistente IA usan la configuración
- [x] Catálogo precargado: 24 provincias y 4.037 localidades (API Georef, datos.gob.ar), con selector en Configuración
- [x] Barrios precargados de **Alta Gracia (Córdoba)**: 37 barrios con su mapa (OpenStreetMap); población por barrio estimada por superficie a partir del total del Censo 2022 (60.373 habitantes)
  - Script para regenerar y sumar localidades: `scripts/generar_datos.py`
- [ ] Reemplazar la población estimada de Alta Gracia por datos por radio censal (Censo 2022) y validar los barrios con el municipio
- [ ] Sumar barrios de otras localidades según los clientes que aparezcan
- [ ] Veda electoral automática: cargar la fecha de la elección y que la publicación de las preguntas de intención de voto se pause sola esos días (hoy se apaga a mano con el tilde de cada encuesta)
- [ ] Mostrar el prototipo a 3–5 potenciales clientes y anotar su feedback aquí
- [ ] Ajustes del prototipo según feedback (ideas: exportar informe PDF, comparar dos barrios, ponderación en los resultados de cada encuesta, login y roles simulados, pedirle cambios al asistente IA sobre una encuesta ya armada, informe de resultados redactado por IA)

#### Feedback de clientes
| Fecha | Quién (rol) | Comentario | Acción |
|---|---|---|---|
| | | | |

### Fase 2: MVP (semanas 3–8)
- [x] Repositorio en GitHub: https://github.com/Jesuita/Encuestador (rama `main`)
- [x] Despliegue en Vercel conectado al repositorio (cada push a `main` publica): https://encuestador-snowy.vercel.app
- [x] Dominio propio: https://www.pulso.uno (pulso.uno redirige a www; DNS en DonWeb, correo de DonWeb sin cambios)
- [ ] CI y entornos separados (desarrollo / producción)
- [x] Base de datos compartida en Supabase: encuestas, respuestas y configuración del municipio (`supabase/esquema.sql`), con acceso solo desde las funciones de Vercel
- [x] Sitio separado en página pública (`/`), encuesta con URL propia (`/e/CÓDIGO`), resultados publicados (`/r/CÓDIGO`) y panel del equipo (`/admin`)
- [x] Acceso al panel con contraseña única (`ADMIN_PASSWORD`) y sesión firmada
- [x] Conectar Supabase en Vercel, correr el esquema y cargar `ADMIN_PASSWORD` (lo hace el dueño de la cuenta)
- [ ] Usuarios individuales y multi-cliente (un espacio por cliente): ver «Plan de trabajo: clientes y cuentas» abajo
- [ ] Editor de cuestionarios
- [ ] Página de respuesta con código único por persona (hoy: un link por encuesta y bloqueo por dispositivo)
- [ ] Cuotas en vivo
- [ ] Panel de resultados con ponderación
- [ ] Exportación a Excel/PDF
- [ ] Carga de barrios (GeoJSON) y datos censales del municipio piloto

### Plan de trabajo: clientes y cuentas
Hoy hay un solo municipio, un solo panel y una contraseña compartida. Para atender a varios clientes a la vez (municipios, consultoras, campañas) cada uno necesita su espacio, y cada persona su propia cuenta.

**Cómo queda armado**
- **Organización** (el cliente): nombre, tipo (municipio, consultora, campaña), dirección pública (`pulso.uno/encuestas/altagracia`) y su propia configuración: barrios, población, mapa, sexo, edad y encuestadores. Cada encuesta pertenece a una organización.
- **Usuario** (la persona): email verificado y contraseña, o cuenta de Google. Un usuario puede estar en varias organizaciones (por ejemplo, una consultora que trabaja para dos municipios).
- **Rol dentro de cada organización**: *dueño* (todo, incluido invitar y quitar gente), *editor* (arma encuestas, ve resultados y revisa respuestas), *lector* (solo resultados).
- **Sin registro abierto** (decidido el 2026-12-07): el equipo de Pulso crea las organizaciones y las cuentas, y arma y publica las encuestas. Los clientes entran solo por invitación. Nadie puede inscribirse por su cuenta.
- **Equipo de Pulso** (superadministrador): ve y da soporte a todas las organizaciones, verifica las que son quienes dicen ser, puede suspender una y ve las consultas de la landing.
- **Cuentas propias en nuestra base** (decidido el 2026-12-07, en lugar de Supabase Auth): tablas `usuarios`, `tokens_usuario` e `intentos` en Supabase, contraseñas con scrypt y sesiones con cookie firmada, todo dentro de las funciones de Vercel. Así se prueba entero en la computadora, los correos salen con nuestra marca y no dependemos de la configuración de Supabase Auth. Las funciones siguen siendo la única puerta a los datos: verifican quién es la persona y qué puede hacer antes de leer o escribir.
- Los links de encuesta (`/e/CÓDIGO`) y de resultados (`/r/CÓDIGO`) no cambian: el código ya es único en toda la plataforma.

**Etapa 1. Organizaciones (multi-cliente)**
- [x] Tablas `organizaciones` y columna `org_id` en `encuestas`; la configuración del municipio pasa de `ajustes` a cada organización
- [x] Migración automática: la primera vez que se abre el panel, lo que hay queda en una organización con el nombre del municipio configurado, sin perder encuestas ni respuestas
- [x] Panel con selector de organización arriba (y «+ Nueva organización»); encuestas, resultados, campo y configuración de la organización elegida; datos de la organización (nombre, tipo, dirección pública) en Configuración
- [x] Página pública por organización (`/encuestas/dirección`); `/encuestas` muestra las de todas con el nombre de cada una (con una sola organización, la suya). La encuesta, sus resultados y la vista previa en WhatsApp muestran su organización
- [x] Rendimiento: el contador de una encuesta y el de la página principal se calculan en la base (sin leer todas las respuestas) y el panel carga solo la organización elegida
- [x] Una organización no puede leer, editar ni borrar encuestas de otra (verificado llamando directo a la API)
- [x] Mientras tanto sigue la contraseña única del equipo
- Se puede usar sola: alcanza para atender a varios clientes si solo entra el equipo de Pulso.

**Etapa 2. Cuentas con email y contraseña**
- [x] Cuentas con email y contraseña (mínimo 10 caracteres; se rechazan las que aparecen en filtraciones conocidas, consultando Have I Been Pwned sin mandar la contraseña)
- [x] Verificación del email: la cuenta se crea sin contraseña y se activa eligiéndola desde el link del correo (vence en 7 días)
- [x] Ingreso, salida, «¿Olvidaste tu contraseña?» (link por email que vence en 1 hora) y cambiar contraseña desde «Mi cuenta»
- [x] Sesión en cookie firmada que la página no puede leer; se cierra sola tras 3 días sin uso (30 días como máximo). Cambiar la contraseña cierra las demás sesiones
- [x] Límite de intentos: 5 ingresos fallidos por email o 30 por conexión cada 15 minutos; 3 pedidos de recuperación por email o 10 por conexión por hora
- [x] Correos en castellano con la marca de Pulso (Resend). Mientras no esté configurado, el panel muestra el link para copiarlo y mandarlo a mano
- [ ] Configurar Resend y los registros DNS de `pulso.uno` en DonWeb (lo hace el dueño de las cuentas)
- [x] «Mi cuenta» en el panel: nombre, cambiar contraseña y equipo de Pulso (agregar personas, reenviar link, desactivar)
- [ ] El equipo de Pulso pasa a cuentas propias; se retira `ADMIN_PASSWORD` (lo hace el dueño, cuando todos entren con su cuenta)
- [x] Sin botón «Crear cuenta»: solo el equipo de Pulso crea cuentas desde el panel

**Etapa 2 bis. Registro abierto sin abuso**: descartada al decidir que no hay registro abierto. Si algún día se abre, recuperar de la bitácora del 2026-12-07: anti-robots, límites del plan gratuito, organizaciones verificadas, direcciones reservadas, denuncias y suspensión.

**Etapa 3. Ingreso con Google**
- [ ] Botón «Entrar con Google» (el email ya viene verificado por Google)
- [ ] Si ya existe una cuenta con ese email, se vinculan en vez de duplicarla

**Etapa 4. Equipos, invitaciones y roles**
- [ ] El dueño invita por email con un rol; la invitación vence a los 7 días y se puede reenviar o cancelar
- [ ] Cambiar el rol o quitar a alguien; siempre queda al menos un dueño
- [ ] Cada pantalla y cada función respeta el rol (un lector no ve los botones de editar y la API tampoco se lo permite)
- [ ] Registro de actividad: quién publicó, cerró, borró o descartó respuestas, y cuándo

**Etapa 5. Seguridad y legales**
- [ ] Seguridad por fila en Supabase por organización, como segunda barrera además de las funciones
- [ ] Verificación en dos pasos opcional (app autenticadora), recomendada para dueños
- [ ] Ver y cerrar las sesiones abiertas; aviso por email si cambia la contraseña o el email
- [ ] Borrar la cuenta y exportar los datos propios (Ley 25.326)
- [ ] Política de privacidad y términos de uso en el sitio; aceptación al registrarse; inscripción de la base de usuarios ante la AAIP (a validar con abogado)

**Cómo se prueba cada etapa:** en local con usuarios de prueba (dueño, editor y lector de dos organizaciones distintas), comprobando que nadie ve ni toca lo de otra organización, tanto desde las pantallas como llamando directo a la API. Después, en producción con cuentas reales del equipo.

**Lo que tiene que hacer el dueño de las cuentas** (no lo puedo hacer yo)
- Correr otra vez `supabase/esquema.sql` en Supabase (crea `usuarios`, `tokens_usuario` e `intentos`)
- Cuenta en Resend (3.000 correos por mes gratis): agregar el dominio `pulso.uno`, cargar en DonWeb los registros DNS que indica (SPF y DKIM, sin tocar el correo actual) y poner la clave en Vercel como `RESEND_API_KEY`. Opcional: `CORREO_REMITENTE` (por defecto «Pulso <no-responder@pulso.uno>»)
- Opcional: `SESSION_SECRET` en Vercel, un texto largo al azar, para firmar las sesiones
- Cuando cada persona del equipo entre con su cuenta: borrar `ADMIN_PASSWORD` de Vercel
- Para Google (Etapa 3): crear el cliente OAuth en Google Cloud Console y cargar sus datos en Vercel

### Fase 3: Piloto (semanas 9–12)
- [ ] Primera medición real con cliente piloto
- [ ] Ajustes según uso real
- [ ] Caso de éxito documentado

### Fase 4: Escala
- [ ] App de campo sin conexión con GPS
- [ ] IVR y SMS
- [ ] Suscripciones con Mercado Pago
- [x] Página comercial (landing en `/` con formulario de consultas; las encuestas abiertas pasan a `/encuestas`)

## 10. Decisiones pendientes
- [ ] Límite de gasto mensual para la API de Anthropic
- [ ] Nombre definitivo del producto (dominio elegido: pulso.uno)
- [x] Municipio o cliente piloto: Alta Gracia, con una encuesta online (decidido el 2026-12-07)
- [ ] Stack final (Next.js + Supabase u otra opción como Laravel)
- [ ] ¿Se ofrece trabajo de campo propio o solo la herramienta?
- [ ] Cuentas: Supabase Auth (propuesta) o un servicio aparte como Auth0 o Clerk
- [x] Registro: **cerrado**. Pulso crea las organizaciones y los clientes entran por invitación (decidido el 2026-12-07; antes se había elegido registro abierto)
- [ ] Dirección pública de cada cliente: `pulso.uno/encuestas/altagracia` (propuesta) o subdominio `altagracia.pulso.uno`

## 11. Bitácora

| Fecha | Cambio |
|---|---|
| 2026-12-02 | Análisis de encuestador.ar. Definición del segmento (político / gestión municipal). Primer borrador del plan. Inicio del prototipo. |
| 2026-12-02 | Prototipo v1 terminado y publicado (resultados, campo y cuotas, vista del vecino) con datos ficticios. Probado en navegador: filtros, mapa, ponderación y envío de encuesta funcionan. |
| 2026-12-02 | Proyecto movido a la carpeta `E:\Dev_Encuestador` y versionado con git. Se agregaron README, .gitignore y vercel.json (Vercel publica `prototipo/`). HTML del prototipo completado con doctype y viewport para funcionar fuera de Claude. |
| 2026-12-02 | Prototipo publicado en Vercel: https://encuestador-snowy.vercel.app (despliegue automático desde `main`). |
| 2026-12-02 | Admin y generador de encuestas agregados al prototipo: lista, editor con biblioteca y vista previa, configuración de muestra y cuotas, publicación con link y resultados por encuesta. Probado el flujo completo (crear, publicar, responder, ver resultados) en escritorio y celular. |
| 2026-12-02 | Asistente IA para armar encuestas con Claude (función en Vercel, salida estructurada). Probados los casos de error y el flujo en el navegador con una respuesta simulada; falta cargar la clave en Vercel para usarlo de verdad. |
| 2026-12-02 | Clave de Anthropic y código de acceso cargados en Vercel. Pantalla de Configuración del municipio (barrios con CSV, mapa con GeoJSON, sexo, edad, encuestadores). Probada con un municipio de prueba: mapa real, esquema sin mapa, vista del vecino y restaurar el ejemplo. |
| 2026-12-02 | Provincias y localidades precargadas (Georef) y barrios de Alta Gracia con mapa (OpenStreetMap, 37 barrios). Población por barrio estimada por superficie (total Censo 2022: 60.373). Probado: carga de la localidad, panel con mapa real y asistente IA con los barrios de Alta Gracia. |
| 2026-12-02 | Asistente IA funcionando con la clave real. Rediseño de interfaces: formulario del vecino, página pública de la encuesta (`?r=CÓDIGO`), versión celular, lista con menú de acciones. Probado en celular y escritorio, modo claro y oscuro. |
| 2026-12-02 | Modelos acumulables en el asistente IA (8 de contenido y 7 de participación) y formatos nuevos: una por pantalla, mapa, reparto de $100, meta colectiva, incentivos y resultados para el vecino. Probado el flujo completo en celular y escritorio. |
| 2026-12-02 | Umbrales configurables para «Así respondieron tus vecinos»: mínimo para resultados del municipio y mínimo para los del barrio, con aviso de cuántas respuestas faltan. |
| 2026-12-03 | Dominio propio en Vercel: www.pulso.uno (pulso.uno redirige con 308). DNS cargados en DonWeb (A 216.150.1.1 y el CNAME propio que indica Vercel), sin tocar los registros de correo. |
| 2026-12-04 | Sitio con base de datos (Supabase): página pública con encuestas abiertas y resultados publicados, URL propia por encuesta (`/e/CÓDIGO`, `/r/CÓDIGO`) y panel del equipo en `/admin` con contraseña. Resultados públicos solo con respuestas reales, por encima del mínimo, sin preguntas de perfil, electorales, de texto ni de mapa. Probado el circuito completo con un servidor local que imita a Vercel. |
| 2026-12-05 | Base conectada en producción: Supabase y `ADMIN_PASSWORD` cargados en Vercel, tablas creadas y permisos dados a la clave de servicio (los proyectos nuevos de Supabase no los dan solos; quedó en el esquema). El sitio acepta `SUPABASE_URL` con `/rest/v1` al final y `/api/sesion` explica el error de conexión sin mostrar claves. Verificado: portada pública, login de `/admin`, contraseña incorrecta rechazada y API del panel cerrada sin sesión. |
| 2026-12-05 | Landing comercial en `/`: Pulso presentado como encuestadora (gestión municipal, opinión política y estudios a medida), diseño oscuro siguiendo la guía de 20 señales y 6 pasos, sin datos inventados. Formulario «Pedir una propuesta» que guarda en la tabla `contactos` y pestaña Consultas en el panel. Las encuestas abiertas pasan a `/encuestas`; los links viejos `?r=` siguen funcionando. Probado en celular y escritorio, y el formulario en producción con la tabla `contactos` ya creada. |
| 2026-12-05 | Login y panel del equipo renovados: acceso con la marca de la landing, botón para ver la contraseña, aviso de mayúsculas y errores claros. Si la sesión vence mientras se trabaja, aparece el ingreso encima del panel y los cambios se guardan sin recargar. Cabecera con estado de guardado (guardando, todo guardado, error con «Reintentar» o «Volver a entrar»), sin la etiqueta «Prototipo», pestañas en su fila y título por sección. El panel abre en Encuestas, la pestaña Consultas avisa cuántas hay nuevas y marca cuáles son, y la Vista del vecino explica el link real y las respuestas de prueba. Probado en celular y escritorio, claro y oscuro. |
| 2026-12-05 | Compartir y participación: al terminar, el vecino ve cuántos respondieron («Con vos ya somos 129 vecinos, 14 de tu barrio») y botones para invitar por WhatsApp, compartir o copiar el link; antes de empezar ve cuántos ya respondieron. Los números son siempre reales: con menos de 10 respuestas se invita a ser de los primeros en vez de mostrar un número chico o inventado (inventarlo sería engañar al vecino y sesgar la encuesta). Se puede apagar en Participación. Los links `/e/CÓDIGO` muestran en WhatsApp y Facebook el nombre de la encuesta con una imagen de Pulso, y el aviso del link del panel suma «Mandar por WhatsApp». |
| 2026-12-05 | Código QR de cada encuesta en el aviso del link del panel, con descarga en PNG (1200 px, para redes y volantes) y SVG (para imprenta). Lo genera el propio sitio, sin librerías ni servicios externos; verificado con un lector de QR en 60 links de distinto largo y con los 8 patrones de máscara. |
| 2026-12-05 | Pantallas finales del vecino rediseñadas con las pautas de la landing: sin tarjetas ni ícono de tilde, «Gracias.» grande, un dato chico en mono, la participación real en una frase, secciones separadas por líneas finas, una sola acción fuerte (WhatsApp) y el resto como links. Los tres avisos de «pocas respuestas» quedaron en una frase. Mismo estilo para «Ya respondiste» y «Encuesta cerrada». Probado en claro y oscuro, celular, escritorio y vista previa del panel. |
| 2026-12-05 | Respuestas repetidas y sospechosas. El link es uno por encuesta (para poder compartirlo), así que no garantiza una respuesta por persona; se suman controles: el servidor deja una marca firmada en el navegador y no acepta una segunda respuesta desde ahí (aunque se borre la marca local), el máximo por día desde una misma conexión se configura por encuesta (30 por defecto, alto porque una casa o una red de celular comparten conexión) y quedan **para revisar** las respuestas muy rápidas, con el mismo puntaje en todas las escalas o que llegan de a varias desde la misma conexión. Las marcadas no cuentan en resultados ni en el contador público hasta que el equipo decide en Resultados («Cuenta» o «Descartar»). Nueva columna `revisar` en `respuestas` (esquema corrido en Supabase el 2026-12-06). Probado en local: repetida rechazada, cookie falsa ignorada, límite, las tres señales y las decisiones del panel. |
| 2026-12-07 | Plan de trabajo para varios clientes a la vez y cuentas de usuario (email y contraseña con verificación, recuperar contraseña, Google, invitaciones y roles), en 5 etapas. Hoy la plataforma admite varias encuestas simultáneas pero un solo municipio, un solo panel y una contraseña compartida. |
| 2026-12-07 | Decidido: registro abierto. El plan suma la creación de la organización al registrarse y una etapa contra el abuso: anti-robots, límites del plan gratuito y del asistente IA, organizaciones verificadas por Pulso, direcciones reservadas, denuncias y suspensión. |
| 2026-12-07 | Etapa 1 de clientes y cuentas: organizaciones. Cada cliente tiene su configuración (barrios, población, mapa), sus encuestas y su página pública (`/encuestas/dirección`); el panel cambia de organización con un selector y crea nuevas. Lo existente pasa solo a la primera organización. Los contadores se calculan en la base. Probado en local con tres organizaciones: aislamiento de encuestas y configuración (también llamando directo a la API), direcciones reservadas o repetidas, páginas públicas y vista previa. Esquema corrido en Supabase y publicado; verificado en producción el contador calculado en la base y la página por organización. |
| 2026-12-07 | Cambio de decisión: **no habrá registro abierto**. El equipo de Pulso controla todo (organizaciones, encuestas, publicación) y los clientes entran solo por invitación. Se descarta la Etapa 2 bis (controles contra el abuso del registro abierto). |
| 2026-12-07 | Plan de negocios armado como documento (enlace en la sección 8): mercado de Córdoba, competencia, productos y precios tentativos, costos (incluido WhatsApp a USD 0,071 por mensaje de marketing), punto de equilibrio con supuestos y plan de validación de 90 días. Decidido el orden: piloto online en Alta Gracia, después WhatsApp, después territorio. El cliente entrará con acceso de solo lectura. |
| 2026-12-07 | Piloto online: cada respuesta del link público guarda país y provincia de la conexión (de Vercel; nunca la IP ni la ciudad). Las de fuera del país quedan para revisar («Desde fuera del país»); otra provincia no se marca porque los celulares de Córdoba suelen figurar en Buenos Aires. Resultados muestra de dónde llegaron las respuestas. Nueva opción por encuesta, activa en las nuevas: «¿Vivís en …?» al empezar; quien dice que no termina con un agradecimiento y no se envía nada. Probado en local. Requiere correr otra vez `supabase/esquema.sql` (columna `zona`). |
| 2026-12-07 | Rediseño de la encuesta que ve el vecino, con el mismo lenguaje de la pantalla final: el nombre de la encuesta en letra grande, los datos reales en letra mono chica (sin pastillitas), las preguntas sin tarjetas y separadas por una línea, opciones más grandes y una sola barra de vidrio abajo con el botón para seguir. Probado en celular y escritorio, claro y oscuro, y en la vista previa del editor. |
| 2026-12-07 | El panel real ya no muestra números inventados: Resultados y Campo y cuotas se arman con las respuestas de las encuestas de la organización. Se elige la encuesta arriba; las tarjetas aparecen solo si la encuesta tiene la pregunta correspondiente (gestión, imagen, principal problema, servicios, continuidad; barrio, sexo y edad para ponderar y filtrar). Barrios con menos de 10 casos quedan en gris. La evolución compara encuestas de gestión. La ficha avisa cuántas respuestas son de prueba o simuladas y cuántas no se pudieron ponderar. Cuotas: objetivo de la encuesta repartido por población de barrio y edad. Sin encuestas o sin respuestas, un aviso en vez del tablero. El modo demostración sigue igual. Probado en local con 300 respuestas simuladas. |
| 2026-12-07 | Fotos de candidatos en las opciones (preguntas de opción única o múltiple): en el editor, «+ Fotos de candidatos» agrega un círculo para subir la foto de cada opción. El navegador la recorta al cuadrado (un poco hacia arriba, donde suele estar la cara) y la achica a 256 × 256 (unos 2 a 25 KB); se guarda dentro de la encuesta, sin cambios en la base. Se recomienda subir 400 × 400 o más; si es más chica avisa. «Otro», «En blanco», «No sé» y parecidas van sin foto, y el editor avisa si a algún candidato le falta foto, para no favorecer a nadie. El vecino ve la foto en un círculo de 52 px al lado del nombre; Resultados la muestra al lado de cada barra. El servidor solo acepta imágenes chicas embebidas. Probado en local. |
| 2026-12-07 | Etapa 2 de cuentas: cada persona del equipo entra con su email y su contraseña. Cuentas propias en nuestra base (no Supabase Auth): contraseñas con scrypt, rechazo de contraseñas filtradas, sesión firmada que se cierra sola tras 3 días sin uso, límite de intentos, «¿Olvidaste tu contraseña?» y links de un solo uso por correo (Resend; sin configurar, el panel muestra el link para copiarlo). «Mi cuenta» en el panel con nombre, cambiar contraseña y equipo de Pulso. La contraseña del equipo sigue funcionando hasta borrar `ADMIN_PASSWORD`. Probado en local: alta, link usado dos veces, contraseña filtrada y corta, recuperar, cambiar contraseña cerrando la otra sesión y bloqueo tras 5 intentos. Requiere correr `supabase/esquema.sql`. |
| 2026-12-07 | Logo y color por organización, en Configuración → Organización (se guardan solos). El logo se achica en el navegador a 480 × 160 como máximo, con transparencia, y se ve arriba en su página pública y en la portada de sus encuestas (en tema oscuro, sobre una placa blanca). El color pinta botones y opciones elegidas tal cual; en textos y bordes se usa una versión ajustada con contraste 4,5:1 sobre fondo claro y oscuro. La vista previa del editor y «Vista del vecino» ya muestran la marca. El panel sigue con la marca de Pulso. Requiere correr `supabase/esquema.sql` (columna `marca`). Probado en local, claro y oscuro. |
| 2026-12-07 | Paleta y cabecera por organización. Hay color principal (botones, enlaces, opciones elegidas) y un secundario opcional (barras de los gráficos públicos y fondo de las tarjetas); sin secundario, los gráficos usan el principal. «Importar de un archivo de marca» lee los códigos #hex y rgb() de un .md, .txt, .css, .json, .svg o PDF con texto, o saca los colores dominantes de una imagen. «Sacar colores del logo» hace lo mismo con el logo. Arma la paleta, propone principal y secundario, y después se cambian tocando un color. Con logo cargado se elige qué va arriba de la página y la portada de la encuesta: solo el logo, logo y nombre, o solo el nombre. Todo va en la misma columna `marca` (jsonb): no hace falta correr SQL. Probado en local en tema claro y oscuro. |
| 2026-12-07 | Portada personalizable de la página pública (etapa A), en Configuración → «Página pública», con vista previa en vivo para compu y celular. Trae cuatro estilos prearmados: Institucional (mapa de barrios), Campaña (degradado y letra grande), Editorial (serifa) y Mínimo. Fondo a elegir: liso, degradado de marca (principal → secundario, fundido con la página) o el mapa de barrios en líneas finas, con trama de puntos si no hay formas. Cuatro tipografías de títulos de Google Fonts, que se cargan solo si se eligen. Título y bajada propios. Encuesta abierta destacada en la portada con contador de respuestas. Efectos opcionales: aparición suave al bajar y fondo con parallax, que se apagan si el visitante pide menos movimiento. Todo va en `marca.portada` (jsonb): no hace falta correr SQL. Pendiente para la etapa B: foto de portada en Supabase Storage, «Quiénes somos» y redes. Probado en local en tema claro, oscuro y celular. |

## 12. Próximo paso
1. Entrar a https://www.pulso.uno/admin con la contraseña del equipo: la primera vez se cargan las encuestas de ejemplo en la base (no aparecen en la página pública).
2. Abrir el panel una vez para que se cree la organización con lo existente; revisar en Configuración su nombre y su dirección pública.
3. Configurar Alta Gracia, publicar una encuesta real (con «¿Vivís en Alta Gracia?» activado) y probarla desde varios celulares; mirar en Resultados de qué provincias llegan las respuestas.
4. Cuentas (Etapa 2): correr `supabase/esquema.sql`, entrar con la contraseña del equipo y en «Crear mi cuenta» crear la tuya (sin Resend, el link aparece en pantalla para copiarlo). Después configurar Resend y, cuando todos tengan cuenta, borrar `ADMIN_PASSWORD` de Vercel. Luego, Etapa 4: definir qué ve el cliente (propuesta: solo resultados y avance de sus encuestas) e invitaciones con roles.
5. Revisar los textos de la landing (servicios, canales de campo) y mostrar el prototipo a potenciales clientes (un municipio y una consultora) y cargar el feedback en la tabla de la Fase 1.
