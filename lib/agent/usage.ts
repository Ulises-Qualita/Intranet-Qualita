// Consumo de IA de la intranet: cuánto salió cada uso y quién lo hizo, separado
// por tipo (el agente, los reportes, los análisis de campañas).
//
// El costo se estima acá a partir de los tokens que devuelve la API. NO es la
// factura de Anthropic: no contempla descuentos, batch ni el resto del consumo de
// la organización. Sirve para saber qué gasta la intranet y quién la usa.
import type Anthropic from "@anthropic-ai/sdk";
import { createClient, isMissingTable } from "../supabase/server";
import { type KindTotals, type UsageHistory, type UsageKind, type UsageMonth, type UserTotals, USAGE_KINDS } from "./usage-kinds";

export { USAGE_KINDS };
export type { KindTotals, UsageHistory, UsageKind, UsageMonth, UserTotals };

// Sin la columna kind: 42703 si responde Postgres, PGRST204 si PostgREST no la tiene en su cache.
const missingColumn = (error: { code?: string } | null) => error?.code === "42703" || error?.code === "PGRST204";

// Dólares por millón de tokens, como los publica Anthropic. La entrada cacheada
// no se cobra igual: escribir en el cache cuesta ~1,25x un token de entrada y
// leerlo ~0,1x (o lo que diga cacheRead), así que se calculan aparte.
const PRICES: Record<string, { input: number; output: number; cacheRead?: number }> = {
  "claude-opus-5-6": { input: 4, output: 20, cacheRead: 0.2 },
  "claude-opus-5-5": { input: 4, output: 20, cacheRead: 0.2 },
  "claude-opus-5": { input: 5, output: 25 },
  "claude-opus-4-8": { input: 5, output: 25 },
  "claude-opus-4-7": { input: 5, output: 25 },
  "claude-opus-4-6": { input: 5, output: 25 },
  "claude-sonnet-5-5": { input: 2, output: 10 },
  "claude-sonnet-5": { input: 2, output: 10 },
  "claude-sonnet-4-6": { input: 3, output: 15 },
  "claude-haiku-4-5": { input: 1, output: 5 },
  "claude-fable-5-1": { input: 10, output: 50 },
  "claude-fable-5": { input: 10, output: 50 },
};

const CACHE_WRITE_RATE = 1.25;
// La escritura con TTL de 1 hora cuesta 2x (la de 5 minutos, 1,25x).
const CACHE_WRITE_1H_RATE = 2;
const CACHE_READ_RATE = 0.1;
const FALLBACK = PRICES["claude-opus-5"];

export type TokenCounts = {
  input: number;
  output: number;
  cacheCreation: number;
  // Parte de cacheCreation escrita con TTL de 1 hora (se cobra más).
  cacheCreation1h: number;
  cacheRead: number;
};

export const emptyTokens = (): TokenCounts => ({ input: 0, output: 0, cacheCreation: 0, cacheCreation1h: 0, cacheRead: 0 });

// Suma el uso de un turno al acumulado. Una consulta puede dar varias vueltas al
// modelo (una por tanda de herramientas) y cada una se factura por separado.
export function addUsage(total: TokenCounts, usage: Anthropic.Usage): TokenCounts {
  return {
    input: total.input + usage.input_tokens,
    output: total.output + usage.output_tokens,
    cacheCreation: total.cacheCreation + (usage.cache_creation_input_tokens ?? 0),
    cacheCreation1h: total.cacheCreation1h + (usage.cache_creation?.ephemeral_1h_input_tokens ?? 0),
    cacheRead: total.cacheRead + (usage.cache_read_input_tokens ?? 0),
  };
}

export function costOf(model: string, tokens: TokenCounts): number {
  const price = PRICES[model];
  // Un modelo sin precio en la tabla se cobra al del modelo por defecto: es
  // preferible a contarlo como gratis y que el panel muestre de menos.
  if (!price) console.warn(`[agente] sin precio para "${model}", se estima con el de claude-opus-5`);
  const { input, output, cacheRead = input * CACHE_READ_RATE } = price ?? FALLBACK;

  return (
    (tokens.input * input +
      (tokens.cacheCreation - tokens.cacheCreation1h) * input * CACHE_WRITE_RATE +
      tokens.cacheCreation1h * input * CACHE_WRITE_1H_RATE +
      tokens.cacheRead * cacheRead +
      tokens.output * output) /
    1_000_000
  );
}

