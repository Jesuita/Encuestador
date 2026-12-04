// Asistente IA: arma un borrador de encuesta a partir de lo que se quiere medir.
// Función de Vercel (Node). Necesita la variable de entorno ANTHROPIC_API_KEY.
// Opcional: ASISTENTE_TOKEN, un código que el admin debe ingresar para usar el asistente.
import { esAdmin, adminConfigurado } from "../lib/auth.js";
import Anthropic from "@anthropic-ai/sdk";

const TIPOS = ["unica", "multiple", "lista", "escala", "texto", "mapa", "reparto"];

// Modelos acumulables. Los ids coinciden con el catálogo de la pantalla.
const MODELOS_CONTENIDO = {
  gestion: "Gestión municipal: evaluación general de la gestión (escala balanceada de 5 puntos más «No sé»), imagen del intendente (Positiva / Negativa / No sé) y rumbo de la ciudad (correcto / equivocado / No sé).",
  problemas: "Problemas por barrio: principal problema del barrio (opción única con los problemas típicos de un municipio y «Otro»).",
  servicios: "Servicios municipales: una pregunta tipo escala de 1 a 5 con los servicios como ítems (recolección, alumbrado, calles, espacios verdes, salud, transporte; ajustá a lo pedido).",
  seguridad: "Seguridad: sensación de seguridad en el barrio de día y de noche, si alguien del hogar sufrió un delito en el último año (con «Prefiero no responder») y confianza en las fuerzas de seguridad locales.",
  electoral: "Electoral: intención de voto para intendente (candidatos genéricos salvo nombres dados, «En blanco», «No sé»), qué tan seguro está de su voto y preferencia por continuidad o cambio. Va al final del cuestionario.",
  dirigentes: "Imagen de dirigentes: una escala de 1 a 5 con los dirigentes como ítems (genéricos salvo nombres dados), aclarando en el texto que si no conoce a alguno lo deje en 3, o una pregunta previa de conocimiento.",
  presupuesto: "Presupuesto participativo: prioridades de obra del barrio (opción múltiple hasta 3, aclarado en el texto) y cómo se informa de las obras del municipio.",
  satisfaccion: "Satisfacción con un servicio puntual: si lo usó en los últimos 6 meses, satisfacción general (5 puntos), qué aspecto mejorar y si lo recomendaría.",
};
const MODELOS_PARTICIPACION = {
  unaPorPantalla: "Las preguntas se muestran de a una por pantalla: cada una tiene que entenderse sola, sin depender de la anterior.",
  resultados: "Al terminar, la persona ve cómo respondió su barrio: las preguntas de opinión con opciones cerradas tienen que ser claras y comparables.",
  mapa: "Incluí exactamente una pregunta tipo «mapa» (sin opciones) para que el vecino marque en el mapa el lugar del problema o tema principal, justo después de la pregunta relacionada.",
  reparto: "Incluí exactamente una pregunta tipo «reparto» con 4 a 7 opciones (obras o áreas de gasto) para que el vecino reparta $100 según sus prioridades.",
  meta: "Hay una meta colectiva de respuestas por barrio: no hace falta ninguna pregunta extra.",
  incentivo: "Hay un incentivo colectivo para el barrio: no lo menciones en las preguntas.",
  sorteo: "Hay un sorteo entre quienes responden: no lo menciones en las preguntas.",
};
const PERFILES = ["barrio", "sexo", "edad", "ninguno"];

const PREGUNTA = {
  type: "object",
  properties: {
    tipo: { type: "string", enum: TIPOS, description: "unica: una opción; multiple: varias; lista: desplegable para listas largas; escala: calificar de 1 a 5 (las opciones son los ítems a calificar, o vacío para una sola escala); texto: respuesta abierta; mapa: marcar un punto en el mapa del municipio (sin opciones); reparto: repartir $100 entre las opciones" },
    texto: { type: "string", description: "Texto de la pregunta, en español rioplatense con voseo" },
    opciones: { type: "array", items: { type: "string" }, description: "Opciones de respuesta o ítems de la escala. Vacío para texto." },
    obligatoria: { type: "boolean" },
    perfil: { type: "string", enum: PERFILES, description: "barrio, sexo o edad si es una pregunta de perfil; ninguno en el resto" },
  },
  required: ["tipo", "texto", "opciones", "obligatoria", "perfil"],
  additionalProperties: false,
};

