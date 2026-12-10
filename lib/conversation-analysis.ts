// "Analizar con Claude" de la solapa Conversaciones. Solo server.
//
// Lee el texto de los chats del período (intranet_crm_messages, completando antes
// lo que falte de Kommo: lib/crm-message-sync.ts) y lo interpreta en dos pasos,
// porque un mes de Arteplac son ~660 conversaciones y ~13.000 mensajes:
// 1. Lectura por tandas (en paralelo): de cada tanda, los patrones y casos con
//    las conversaciones donde aparecen y citas textuales.
// 2. Síntesis: junta los hallazgos de todas las tandas en un informe
//    (ConversationReport de lib/conversation-report.ts).
// El criterio del cliente (se edita en la solapa) y el foco de la corrida van en
// los dos pasos. Se guarda en intranet_conversation_analyses.
import Anthropic from "@anthropic-ai/sdk";
import {
  addUsage,
  emptyTokens,
  recordUsage,
  type TokenCounts,
} from "./agent/usage";
import { aiChoice } from "./ai-config";
import {
  CHANNELS,
  type ChannelId,
  channelLabel,
  channelOf,
  PREFILLED_HINT,
  prefilledChannel,
} from "./conversation-channels";
import {
  type ConversationFilters,
  filterConversations,
} from "./conversation-filters";
import {
  type ConversationAnalysis,
  type ConversationAnalysisSummary,
  type ConversationPattern,
  type ConversationReport,
  PATTERN_CATEGORIES,
} from "./conversation-report";
import { type Conversation, getConversations } from "./crm-conversations";
import { syncKommoMessages } from "./crm-message-sync";
import { getCrmSecrets } from "./crm-sync";
import type { Client } from "./data";
import type { Period } from "./period";
import { createClient, isMissingTable } from "./supabase/server";

export class ConversationAnalysisError extends Error {}

export type ConversationStep =
  "lista" | "kommo" | "lectura" | "sintesis" | "guardar";

export type ConversationProgress = {
  step: (step: ConversationStep, detail?: string) => void;
};

// Tiempo para completar de Kommo lo que falte del período. La ruta tiene 300 s y
// la lectura de Claude lleva hasta ~3 min: si no alcanza, se corta ahí y se pide
// volver a analizar (lo traído queda guardado), en vez de analizar a medias.
const SYNC_BUDGET_MS = 100_000;
// Tamaño de cada tanda (caracteres; ~3,5 por token en español) y tandas a la vez.
const BATCH_CHARS = 110_000;
const PARALLEL = 8;
// Una conversación muy larga se recorta en el medio (se avisa en el texto).
const CONVERSATION_CHARS = 14_000;
const HEAD_CHARS = 4_000;

const PAGE = 1000;

// ---------- Mensajes guardados ----------

type MessageRow = {
  talk_id: number;
  lead_id: string | null;
  incoming: boolean;
  kind: string;
  author: string | null;
  author_type: string | null;
  text: string;
  at: string;
};

async function readMessages(clientId: string, period: Period) {
  const supabase = await createClient();
  const query = () =>
    supabase
      .from("intranet_crm_messages")
      .select(
        "talk_id, lead_id, incoming, kind, author, author_type, text, at",
        { count: "exact" },
      )
      .eq("client_id", clientId)
      .gte("at", `${period.since}T00:00:00-03:00`)
      .lte("at", `${period.until}T23:59:59.999-03:00`)
      .order("at")
      .order("message_id");
  const first = await query()
    .range(0, PAGE - 1)
    .returns<MessageRow[]>();
  if (first.error) {
    if (isMissingTable(first.error))
      throw new ConversationAnalysisError(
        "Falta correr docs/sql/2026-12-10-conversaciones.sql en Supabase.",
      );
    throw first.error;
  }
  const rows = [...(first.data ?? [])];
  const starts: number[] = [];
  for (let s = PAGE; s < (first.count ?? 0); s += PAGE) starts.push(s);
  for (let i = 0; i < starts.length; i += 8) {
    const pages = await Promise.all(
      starts.slice(i, i + 8).map((s) =>
        query()
          .range(s, s + PAGE - 1)
          .returns<MessageRow[]>(),
      ),
    );
    for (const p of pages) {
      if (p.error) throw p.error;
      rows.push(...(p.data ?? []));
    }
  }
  return rows;
}

