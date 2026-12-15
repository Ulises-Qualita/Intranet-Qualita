// Monitoreo de la atención por chat del CRM (hoy solo Kommo). Solo server.
//
// Sale de intranet_crm_chat_events: un registro por mensaje, sin el texto
// (lib/crm-chat-sync.ts). Con eso se mide cuánto tarda la primera respuesta a
// cada lead nuevo, qué conversaciones quedaron esperando y el volumen por
// responsable.
//
// Límites de fondo, que la vista aclara:
// - Quién respondió no se sabe: en Arteplac casi todas las respuestas salen de
//   la app de WhatsApp del teléfono y Kommo las registra sin usuario (no son
//   bots: ver docs/contexto-kommo.md). Por eso todo se agrupa por el RESPONSABLE
//   del lead (en Arteplac, la sucursal), no por quién escribió.
// - Sin el texto no se distingue una consulta de un "gracias": una conversación
//   que terminó con un mensaje del cliente figura como esperando respuesta.
import type { Lead } from "./data";
import { localDate } from "./format";
import type { Period } from "./period";
import { createAdminClient, createClient, isMissingTable } from "./supabase/server";

export type ChatEvent = {
  talk_id: number;
  lead_id: string | null;
  lead_name: string | null;
  owner: string | null;
  incoming: boolean;
  user_name: string | null;
  origin: string | null;
  at: string;
};

const COLUMNS = "talk_id, lead_id, lead_name, owner, incoming, user_name, origin, at";
const PAGE_SIZE = 1000;
// Pedidos en paralelo por tanda: un mes de Arteplac son unas 20 páginas.
const PARALLEL = 8;
// Días que se leen después del período: la respuesta a un lead del último día
// puede llegar más tarde, y sin ese tramo figuraría como sin responder.
const TAIL_DAYS = 7;

const dayStart = (isoDate: string) => `${isoDate}T00:00:00-03:00`;
const dayEnd = (isoDate: string) => `${isoDate}T23:59:59.999-03:00`;

// Mensajes desde el inicio del período (días de Argentina) hasta TAIL_DAYS después
// de su fin, del más viejo al más nuevo. Lee con la sesión del usuario (RLS).
// null = la tabla todavía no existe (falta correr docs/sql/2026-10-01-crm-chats.sql).
// `server`: leer con service_role. Solo para la cuenta del cliente, con el id de
// su empresa ya validado (getClientZone): ella no tiene RLS sobre los chats ni
// las etapas (pedido 2026-12-14: las solapas de Tracking para el cliente).
export async function getChatEvents(clientId: string, period: Period, server = false): Promise<ChatEvent[] | null> {
  const supabase = server ? createAdminClient() : await createClient();
  const from = dayStart(period.since);
  const to = new Date(Date.parse(dayEnd(period.until)) + TAIL_DAYS * 86_400_000).toISOString();
  const query = () =>
    supabase.from("intranet_crm_chat_events").select(COLUMNS, { count: "exact" }).eq("client_id", clientId).gte("at", from).lte("at", to);

  // PostgREST corta en 1000 filas: la primera página trae además el total.
  const first = await query().order("at").order("event_id").range(0, PAGE_SIZE - 1).returns<ChatEvent[]>();
  if (first.error) {
    if (isMissingTable(first.error)) return null;
    throw first.error;
  }
  const rows = [...(first.data ?? [])];
  const total = first.count ?? rows.length;

  const starts: number[] = [];
  for (let start = PAGE_SIZE; start < total; start += PAGE_SIZE) starts.push(start);
  for (let i = 0; i < starts.length; i += PARALLEL) {
    const pages = await Promise.all(
      starts.slice(i, i + PARALLEL).map((start) =>
        query()
          .order("at")
          .order("event_id")
          .range(start, start + PAGE_SIZE - 1)
          .returns<ChatEvent[]>(),
      ),
    );
    for (const page of pages) {
      if (page.error) throw page.error;
      rows.push(...(page.data ?? []));
    }
  }
  return rows;
}

// Desde cuándo hay mensajes guardados del cliente. El historial se completa de a
// poco y hacia atrás: de un lead anterior a esta fecha no se tiene su primer mensaje.
export async function getChatStart(clientId: string): Promise<string | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("intranet_crm_chat_events")
    .select("at")
    .eq("client_id", clientId)
    .order("at")
    .limit(1)
    .returns<{ at: string }[]>();
  if (error) {
    if (isMissingTable(error)) return null;
    throw error;
  }
  return data?.[0]?.at ?? null;
}