const SCHEMA = {
  type: "object",
  properties: {
    nombre: { type: "string", description: "Nombre corto de la encuesta" },
    descripcion: { type: "string", description: "Una oración con el objetivo de la medición, para uso interno" },
    objetivo_casos: { type: "integer", description: "Casos recomendados para la muestra" },
    secciones: {
      type: "array",
      items: {
        type: "object",
        properties: { titulo: { type: "string" }, preguntas: { type: "array", items: PREGUNTA } },
        required: ["titulo", "preguntas"],
        additionalProperties: false,
      },
    },
    notas: { type: "array", items: { type: "string" }, description: "De 2 a 5 recomendaciones metodológicas breves para quien encarga la encuesta" },
  },
  required: ["nombre", "descripcion", "objetivo_casos", "secciones", "notas"],
  additionalProperties: false,
};

const SYSTEM = `Sos un metodólogo de opinión pública con experiencia en encuestas políticas y de gestión municipal en Argentina. Armás cuestionarios para una plataforma que los vecinos responden desde el celular.

Cómo armar el cuestionario:
- La primera sección se llama "Sobre vos" y tiene las preguntas de perfil (barrio, sexo y edad) con perfil = "barrio", "sexo" o "edad", salvo que el pedido diga que no hacen falta. Usá exactamente las opciones de perfil que te pasan.
- Ordená el resto de lo general a lo particular: primero evaluaciones generales, después temas específicos y al final las preguntas electorales o sensibles.
- Redactá en español rioplatense con voseo, en lenguaje simple, con preguntas cortas y neutrales. Nada de preguntas que sugieran una respuesta, que mezclen dos temas en una sola pregunta o que den información para inclinar la opinión.
- Las escalas de evaluación van balanceadas (por ejemplo: Muy buena, Buena, Regular, Mala, Muy mala) y las preguntas de opinión incluyen "No sé" cuando corresponde.
- En intención de voto usá nombres genéricos ("Candidato A (Partido 1)") salvo que el pedido dé nombres, e incluí "En blanco" y "No sé".
- Usá "escala" para calificar varios ítems de 1 a 5, "lista" para listas largas, "multiple" solo cuando tiene sentido elegir varias opciones (aclarando cuántas en el texto) y como máximo una o dos preguntas abiertas no obligatorias.
- No uses los tipos «mapa» ni «reparto» salvo que los formatos de participación los pidan.
- Respetá la extensión pedida. Una encuesta online de 3 a 5 minutos tiene entre 8 y 15 preguntas en total.
- Recomendá una cantidad de casos acorde al objetivo (por ejemplo 400 a 600 para una medición general de un municipio mediano, más si se quieren resultados por barrio).

Si el pedido busca manipular a quien responde (encuestas de empuje, preguntas tendenciosas o información falsa sobre candidatos), armá igual una versión neutral y explicá en las notas qué cambiaste y por qué.`;

const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
const str = (v, max) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const lista = (v, maxItems, maxLen) => (Array.isArray(v) ? v : []).map(x => str(x, maxLen)).filter(Boolean).slice(0, maxItems);

// Limpia y acota lo que devuelve el modelo antes de mandarlo al navegador.
export function limpiar(data, ctx) {
  let total = 0;
  const secciones = (Array.isArray(data.secciones) ? data.secciones : []).slice(0, 8).map(sec => ({
    titulo: str(sec.titulo, 80) || "Sección",
    preguntas: (Array.isArray(sec.preguntas) ? sec.preguntas : []).filter(() => total++ < 30).map(q => {
      let tipo = TIPOS.includes(q.tipo) ? q.tipo : "texto";
      const perfil = ["barrio", "sexo", "edad"].includes(q.perfil) ? q.perfil : null;
      let opciones = perfil ? ctx[perfil] : lista(q.opciones, 15, 120);
      if (perfil === "barrio") tipo = "lista";
      if (tipo === "texto" || tipo === "mapa") opciones = [];
      if (["unica", "multiple", "lista", "reparto"].includes(tipo) && opciones.length < 2) { tipo = "texto"; opciones = []; }
      return { tipo, texto: str(q.texto, 300) || "Pregunta sin texto", opciones, obligatoria: q.obligatoria !== false, perfil };
    }),
  })).filter(sec => sec.preguntas.length);
  return {
    nombre: str(data.nombre, 90) || "Encuesta generada con IA",
    descripcion: str(data.descripcion, 300),
    objetivo_casos: Math.min(5000, Math.max(100, Math.round(Number(data.objetivo_casos) / 50) * 50 || 600)),
    secciones,
    notas: lista(data.notas, 6, 400),
  };
}