// Etapas de chats que no son de clientes: no cuentan en los canales.
const INTERNAL_STAGE = /equipo interno|proveedor/i;

// Canal precargado de cada conversación: el primer mensaje del cliente con un
// texto de los links (web, perfiles). Se busca en todo lo guardado (90 días), no
// solo en el período: una charla de diciembre puede haber arrancado en noviembre.
async function readPrefilled(clientId: string) {
  const supabase = await createClient();
  const found = new Map<string, ChannelId>();
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from("intranet_crm_messages")
      .select("talk_id, lead_id, text")
      .eq("client_id", clientId)
      .eq("incoming", true)
      .ilike("text", PREFILLED_HINT)
      .order("at")
      .order("message_id")
      .range(from, from + PAGE - 1)
      .returns<
        { talk_id: number; lead_id: string | null; text: string | null }[]
      >();
    if (error) throw error;
    for (const m of data ?? []) {
      const key = m.lead_id ?? `talk:${m.talk_id}`;
      const channel = prefilledChannel(m.text);
      if (channel && !found.has(key)) found.set(key, channel);
    }
    if ((data ?? []).length < PAGE) break;
  }
  return found;
}

// ---------- Texto para Claude ----------

const TZ = "America/Argentina/Buenos_Aires";
const stamp = new Intl.DateTimeFormat("es-AR", {
  timeZone: TZ,
  day: "2-digit",
  month: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

const KIND_TEXT: Record<string, string> = {
  picture: "[imagen]",
  video: "[video]",
  voice: "[audio]",
  audio: "[audio]",
  file: "[archivo]",
  sticker: "[sticker]",
  location: "[ubicación]",
  contact: "[contacto]",
};

function speaker(m: MessageRow) {
  if (m.incoming) return "Cliente";
  // Las respuestas desde la app de WhatsApp llegan como bot "WhatsApp Business": es una persona de la empresa.
  if (m.author_type === "bot" && !/whatsapp/i.test(m.author ?? ""))
    return "Bot";
  return "Empresa";
}

function messageLine(m: MessageRow) {
  const body = [
    m.kind !== "text" ? (KIND_TEXT[m.kind] ?? `[${m.kind}]`) : "",
    m.text.replace(/\s+/g, " ").trim(),
  ]
    .filter(Boolean)
    .join(" ");
  return `[${stamp.format(new Date(m.at))}] ${speaker(m)}: ${body || "[vacío]"}`;
}

function conversationText(
  id: string,
  c: Conversation,
  channel: ChannelId,
  messages: MessageRow[],
) {
  const head = `### ${id} · ${c.name} · Canal: ${channelLabel(channel)} · Responsable: ${c.owner ?? "sin responsable"} · Etapa actual: ${c.stage ?? "sin etapa"}`;
  const lines = messages.map(messageLine);
  let body = lines.join("\n");
  if (body.length > CONVERSATION_CHARS) {
    // Principio y final: cómo arrancó y cómo terminó.
    let start = "";
    let i = 0;
    while (i < lines.length && start.length + lines[i].length < HEAD_CHARS)
      start += `${lines[i++]}\n`;
    let end = "";
    let j = lines.length - 1;
    while (
      j > i &&
      end.length + lines[j].length < CONVERSATION_CHARS - HEAD_CHARS
    )
      end = `${lines[j--]}\n${end}`;
    body = `${start}[… se omiten ${j - i + 1} mensajes del medio …]\n${end.trimEnd()}`;
  }
  return `${head}\n${body}`;
}

// ---------- Claude ----------

const INTRO = `Sos analista comercial senior en Qualita Studio, una agencia de branding y performance de Argentina. Leés las conversaciones de WhatsApp entre un cliente de la agencia (la "Empresa") y sus potenciales compradores (el "Cliente"), sacadas de su CRM (Kommo). Trabajás para el equipo de la agencia, no para la empresa: el objetivo es entender patrones que ayuden a vender más y atender mejor.`;

const FORMAT_NOTES = `- Cada conversación arranca con "### C<n> · nombre · Canal · Responsable · Etapa actual". El canal lo calcula el sistema por el mensaje precargado del link (formulario web, perfil de Instagram, perfil de Facebook) o el origen del chat; sin precargado es WhatsApp directo. Usá el id C<n> tal cual para referirte a ella.
- "Empresa" es una persona de la empresa (muchas responden desde la app de WhatsApp del teléfono); "Bot" es un bot automático. [audio], [imagen], [archivo] marcan adjuntos: su contenido no lo ves, no lo inventes.
- Una conversación muy larga trae solo el principio y el final, con una marca de mensajes omitidos.
- Solo ves los mensajes del período analizado: una charla puede haber empezado antes.`;

const RULES = `- Basate solo en lo que está escrito. Si algo es una hipótesis, decilo.
- Las citas son textuales, cortas (hasta 200 caracteres) y del Cliente o de la Empresa; no inventes ni corrijas la ortografía.
- Si recibís el criterio del cliente, es contexto de cómo trabaja esa empresa y qué le importa: usalo para interpretar y para decidir qué es relevante. No lo repitas.
- Si recibís un foco para esta lectura, priorizalo, sin dejar de marcar lo más importante que veas fuera de él.
- Español rioplatense (voseo), directo, sin relleno. Sin markdown salvo **negrita** puntual.`;

const CATEGORY_IDS = PATTERN_CATEGORIES.map((c) => c.id);

const BATCH_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["findings"],
  properties: {
    findings: {
      type: "array",
      description:
        "Patrones que se repiten en esta tanda y casos puntuales que valgan la pena, del más frecuente al menos.",
      items: {
        type: "object",
        additionalProperties: false,
        required: [
          "title",
          "category",
          "description",
          "conversations",
          "quotes",
        ],
        properties: {
          title: { type: "string", description: "Hasta 10 palabras." },
          category: { type: "string", enum: CATEGORY_IDS },
          description: {
            type: "string",
            description:
              "Qué pasa y cómo se ve en las charlas, en 1 a 3 oraciones.",
          },
          conversations: {
            type: "array",
            items: { type: "string" },
            description: "Todos los ids C<n> donde aparece.",
          },
          quotes: {
            type: "array",
            description: "Hasta 3 citas textuales que lo muestren.",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["id", "quote"],
              properties: { id: { type: "string" }, quote: { type: "string" } },
            },
          },
        },
      },
    },
  },
} as const;