// Una fila por uso. Se escribe con la sesión del usuario, así que la RLS
// garantiza que nadie registre consumo a nombre de otro.
export async function recordUsage(
  kind: UsageKind,
  userId: string,
  threadId: string | null,
  model: string,
  tokens: TokenCounts,
  // Qué esbirro respondió (solo kind = "esbirro"), para el gasto por robot.
  esbirro?: string,
) {
  const supabase = await createClient();
  const row: Record<string, unknown> = {
    kind,
    ...(esbirro ? { esbirro } : {}),
    user_id: userId,
    thread_id: threadId,
    model,
    input_tokens: tokens.input,
    output_tokens: tokens.output,
    cache_creation_tokens: tokens.cacheCreation,
    cache_read_tokens: tokens.cacheRead,
    cost_usd: costOf(model, tokens),
  };
  let { error } = await supabase.from("intranet_agent_usage").insert(row);
  // Mientras no se corra el SQL de esbirro (2026-12-18-uso-por-esbirro.sql), sin él;
  // y si tampoco está el de kind, sin el tipo (cuenta como agente).
  if (missingColumn(error) && "esbirro" in row) {
    delete row.esbirro;
    ({ error } = await supabase.from("intranet_agent_usage").insert(row));
  }
  if (missingColumn(error)) {
    delete row.kind;
    ({ error } = await supabase.from("intranet_agent_usage").insert(row));
  }
  // El registro de consumo no puede tumbar una respuesta ya entregada.
  if (error && !isMissingTable(error)) console.error("[agente] recordUsage", error);
}

// ---------- Lectura para el panel de administración ----------

export type UsageTotals = {
  usos: number;
  costUsd: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
};

export type UsageByUser = UsageTotals & { userId: string; ultima: string };

export type UsageSection = { kind: UsageKind; total: UsageTotals; porUsuario: UsageByUser[] };

export type AiUsage = {
  dias: number;
  desde: string;
  total: UsageTotals;
  // Una por tipo, en el orden de USAGE_KINDS (también las vacías).
  secciones: UsageSection[];
  // La tabla todavía no existe (falta correr el SQL): la vista lo dice en vez de
  // mostrar un cero que parecería "nadie lo usó".
  sinTabla: boolean;
  // Falta la columna kind: todo figura como agente hasta correr el SQL.
  sinTipo: boolean;
};

type UsageRow = {
  kind?: string;
  user_id: string;
  input_tokens: number;
  output_tokens: number;
  cache_read_tokens: number;
  cost_usd: string | number;
  created_at: string;
};

const sumInto = (target: UsageTotals, row: UsageRow) => {
  target.usos += 1;
  target.costUsd += Number(row.cost_usd);
  target.inputTokens += row.input_tokens;
  target.outputTokens += row.output_tokens;
  target.cacheReadTokens += row.cache_read_tokens;
};

const zero = (): UsageTotals => ({ usos: 0, costUsd: 0, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 });

const COLUMNS = "user_id, input_tokens, output_tokens, cache_read_tokens, cost_usd, created_at";

// Consumo del período, por tipo y por usuario. Se agrupa en JS y no en SQL: es
// una fila por uso de un equipo interno, no un volumen que justifique una vista.
export async function getAiUsage(days = 30): Promise<AiUsage> {
  const desde = new Date(Date.now() - days * 86_400_000).toISOString();
  const supabase = await createClient();
  const read = (columns: string) =>
    supabase
      .from("intranet_agent_usage")
      .select(columns)
      .gte("created_at", desde)
      .order("created_at", { ascending: false })
      .returns<UsageRow[]>();

  let { data, error } = await read(`kind, ${COLUMNS}`);
  const sinTipo = missingColumn(error);
  if (sinTipo) ({ data, error } = await read(COLUMNS));

  const empty: AiUsage = {
    dias: days,
    desde,
    total: zero(),
    secciones: USAGE_KINDS.map(({ kind }) => ({ kind, total: zero(), porUsuario: [] })),
    sinTabla: false,
    sinTipo,
  };
  if (error) {
    if (isMissingTable(error)) return { ...empty, sinTabla: true };
    throw error;
  }

  const total = zero();
  const byKind = new Map<UsageKind, { total: UsageTotals; users: Map<string, UsageByUser> }>(
    USAGE_KINDS.map(({ kind }) => [kind, { total: zero(), users: new Map() }]),
  );

  for (const row of data ?? []) {
    sumInto(total, row);
    const section = byKind.get((row.kind ?? "agente") as UsageKind) ?? byKind.get("agente")!;
    sumInto(section.total, row);
    // Las filas vienen de la más nueva a la más vieja, así que la primera de cada
    // usuario es su último uso.
    const user = section.users.get(row.user_id) ?? { ...zero(), userId: row.user_id, ultima: row.created_at };
    sumInto(user, row);
    section.users.set(row.user_id, user);
  }

  return {
    ...empty,
    total,
    secciones: USAGE_KINDS.map(({ kind }) => {
      const section = byKind.get(kind)!;
      return { kind, total: section.total, porUsuario: [...section.users.values()].sort((a, b) => b.costUsd - a.costUsd) };
    }),
  };
}