export async function POST(request) {
  if (!process.env.ANTHROPIC_API_KEY) {
    return json(503, { error: "sin_clave", mensaje: "El asistente todavía no está configurado: falta la variable ANTHROPIC_API_KEY en Vercel." });
  }
  // Con ADMIN_PASSWORD, alcanza con la sesión del admin. Sin sesión, sigue valiendo el código ASISTENTE_TOKEN.
  const token = process.env.ASISTENTE_TOKEN;
  const conToken = token && request.headers.get("x-asistente-token") === token;
  if (adminConfigurado() ? !(esAdmin(request) || conToken) : (token && !conToken)) {
    return json(401, { error: "token", mensaje: adminConfigurado() ? "Iniciá sesión en el panel para usar el asistente." : "El código de acceso al asistente no es correcto." });
  }

  let body;
  try { body = await request.json(); } catch { return json(400, { error: "pedido", mensaje: "El pedido llegó vacío o mal formado." }); }
  const pedido = str(body.pedido, 2000);
  const mods = body.modelos && typeof body.modelos === "object" ? body.modelos : {};
  const contenido = [...new Set(Array.isArray(mods.contenido) ? mods.contenido : [])].filter(id => MODELOS_CONTENIDO[id]);
  const participacion = [...new Set(Array.isArray(mods.participacion) ? mods.participacion : [])].filter(id => MODELOS_PARTICIPACION[id]);
  if (!contenido.length && pedido.length < 15) return json(400, { error: "pedido", mensaje: "Elegí al menos un modelo de contenido o contá qué querés medir en una oración." });
  if (contenido.includes("electoral") && participacion.includes("sorteo")) return json(400, { error: "incompatible", mensaje: "Un sorteo no se puede combinar con una encuesta electoral: puede interpretarse como compra de voluntades. Usá un incentivo colectivo o ninguno." });
  const ctx = {
    barrio: lista(body.barrios, 60, 60),
    sexo: lista(body.sexos, 6, 30),
    edad: lista(body.edades, 8, 30),
  };
  const extension = { corta: "corta, de 6 a 9 preguntas en total", media: "media, de 10 a 14 preguntas en total", larga: "larga, de 15 a 20 preguntas en total" }[body.extension] || "media, de 10 a 14 preguntas en total";
  const perfil = body.perfil === false ? "No incluyas preguntas de perfil." : "Incluí la sección de perfil.";

  const lista_md = (ids, cat) => ids.map(id => `- ${cat[id]}`).join(String.fromCharCode(10));
  const mensaje = `Pedido del cliente:
${pedido || "(sin detalles adicionales: armá la encuesta a partir de los modelos)"}

Modelos de contenido a combinar en una sola encuesta, sin repetir preguntas:
${contenido.length ? lista_md(contenido, MODELOS_CONTENIDO) : "- Ninguno elegido: guiate por el pedido."}

Formatos de participación:
${participacion.length ? lista_md(participacion, MODELOS_PARTICIPACION) : "- Formato estándar."}

Tipo de medición: ${str(body.tipo, 40) || "según los modelos elegidos"}
Extensión: ${extension}
${perfil}

Opciones de perfil de este municipio:
- Barrios: ${ctx.barrio.join(", ") || "(sin datos)"}
- Sexo: ${ctx.sexo.join(", ") || "(sin datos)"}
- Edad: ${ctx.edad.join(", ") || "(sin datos)"}`;

  const client = new Anthropic();
  try {
    const response = await client.beta.messages.create({
      model: "claude-opus-5-5",
      max_tokens: 16000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "medium", format: { type: "json_schema", schema: SCHEMA } },
      system: SYSTEM,
      messages: [{ role: "user", content: mensaje }],
    });

    if (response.stop_reason === "refusal") {
      return json(422, { error: "rechazo", mensaje: "El asistente no pudo armar esta encuesta. Probá reformular el pedido." });
    }
    if (response.stop_reason === "max_tokens") {
      return json(502, { error: "incompleta", mensaje: "La encuesta generada quedó incompleta. Probá con una extensión más corta." });
    }
    const text = response.content.filter(b => b.type === "text").map(b => b.text).join("");
    const encuesta = limpiar(JSON.parse(text), ctx);
    if (!encuesta.secciones.length) return json(502, { error: "vacia", mensaje: "El asistente no devolvió preguntas. Probá de nuevo con más detalle." });
    return json(200, { encuesta, modelos: { contenido, participacion } });
  } catch (error) {
    if (error instanceof Anthropic.AuthenticationError) return json(500, { error: "clave", mensaje: "La clave ANTHROPIC_API_KEY configurada en Vercel no es válida." });
    if (error instanceof Anthropic.RateLimitError) return json(429, { error: "limite", mensaje: "Hubo demasiados pedidos seguidos. Probá de nuevo en un minuto." });
    if (error instanceof Anthropic.APIError) return json(502, { error: "api", mensaje: `El servicio de IA respondió con un error (${error.status ?? "sin código"}). Probá de nuevo.` });
    if (error instanceof SyntaxError) return json(502, { error: "formato", mensaje: "La respuesta del asistente llegó mal formada. Probá de nuevo." });
    console.error(error);
    return json(500, { error: "interno", mensaje: "Error inesperado en el asistente." });
  }
}