// El informe se muestra como tablero: textos cortos y cifras que salen de los ids.
const IDS = { type: "array", items: { type: "string" } } as const;
const REPORT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["headline", "highlights", "breakdowns", "patterns", "caveats"],
  properties: {
    headline: {
      type: "string",
      description:
        "Lo más importante del período en UNA oración de hasta 25 palabras.",
    },
    highlights: {
      type: "array",
      items: { type: "string" },
      description:
        "3 o 4 puntos clave, de hasta 18 palabras cada uno, con la cifra que lo sostiene si la hay. Sin repetir el titular.",
    },
    breakdowns: {
      type: "array",
      description:
        'Solo si el foco o el criterio piden repartir las conversaciones por algo que no sea el canal de llegada (ese reparto ya lo calcula el sistema y se muestra aparte: no lo repitas): hasta 2 repartos. Cada conversación va en un solo segmento y, en lo posible, toda conversación comercial en alguno (las que no, se muestran como "Sin clasificar"). El sistema lo cruza solo por canal: no armes segmentos por canal. Vacío si no se pide.',
      items: {
        type: "object",
        additionalProperties: false,
        required: ["title", "segments"],
        properties: {
          title: {
            type: "string",
            description: 'Hasta 6 palabras, p. ej. "Por dónde llegan".',
          },
          segments: {
            type: "array",
            description:
              "De 2 a 7 segmentos, del más grande al más chico. Incluí los que den 0 si el foco los nombra.",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["label", "conversations"],
              properties: {
                label: { type: "string", description: "Hasta 4 palabras." },
                conversations: {
                  ...IDS,
                  description: "Todos los ids C<n> de ese segmento.",
                },
              },
            },
          },
        },
      },
    },
    patterns: {
      type: "array",
      description:
        "Entre 4 y 10 patrones, del de más peso al de menos (frecuencia e impacto en ventas). Nunca menos de 3.",
      items: {
        type: "object",
        additionalProperties: false,
        required: [
          "title",
          "category",
          "description",
          "conversations",
          "examples",
          "recommendation",
        ],
        properties: {
          title: { type: "string", description: "Hasta 8 palabras." },
          category: { type: "string", enum: CATEGORY_IDS },
          description: {
            type: "string",
            description: "UNA oración de hasta 25 palabras: qué pasa.",
          },
          conversations: {
            ...IDS,
            description:
              "Todos los ids C<n> donde aparece, uniendo los de las tandas que lo vieron.",
          },
          examples: {
            type: "array",
            description: "2 o 3 citas textuales cortas de las tandas.",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["id", "quote"],
              properties: { id: { type: "string" }, quote: { type: "string" } },
            },
          },
          recommendation: {
            type: "string",
            description: "UNA oración de hasta 15 palabras, en imperativo.",
          },
        },
      },
    },
    caveats: {
      type: "string",
      description:
        "Límite de esta lectura en UNA oración (p. ej. muchos audios). Vacío si no hay.",
    },
  },
} as const;