// ---------- Cálculo ----------

export type ChatGroup = {
  name: string;
  // Volumen del período: conversaciones con algún mensaje, recibidos y enviados.
  talks: number;
  incoming: number;
  outgoing: number;
  // Leads nuevos del período que escribieron, y cuántos tuvieron respuesta.
  leads: number;
  responses: number;
  // Demora de la primera respuesta (segundos): mediana general y según si el
  // lead escribió dentro o fuera del horario de atención.
  medianResponse: number | null;
  medianInHours: number | null;
  medianOffHours: number | null;
  // De los que escribieron, cuántos tuvieron respuesta en 15 minutos o menos (0 a 1).
  fastShare: number | null;
  // Leads nuevos que escribieron y nadie les respondió.
  unanswered: number;
  // Conversaciones cuyo último mensaje es del cliente.
  waiting: number;
};

export type WaitingChat = {
  talkId: number;
  leadId: string | null;
  leadName: string | null;
  owner: string;
  origin: string | null;
  // Desde cuándo espera (el primer mensaje del cliente que quedó sin respuesta)
  // y cuántos segundos lleva, al momento de armar la vista.
  since: string;
  waited: number;
};

export type ChatStats = {
  total: ChatGroup;
  // Por responsable del lead, de más a menos conversaciones.
  groups: ChatGroup[];
  // Las que más recientemente quedaron esperando, primero.
  waiting: WaitingChat[];
  // Salientes enviados por un usuario de Kommo, sobre el total de salientes: dice
  // cuánto de la atención pasa por Kommo y cuánto por fuera.
  fromKommo: number;
};

export const NO_OWNER = "Sin responsable";
const FAST_S = 15 * 60;

// Horario de atención para separar las demoras, en hora de Argentina: el de
// Arteplac, confirmado por el cliente (lunes a viernes de 9 a 18 h y sábados de
// 10 a 13 h). Si otro cliente atiende distinto, pasa a ser configuración.
// Desde y hasta en horas enteras; "hasta" no se incluye.
const SCHEDULE: Record<string, { from: number; to: number }> = {
  Mon: { from: 9, to: 18 },
  Tue: { from: 9, to: 18 },
  Wed: { from: 9, to: 18 },
  Thu: { from: 9, to: 18 },
  Fri: { from: 9, to: 18 },
  Sat: { from: 10, to: 13 },
};
export const WORK_HOURS = { label: "lunes a viernes de 9 a 18 h y sábados de 10 a 13 h" };
const clock = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/Argentina/Buenos_Aires",
  weekday: "short",
  hour: "numeric",
  hourCycle: "h23",
});

function inWorkHours(iso: string) {
  const parts = clock.formatToParts(new Date(iso));
  const weekday = parts.find((p) => p.type === "weekday")?.value ?? "";
  const hour = Number(parts.find((p) => p.type === "hour")?.value);
  const day = SCHEDULE[weekday];
  return !!day && hour >= day.from && hour < day.to;
}