// ---------- Historial por mes (Administración → Gastos) ----------

const zeroKind = (): KindTotals => ({ costUsd: 0, usos: 0 });
const arMonth = (iso: string) => new Date(Date.parse(iso) - 3 * 3_600_000).toISOString().slice(0, 7);

// Los últimos `months` meses calendario (el actual incluido), en hora argentina.
export function lastMonths(months: number, now = new Date()): string[] {
  const [y, m] = arMonth(now.toISOString()).split("-").map(Number);
  return Array.from({ length: months }, (_, i) => {
    const d = new Date(Date.UTC(y, m - 1 - (months - 1 - i), 1));
    return d.toISOString().slice(0, 7);
  });
}

// Agrupa filas de consumo por mes, tipo y usuario. Puro (lo prueba el unitario).
export function groupUsageByMonth(
  rows: { kind?: string | null; esbirro?: string | null; user_id: string; cost_usd: string | number; created_at: string }[],
  months: string[],
): UsageHistory {
  const byMonth = new Map<string, Omit<UsageMonth, "usersByKind"> & { users: Map<string, UserTotals> }>(
    months.map((month) => [
      month,
      {
        month,
        total: zeroKind(),
        byKind: Object.fromEntries(USAGE_KINDS.map(({ kind }) => [kind, zeroKind()])) as Record<UsageKind, KindTotals>,
        byEsbirro: {},
        users: new Map(),
      },
    ]),
  );
  const total = zeroKind();
  for (const row of rows) {
    const m = byMonth.get(arMonth(row.created_at));
    if (!m) continue;
    const cost = Number(row.cost_usd) || 0;
    const kind = (USAGE_KINDS.some((k) => k.kind === row.kind) ? row.kind : "agente") as UsageKind;
    for (const t of [total, m.total, m.byKind[kind]]) {
      t.costUsd += cost;
      t.usos += 1;
    }
    if (kind === "esbirro") {
      // Sin esbirro: pedidos de antes de guardarlo.
      const e = (m.byEsbirro[row.esbirro || ""] ??= zeroKind());
      e.costUsd += cost;
      e.usos += 1;
    }
    const key = `${kind}|${row.user_id}`;
    const user = m.users.get(key) ?? { userId: row.user_id, ...zeroKind() };
    user.costUsd += cost;
    user.usos += 1;
    m.users.set(key, user);
  }
  return {
    months: months.map((month) => {
      const { users, ...m } = byMonth.get(month)!;
      const usersByKind = Object.fromEntries(
        USAGE_KINDS.map(({ kind }) => [
          kind,
          [...users.entries()]
            .filter(([key]) => key.startsWith(`${kind}|`))
            .map(([, u]) => u)
            .sort((a, b) => b.costUsd - a.costUsd),
        ]),
      ) as Record<UsageKind, UserTotals[]>;
      return { ...m, usersByKind };
    }),
    total,
    sinTabla: false,
    sinTipo: false,
  };
}

// Consumo de los últimos `months` meses, de a páginas (una fila por uso).
export async function getUsageHistory(months = 12): Promise<UsageHistory> {
  const list = lastMonths(months);
  const desde = new Date(`${list[0]}-01T00:00:00-03:00`).toISOString();
  const supabase = await createClient();
  type Row = { kind?: string | null; esbirro?: string | null; user_id: string; cost_usd: string | number; created_at: string };
  const rows: Row[] = [];
  // Columnas que se leen: se van sacando las que todavía no existen.
  const FULL = "kind, esbirro, user_id, cost_usd, created_at";
  const NO_ESB = "kind, user_id, cost_usd, created_at";
  const NO_KIND = "user_id, cost_usd, created_at";
  let columns = FULL;
  const PAGE = 1000;
  for (let page = 0; ; page++) {
    const read = (columns: string) =>
      supabase
        .from("intranet_agent_usage")
        .select(columns)
        .gte("created_at", desde)
        .order("created_at")
        .range(page * PAGE, page * PAGE + PAGE - 1)
        .returns<Row[]>();
    let { data, error } = await read(columns);
    while (missingColumn(error) && columns !== NO_KIND) {
      columns = columns === FULL ? NO_ESB : NO_KIND;
      ({ data, error } = await read(columns));
    }
    if (error) {
      if (isMissingTable(error)) return { ...groupUsageByMonth([], list), sinTabla: true };
      throw error;
    }
    rows.push(...(data ?? []));
    if (!data || data.length < PAGE) break;
  }
  return { ...groupUsageByMonth(rows, list), sinTipo: columns === NO_KIND, sinEsbirro: columns !== FULL };
}