type BatchFinding = {
  title: string;
  category: string;
  description: string;
  conversations: string[];
  quotes: { id: string; quote: string }[];
};

type RawReport = {
  headline: string;
  highlights: string[];
  breakdowns: {
    title: string;
    segments: { label: string; conversations: string[] }[];
  }[];
  patterns: (Omit<ConversationPattern, "count" | "examples" | "keys"> & {
    conversations: string[];
    examples: { id: string; quote: string }[];
  })[];
  caveats: string;
};

// Una síntesis vino una vez con un solo patrón y textos de una letra: se pide de
// nuevo una vez.
const incomplete = (r: RawReport) =>
  r.patterns.length < 3 ||
  r.patterns.some(
    (p) => p.recommendation.trim().length < 8 || !p.conversations.length,
  );

function contextBlocks(
  criterion: string,
  focus: string,
): Anthropic.Beta.Messages.BetaContentBlockParam[] {
  const blocks: Anthropic.Beta.Messages.BetaContentBlockParam[] = [];
  if (criterion.trim())
    blocks.push({
      type: "text",
      text: `Criterio del cliente:\n${criterion.trim()}`,
    });
  if (focus.trim())
    blocks.push({
      type: "text",
      text: `Foco de esta lectura:\n${focus.trim()}`,
    });
  return blocks;
}