const median = (values: number[]) => {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

type Acc = { talks: number; incoming: number; outgoing: number; leads: number; inHours: number[]; offHours: number[]; waiting: number };
const emptyAcc = (): Acc => ({ talks: 0, incoming: 0, outgoing: 0, leads: 0, inHours: [], offHours: [], waiting: 0 });
const toGroup = (name: string, a: Acc): ChatGroup => {
  const delays = [...a.inHours, ...a.offHours];
  return {
    name,
    talks: a.talks,
    incoming: a.incoming,
    outgoing: a.outgoing,
    leads: a.leads,
    responses: delays.length,
    medianResponse: median(delays),
    medianInHours: median(a.inHours),
    medianOffHours: median(a.offHours),
    fastShare: a.leads ? delays.filter((d) => d <= FAST_S).length / a.leads : null,
    unanswered: a.leads - delays.length,
    waiting: a.waiting,
  };
};

// `events` en orden cronológico (como los devuelve getChatEvents, con su tramo
// posterior al período). `leads`: las oportunidades que cuentan (getLeads).
// `storedSince`: desde cuándo hay mensajes guardados (getChatStart).
//
// El tiempo de respuesta es el de la PRIMERA respuesta a cada lead nuevo del
// período: del primer mensaje que mandó el cliente al primer saliente posterior,
// lo haya enviado quien lo haya enviado. Medir cada ida y vuelta de todas las
// conversaciones (como se hacía antes) da minutos, porque pesa el ping-pong de
// las charlas ya empezadas y de los clientes viejos, y tapa lo que importa:
// cuánto espera una consulta nueva. El reloj es corrido; por eso la demora se
// separa según el lead haya escrito dentro o fuera del horario de atención.
export function chatStats(
  events: ChatEvent[],
  { leads, period, storedSince }: { leads: Lead[]; period: Period; storedSince: string | null },
): ChatStats {
  const periodEnd = Date.parse(dayEnd(period.until));

  const total = emptyAcc();
  const groups = new Map<string, Acc>();
  const groupOf = (owner: string) => {
    let acc = groups.get(owner);
    if (!acc) groups.set(owner, (acc = emptyAcc()));
    return acc;
  };

  const byTalk = new Map<number, ChatEvent[]>();
  const byLead = new Map<string, ChatEvent[]>();
  for (const e of events) {
    const talk = byTalk.get(e.talk_id);
    if (talk) talk.push(e);
    else byTalk.set(e.talk_id, [e]);
    if (!e.lead_id) continue;
    const lead = byLead.get(e.lead_id);
    if (lead) lead.push(e);
    else byLead.set(e.lead_id, [e]);
  }

  // ---- Volumen y conversaciones esperando, por conversación ----
  const waiting: WaitingChat[] = [];
  let fromKommo = 0;
  const now = Date.now();

  for (const [talkId, list] of byTalk) {
    // El responsable y el lead, como figuran en el mensaje más reciente que los traiga.
    const withLead = list.findLast((e) => e.owner || e.lead_name);
    const owner = list.findLast((e) => e.owner)?.owner ?? NO_OWNER;

    // El volumen cuenta solo lo del período; para saber si quedó esperando se
    // mira también lo que vino después.
    let incoming = 0;
    let outgoing = 0;
    let pending: string | null = null;
    for (const e of list) {
      const counts = Date.parse(e.at) <= periodEnd;
      if (e.incoming) {
        if (counts) incoming++;
        pending ??= e.at;
      } else {
        if (counts) {
          outgoing++;
          if (e.user_name) fromKommo++;
        }
        pending = null;
      }
    }
    if (!incoming && !outgoing) continue;

    for (const acc of [groupOf(owner), total]) {
      acc.talks++;
      acc.incoming += incoming;
      acc.outgoing += outgoing;
      if (pending) acc.waiting++;
    }
    if (pending) {
      waiting.push({
        talkId,
        leadId: withLead?.lead_id ?? list.at(-1)!.lead_id,
        leadName: withLead?.lead_name ?? null,
        owner,
        origin: list.at(-1)!.origin,
        since: pending,
        waited: Math.max(0, (now - Date.parse(pending)) / 1000),
      });
    }
  }

  // ---- Primera respuesta, por lead nuevo del período ----
  // Un lead creado antes de que haya mensajes guardados no tiene acá su primer
  // mensaje: lo primero que se ve de él es una charla ya empezada.
  const stored = storedSince ? Date.parse(storedSince) : null;
  for (const lead of leads) {
    const day = localDate(lead.created_at);
    if (!lead.external_id || day < period.since || day > period.until) continue;
    if (stored === null || Date.parse(lead.created_at) < stored) continue;

    const list = byLead.get(lead.external_id) ?? [];
    const first = list.findIndex((e) => e.incoming);
    if (first === -1) continue;

    const reply = list.slice(first + 1).find((e) => !e.incoming);
    const key = inWorkHours(list[first].at) ? "inHours" : "offHours";
    for (const acc of [groupOf(lead.owner ?? NO_OWNER), total]) {
      acc.leads++;
      if (reply) acc[key].push((Date.parse(reply.at) - Date.parse(list[first].at)) / 1000);
    }
  }

  return {
    total: toGroup("Total", total),
    groups: [...groups].map(([name, a]) => toGroup(name, a)).sort((a, b) => b.talks - a.talks),
    waiting: waiting.sort((a, b) => b.since.localeCompare(a.since)),
    fromKommo,
  };
}

// ---------- Tiempo de respuesta por etapa ----------

export type StageEvent = { lead_id: string; from_stage: string | null; to_stage: string | null; at: string };

// Todos los cambios de etapa guardados del cliente, del más viejo al más nuevo
// (lib/crm-stage-sync.ts; Arteplac tiene unos 550 por mes y se guardan 180 días).
// null = la tabla todavía no existe (falta docs/sql/2026-10-22-crm-etapas.sql).
// `server`: como en getChatEvents.
export async function getStageEvents(clientId: string, server = false): Promise<StageEvent[] | null> {
  const supabase = server ? createAdminClient() : await createClient();
  const rows: StageEvent[] = [];
  for (let start = 0; ; start += PAGE_SIZE) {
    const { data, error } = await supabase
      .from("intranet_crm_stage_events")
      .select("lead_id, from_stage, to_stage, at")
      .eq("client_id", clientId)
      .order("at")
      .order("event_id")
      .range(start, start + PAGE_SIZE - 1)
      .returns<StageEvent[]>();
    if (error) {
      if (isMissingTable(error)) return null;
      throw error;
    }
    rows.push(...(data ?? []));
    if ((data?.length ?? 0) < PAGE_SIZE) return rows;
  }
}

// Leads (external_id) que pasaron alguna vez por una etapa, según el historial,
// más los que están hoy en ella, y desde cuándo hay historial (antes de eso no se
// puede saber). Reemplaza a "Ganadas" en los clientes que registran las ventas
// fuera del CRM (milestone_stage en los secrets). Con service_role: la cuenta del
// cliente no lee el historial por RLS, así que llamarla solo con el acceso ya
// validado. null = la tabla todavía no existe.
export async function getStageReached(
  clientId: string,
  stage: string,
): Promise<{ ids: Set<string>; since: string | null } | null> {
  const db = createAdminClient();
  const ids = new Set<string>();
  for (let start = 0; ; start += PAGE_SIZE) {
    const { data, error } = await db
      .from("intranet_crm_stage_events")
      .select("lead_id")
      .eq("client_id", clientId)
      .eq("to_stage", stage)
      .order("event_id")
      .range(start, start + PAGE_SIZE - 1)
      .returns<{ lead_id: string }[]>();
    if (error) {
      if (isMissingTable(error)) return null;
      throw error;
    }
    for (const row of data ?? []) ids.add(row.lead_id);
    if ((data?.length ?? 0) < PAGE_SIZE) break;
  }
  const { data: first } = await db
    .from("intranet_crm_stage_events")
    .select("at")
    .eq("client_id", clientId)
    .order("at")
    .limit(1)
    .returns<{ at: string }[]>();
  return { ids, since: first?.[0] ? localDate(first[0].at) : null };
}

// Cuántos de estos leads llegaron a la etapa: con historial o porque están en ella.
export function countReached(leads: Pick<Lead, "external_id" | "stage">[], stage: string, ids: Set<string>): number {
  return leads.filter((l) => l.stage === stage || (l.external_id !== null && ids.has(l.external_id))).length;
}

// Una vuelta de la conversación: el cliente escribe (el primer entrante después
// de una respuesta) y la empresa contesta. A diferencia de chatStats, que mide
// solo la primera respuesta a cada lead nuevo, acá cuenta cada vuelta: sirve para
// ver la atención en cada etapa, también con leads que ya venían hablando.
export type ReplyTurn = {
  leadId: string;
  at: string;
  // null = no tuvo respuesta (hasta lo último guardado).
  seconds: number | null;
  inHours: boolean;
  // Etapa del lead cuando escribió.
  stage: string | null;
};

// Las vueltas que empezaron en el período, de los leads que cuentan. `events` como
// los da getChatEvents (con el tramo posterior, para ver respuestas tardías);
// `stages` como los da getStageEvents. Si un lead no tiene cambios guardados
// anteriores al mensaje, la etapa es la de origen del primero que tenga o, sin
// ninguno, la actual.
export function replyTurns(
  events: ChatEvent[],
  { leads, period, stages }: { leads: Lead[]; period: Period; stages: StageEvent[] },
): ReplyTurn[] {
  const from = Date.parse(dayStart(period.since));
  const to = Date.parse(dayEnd(period.until));
  const current = new Map(leads.filter((l) => l.external_id).map((l) => [l.external_id!, l.stage]));

  const history = new Map<string, StageEvent[]>();
  for (const s of stages) {
    const list = history.get(s.lead_id);
    if (list) list.push(s);
    else history.set(s.lead_id, [s]);
  }
  const stageAt = (leadId: string, at: string) => {
    const list = history.get(leadId);
    if (!list) return current.get(leadId) ?? null;
    const last = list.findLast((s) => s.at <= at);
    return last ? last.to_stage : list[0].from_stage;
  };

  const byTalk = new Map<number, ChatEvent[]>();
  for (const e of events) {
    if (!e.lead_id || !current.has(e.lead_id)) continue;
    const talk = byTalk.get(e.talk_id);
    if (talk) talk.push(e);
    else byTalk.set(e.talk_id, [e]);
  }

  const turns: ReplyTurn[] = [];
  const push = (open: ChatEvent, reply: ChatEvent | null) => {
    const at = Date.parse(open.at);
    if (at < from || at > to) return;
    turns.push({
      leadId: open.lead_id!,
      at: open.at,
      seconds: reply ? (Date.parse(reply.at) - at) / 1000 : null,
      inHours: inWorkHours(open.at),
      stage: stageAt(open.lead_id!, open.at),
    });
  };
  for (const list of byTalk.values()) {
    let open: ChatEvent | null = null;
    for (const e of list) {
      if (e.incoming) open ??= e;
      else if (open) {
        push(open, e);
        open = null;
      }
    }
    if (open) push(open, null);
  }
  return turns;
}

export type TurnStats = {
  leads: number;
  turns: number;
  unanswered: number;
  // Segundos: mediana general y según si el cliente escribió dentro o fuera del
  // horario de atención, y percentiles 75 y 90 (las demoras largas).
  median: number | null;
  medianInHours: number | null;
  medianOffHours: number | null;
  p75: number | null;
  p90: number | null;
  // De las vueltas, cuántas tuvieron respuesta en 15 minutos, en 30 (la tarjeta
  // por etapa de la solapa CRM) y en una hora (0 a 1).
  within15: number | null;
  within30: number | null;
  within60: number | null;
};

const percentile = (values: number[], p: number) => {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const i = (sorted.length - 1) * p;
  const lo = Math.floor(i);
  return sorted[lo] + (sorted[Math.ceil(i)] - sorted[lo]) * (i - lo);
};

export function turnStats(turns: ReplyTurn[]): TurnStats {
  const answered = turns.flatMap((t) => (t.seconds === null ? [] : [t.seconds]));
  const share = (limit: number) => (turns.length ? answered.filter((s) => s <= limit).length / turns.length : null);
  return {
    leads: new Set(turns.map((t) => t.leadId)).size,
    turns: turns.length,
    unanswered: turns.length - answered.length,
    median: median(answered),
    medianInHours: median(turns.flatMap((t) => (t.inHours && t.seconds !== null ? [t.seconds] : []))),
    medianOffHours: median(turns.flatMap((t) => (!t.inHours && t.seconds !== null ? [t.seconds] : []))),
    p75: percentile(answered, 0.75),
    p90: percentile(answered, 0.9),
    within15: share(FAST_S),
    within30: share(30 * 60),
    within60: share(3600),
  };
}

// Cuándo entró cada lead por primera vez a una etapa.
export function stageEntries(stages: StageEvent[], stage: string) {
  const entries = new Map<string, string>();
  for (const s of stages) if (s.to_stage === stage && !entries.has(s.lead_id)) entries.set(s.lead_id, s.at);
  return entries;
}

// "45 s", "2 min 46 s", "12 min", "3 h 20 min", "2 d 4 h". Hasta 10 minutos van
// los segundos: las medianas en horario suelen caer en 2 o 3 minutos, y
// redondeadas al minuto se veían iguales siendo distintas.
export function duration(seconds: number) {
  const total = Math.round(seconds);
  if (total < 60) return `${total} s`;
  if (total < 600) return total % 60 ? `${Math.floor(total / 60)} min ${total % 60} s` : `${total / 60} min`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return minutes % 60 ? `${hours} h ${minutes % 60} min` : `${hours} h`;
  const days = Math.floor(hours / 24);
  return hours % 24 ? `${days} d ${hours % 24} h` : `${days} d`;
}