async function askClaude<T>(
  system: string,
  content: Anthropic.Beta.Messages.BetaContentBlockParam[],
  schema: Record<string, unknown>,
  effort: "low" | "medium" | "high" | "xhigh",
  model: string,
): Promise<{ value: T; usage: Anthropic.Usage }> {
  const client = new Anthropic();
  const stream = client.beta.messages.stream({
    model,
    max_tokens: 32000,
    system,
    thinking: { type: "adaptive" },
    output_config: { effort, format: { type: "json_schema", schema } },
    // Si el modelo rechaza el pedido, la API lo reintenta con otro (el que corresponda al motivo).
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    messages: [{ role: "user", content }],
  });
  const response = await stream.finalMessage();
  if (response.stop_reason === "refusal")
    throw new ConversationAnalysisError(
      "Claude no quiso analizar estas conversaciones.",
    );
  if (response.stop_reason === "max_tokens")
    throw new ConversationAnalysisError(
      "La respuesta de Claude quedó cortada.",
    );
  const text = response.content.find((b) => b.type === "text");
  if (!text || text.type !== "text")
    throw new ConversationAnalysisError("Claude no devolvió texto.");
  return {
    value: JSON.parse(text.text) as T,
    usage: response.usage as unknown as Anthropic.Usage,
  };
}

// ---------- Análisis ----------

export async function analyzeConversations(
  client: Pick<Client, "id" | "name">,
  period: Period,
  filters: ConversationFilters,
  focus: string,
  user: { id: string },
  progress: ConversationProgress,
): Promise<{ id: string }> {
  const secrets = await getCrmSecrets(client.id);
  if (secrets?.provider !== "kommo" || !secrets.kommo?.url || secrets.demo) {
    throw new ConversationAnalysisError(
      "Este cliente no tiene la Chats API de Kommo.",
    );
  }

  // 1. Qué conversaciones entran.
  progress.step("lista");
  const all = await getConversations(client.id, period);
  if (all === null)
    throw new ConversationAnalysisError(
      "Falta correr docs/sql/2026-10-01-crm-chats.sql en Supabase.",
    );
  const targets = filterConversations(all, filters);
  if (!targets.length)
    throw new ConversationAnalysisError(
      "No hay conversaciones para analizar con ese período y filtro.",
    );

  // 2. Completar de Kommo lo que falte del período.
  progress.step("kommo");
  let pendingTotal = 0;
  const synced = await syncKommoMessages(client.id, secrets.kommo, {
    budgetMs: SYNC_BUDGET_MS,
    from: new Date(`${period.since}T00:00:00-03:00`),
    to: new Date(`${period.until}T23:59:59.999-03:00`),
    onProgress: (done, total) => {
      pendingTotal = total;
      if (total) progress.step("kommo", `${done} de ${total} conversaciones`);
    },
  });
  if (synced.skipped === "missing_table")
    throw new ConversationAnalysisError(
      "Falta correr docs/sql/2026-12-10-conversaciones.sql en Supabase.",
    );
  if (synced.skipped === "no_access")
    throw new ConversationAnalysisError(
      "Kommo no deja leer las conversaciones de este cliente (Chats API).",
    );
  if (!synced.ok)
    throw new ConversationAnalysisError(
      `No se pudieron traer los mensajes de Kommo: ${synced.error}`,
    );
  if (synced.pending) {
    throw new ConversationAnalysisError(
      `Se trajeron de Kommo ${synced.talks} conversaciones y faltan ${Math.max(pendingTotal - synced.talks, 1)}. Volvé a tocar Analizar para seguir: lo ya traído queda guardado.`,
    );
  }

  // 3. Armar el texto.
  const rows = await readMessages(client.id, period);
  const byKey = new Map<string, MessageRow[]>();
  for (const m of rows) {
    const key = m.lead_id ?? `talk:${m.talk_id}`;
    const list = byKey.get(key);
    if (list) list.push(m);
    else byKey.set(key, [m]);
  }
  const withText = targets.filter((c) => byKey.has(c.key));
  if (!withText.length)
    throw new ConversationAnalysisError(
      "Todavía no hay mensajes guardados de estas conversaciones. Probá de nuevo en unos minutos.",
    );

  // Canal de cada una (código, no Claude) y las de etapas excluidas aparte.
  const prefilled = await readPrefilled(client.id);
  const channelOfKey = new Map(
    withText.map((c) => [c.key, channelOf(prefilled.get(c.key), c.origin)]),
  );
  const excludedStages = new Set(secrets.excluded_stages ?? []);
  // Las etapas excluidas del CRM y, aunque no estén elegidas, las de chats internos
  // (Arteplac: "Equipo interno", sin etapas excluidas cargadas).
  const isExcluded = (c: Conversation) =>
    !!c.stage && (excludedStages.has(c.stage) || INTERNAL_STAGE.test(c.stage));

  const idOf = new Map<string, Conversation>();
  const texts = withText.map((c, i) => {
    const id = `C${i + 1}`;
    idOf.set(id, c);
    return conversationText(id, c, channelOfKey.get(c.key)!, byKey.get(c.key)!);
  });
  const messageCount = withText.reduce(
    (n, c) => n + byKey.get(c.key)!.length,
    0,
  );

  const batches: string[][] = [[]];
  let size = 0;
  for (const t of texts) {
    if (size + t.length > BATCH_CHARS && batches.at(-1)!.length) {
      batches.push([]);
      size = 0;
    }
    batches.at(-1)!.push(t);
    size += t.length + 2;
  }

  const criterion = await getConversationCriterion(client.id);
  const ai = await aiChoice("conversaciones");
  let tokens: TokenCounts = emptyTokens();
  const context = contextBlocks(criterion, focus);

  // 4. Lectura por tandas.
  const batchSystem = `${INTRO}

Recibís una tanda de conversaciones de ${client.name}. Otra pasada va a juntar lo que encuentres en todas las tandas, así que acá no hace falta concluir: listá con precisión qué se repite (objeciones, preguntas, motivos por los que no avanzan, cómo se los atiende, oportunidades perdidas) y los casos puntuales llamativos, con todas las conversaciones donde aparece cada cosa. El canal de llegada de cada conversación ya viene en su encabezado (lo calcula el sistema por el mensaje precargado): usalo para cruzar con lo que veas, sin contarlo. Si el foco o el criterio piden repartir las conversaciones por otra cosa, anotá además un hallazgo por cada valor, con todas las conversaciones de esta tanda que le corresponden.

Cómo leer:
${FORMAT_NOTES}

Reglas:
${RULES}`;

  const findings: BatchFinding[][] = new Array(batches.length);
  let done = 0;
  progress.step("lectura", `0 de ${batches.length} tandas`);
  for (let i = 0; i < batches.length; i += PARALLEL) {
    await Promise.all(
      batches.slice(i, i + PARALLEL).map(async (batch, j) => {
        const { value, usage } = await askClaude<{ findings: BatchFinding[] }>(
          batchSystem,
          [
            ...context,
            {
              type: "text",
              text: `Conversaciones (${batch.length}):\n\n${batch.join("\n\n")}`,
            },
          ],
          BATCH_SCHEMA,
          ai.effort ?? "medium",
          ai.model,
        );
        findings[i + j] = value.findings;
        tokens = addUsage(tokens, usage);
        done++;
        progress.step("lectura", `${done} de ${batches.length} tandas`);
      }),
    );
  }

  // 5. Síntesis.
  progress.step("sintesis");
  const count = (pick: (c: Conversation) => string | null) => {
    const m = new Map<string, number>();
    for (const c of withText)
      m.set(pick(c) ?? "(sin dato)", (m.get(pick(c) ?? "(sin dato)") ?? 0) + 1);
    return Object.fromEntries([...m].sort((a, b) => b[1] - a[1]).slice(0, 20));
  };
  const stats = {
    periodo: period.label,
    conversacionesAnalizadas: withText.length,
    mensajes: messageCount,
    esperandoRespuesta: withText.filter((c) => c.waiting).length,
    porResponsable: count((c) => c.owner),
    porEtapaActual: count((c) => c.stage),
    porCanal: count((c) =>
      isExcluded(c)
        ? "Etapa excluida (equipo interno, proveedores)"
        : channelLabel(channelOfKey.get(c.key)!),
    ),
    tandas: batches.length,
  };
  const synthesisSystem = `${INTRO}

Otra pasada ya leyó todas las conversaciones de ${client.name} en ${batches.length} tanda(s) y anotó lo que encontró en cada una. Recibís esos hallazgos (con los ids C<n> de las conversaciones y citas textuales) y estadísticas del período. Juntá lo mismo visto en distintas tandas en un solo patrón (uniendo sus conversaciones), ordenalos por peso y armá el informe para el equipo de la agencia.

Reglas:
- Las frecuencias salen de las listas de conversaciones: no las infles. Sobre ${withText.length} conversaciones analizadas.
- Las citas de examples se copian tal cual de las de las tandas, con su id.
- El informe se muestra como un tablero: respetá los largos de cada campo. Frases cortas y concretas, sin párrafos; el detalle lo dan las cifras y las citas.
${RULES}`;
  const synthesisInput: Anthropic.Beta.Messages.BetaContentBlockParam[] = [
    ...context,
    { type: "text", text: `Estadísticas (JSON):\n${JSON.stringify(stats)}` },
    {
      type: "text",
      text: `Hallazgos por tanda (JSON):\n${JSON.stringify(findings.map((f, n) => ({ tanda: n + 1, hallazgos: f })))}`,
    },
  ];
  let raw: RawReport | null = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    const note: Anthropic.Beta.Messages.BetaContentBlockParam[] = attempt
      ? [
          {
            type: "text",
            text: "La respuesta anterior vino incompleta (pocos patrones o textos vacíos). Completá todos los campos según el esquema.",
          },
        ]
      : [];
    const { value, usage } = await askClaude<RawReport>(
      synthesisSystem,
      [...synthesisInput, ...note],
      REPORT_SCHEMA,
      ai.effort ?? "high",
      ai.model,
    );
    tokens = addUsage(tokens, usage);
    raw = value;
    if (!incomplete(value)) break;
  }
  if (!raw || incomplete(raw)) {
    await recordUsage("conversaciones", user.id, null, ai.model, tokens);
    throw new ConversationAnalysisError(
      "Claude devolvió un informe incompleto dos veces. Probá de nuevo; si se repite, cambiá el modelo en Administración → Gastos.",
    );
  }
  await recordUsage("conversaciones", user.id, null, ai.model, tokens);

  // Los ids C<n> pasan a las claves de la lista (para abrir la conversación).
  const quote = (q: { id: string; quote: string }) => {
    const c = idOf.get(q.id.trim());
    return c ? { key: c.key, name: c.name, quote: q.quote } : null;
  };
  const keysOf = (ids: string[]) => [
    ...new Set(
      ids.map((id) => idOf.get(id.trim())?.key).filter((k): k is string => !!k),
    ),
  ];
  const patterns = raw.patterns.map((p) => {
    const keys = keysOf(p.conversations);
    return {
      title: p.title,
      category: p.category,
      description: p.description,
      recommendation: p.recommendation,
      count: keys.length,
      keys,
      examples: p.examples
        .map(quote)
        .filter((q): q is NonNullable<typeof q> => !!q),
    };
  });

  // Cada conversación, en el primer segmento que la nombra.
  const breakdowns = raw.breakdowns.map((b) => {
    const used = new Set<string>();
    return {
      title: b.title,
      segments: b.segments.map((seg) => {
        const keys = keysOf(seg.conversations).filter((k) => !used.has(k));
        keys.forEach((k) => used.add(k));
        return { label: seg.label, count: keys.length, keys };
      }),
    };
  });

  const counted = withText.filter((c) => !isExcluded(c));
  const excluded = withText.filter(isExcluded);
  const channels = {
    channels: CHANNELS.map((ch) => {
      const mine = counted.filter((c) => channelOfKey.get(c.key) === ch.id);
      return {
        id: ch.id,
        label: ch.label,
        count: mine.length,
        waiting: mine.filter((c) => c.waiting).length,
        keys: mine.map((c) => c.key),
      };
    }),
    excluded: {
      count: excluded.length,
      keys: excluded.map((c) => c.key),
      stages: [...new Set(excluded.map((c) => c.stage!))],
    },
  };

  const report: ConversationReport = {
    summary: raw.headline,
    highlights: raw.highlights,
    channels,
    breakdowns: breakdowns.filter((b) => b.segments.length),
    patterns: patterns.sort((a, b) => b.count - a.count),
    // "Por responsable" y "Qué hacer" se sacaron del tablero (pedido 2026-12-10).
    owners: [],
    waiting: stats.esperandoRespuesta,
    recommendations: [],
    caveats: raw.caveats,
  };

  // 6. Guardar.
  progress.step("guardar");
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("intranet_conversation_analyses")
    .insert({
      client_id: client.id,
      since: period.since,
      until: period.until,
      period_label: period.label,
      filters,
      focus: focus.trim(),
      criterion,
      conversations: targets.length,
      analyzed: withText.length,
      messages: messageCount,
      result: report,
      model: ai.model,
      created_by: user.id,
    })
    .select("id")
    .single<{ id: string }>();
  if (error) {
    if (isMissingTable(error))
      throw new ConversationAnalysisError(
        "Falta correr docs/sql/2026-12-10-conversaciones.sql en Supabase.",
      );
    throw error;
  }
  return { id: data.id };
}

// ---------- Lectura ----------

export async function getConversationCriterion(clientId: string) {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("intranet_conversation_criteria")
    .select("text")
    .eq("client_id", clientId)
    .maybeSingle<{ text: string }>();
  if (error && !isMissingTable(error)) throw error;
  return data?.text ?? "";
}

type AnalysisRow = {
  id: string;
  since: string;
  until: string;
  period_label: string;
  filters: ConversationFilters | null;
  focus: string;
  criterion?: string;
  conversations: number;
  analyzed: number;
  messages: number;
  result?: ConversationReport;
  model: string | null;
  created_by: string | null;
  created_at: string;
};

const SUMMARY_COLUMNS =
  "id, since, until, period_label, filters, focus, conversations, analyzed, messages, model, created_by, created_at";

const toSummary = (r: AnalysisRow): ConversationAnalysisSummary => ({
  id: r.id,
  since: r.since,
  until: r.until,
  periodLabel: r.period_label,
  filters: r.filters ?? {},
  focus: r.focus,
  conversations: r.conversations,
  analyzed: r.analyzed,
  messages: r.messages,
  model: r.model,
  createdBy: r.created_by,
  createdAt: r.created_at,
});

// Los análisis del cliente, el más nuevo primero. [] si falta la tabla.
export async function listConversationAnalyses(
  clientId: string,
): Promise<ConversationAnalysisSummary[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("intranet_conversation_analyses")
    .select(SUMMARY_COLUMNS)
    .eq("client_id", clientId)
    .order("created_at", { ascending: false })
    .limit(30)
    .returns<AnalysisRow[]>();
  if (error) {
    if (isMissingTable(error)) return [];
    throw error;
  }
  return (data ?? []).map(toSummary);
}

export async function getConversationAnalysis(
  clientId: string,
  id: string,
): Promise<ConversationAnalysis | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("intranet_conversation_analyses")
    .select(`${SUMMARY_COLUMNS}, criterion, result`)
    .eq("client_id", clientId)
    .eq("id", id)
    .maybeSingle<AnalysisRow>();
  if (error) {
    if (isMissingTable(error)) return null;
    throw error;
  }
  if (!data?.result) return null;
  return {
    ...toSummary(data),
    criterion: data.criterion ?? "",
    result: data.result,
  };
}
