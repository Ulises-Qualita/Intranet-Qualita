// Lista de conversaciones de la solapa Conversaciones. Solo server.
//
// Sale de intranet_crm_chat_events (un registro por mensaje, sin el texto:
// lib/crm-chat-sync.ts), así que no suma pedidos a Kommo ni una tabla nueva. El
// texto se lee en vivo al abrir una (app/api/conversaciones/route.ts).
//
// Se agrupa por lead y no por talk: Kommo abre un talk nuevo cuando una charla
// cerrada se reanuda, y sus mensajes vienen por talk (Arteplac, noviembre: 2 de
// 762 leads con dos talks). Los chats sin lead quedan agrupados por talk.
import type { Period } from "./period";
import { createAdminClient, createClient, isMissingTable } from "./supabase/server";

export type Conversation = {
  // Lead del chat o, sin lead, "talk:<id>".
  key: string;
  leadId: string | null;
  name: string;
  owner: string | null;
  stage: string | null;
  // Talks de la conversación, del más viejo al más nuevo.
  talks: number[];
  incoming: number;
  outgoing: number;
  last: string;
  // El último mensaje es del cliente (puede ser un "gracias").
  waiting: boolean;
  // Por dónde entró el chat en Kommo ("waba" = WhatsApp, "instagram_business" =
  // mensaje directo de Instagram…), el del primer mensaje del período.
  origin: string | null;
};

type Row = {
  talk_id: number;
  lead_id: string | null;
  lead_name: string | null;
  owner: string | null;
  origin: string | null;
  incoming: boolean;
  at: string;
};

const PAGE_SIZE = 1000;
const PARALLEL = 8;

// Mensajes del período (días de Argentina) o de unos leads (todo lo guardado), en
// páginas de 1000 (tope de PostgREST).
async function readRows(clientId: string, scope: Period | string[], server: boolean) {
  const supabase = server ? createAdminClient() : await createClient();
  const query = () => {
    const base = supabase
      .from("intranet_crm_chat_events")
      .select("talk_id, lead_id, lead_name, owner, origin, incoming, at", { count: "exact" })
      .eq("client_id", clientId);
    const scoped = Array.isArray(scope)
      ? base.in("lead_id", scope)
      : base.gte("at", `${scope.since}T00:00:00-03:00`).lte("at", `${scope.until}T23:59:59.999-03:00`);
    return scoped.order("at").order("event_id");
  };

  const first = await query().range(0, PAGE_SIZE - 1).returns<Row[]>();
  if (first.error) {
    if (isMissingTable(first.error)) return null;
    throw first.error;
  }
  const rows = [...(first.data ?? [])];
  const starts: number[] = [];
  for (let start = PAGE_SIZE; start < (first.count ?? 0); start += PAGE_SIZE) starts.push(start);
  for (let i = 0; i < starts.length; i += PARALLEL) {
    const pages = await Promise.all(starts.slice(i, i + PARALLEL).map((s) => query().range(s, s + PAGE_SIZE - 1).returns<Row[]>()));
    for (const page of pages) {
      if (page.error) throw page.error;
      rows.push(...(page.data ?? []));
    }
  }
  return rows;
}

// Etapa actual de cada lead, por id de Kommo. Incluye los que no cuentan como
// oportunidad (excluded): acá se muestran todas las charlas.
async function readStages(clientId: string, server: boolean) {
  const supabase = server ? createAdminClient() : await createClient();
  const stages = new Map<string, string | null>();
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await supabase
      .from("intranet_leads")
      .select("external_id, stage")
      .eq("client_id", clientId)
      .order("external_id")
      .range(from, from + PAGE_SIZE - 1)
      .returns<{ external_id: string; stage: string | null }[]>();
    if (error) throw error;
    for (const l of data ?? []) stages.set(l.external_id, l.stage);
    if ((data ?? []).length < PAGE_SIZE) break;
  }
  return stages;
}

// Conversaciones con algún mensaje en el período, la más reciente primero.
// null = falta docs/sql/2026-10-01-crm-chats.sql.
// `server`: leer con service_role. Solo para la cuenta del cliente, con el id de
// su empresa ya validado (getClientZone): ella no tiene RLS sobre los chats ni
// las etapas (pedido 2026-12-14: las solapas de Tracking para el cliente).
export async function getConversations(clientId: string, period: Period, server = false): Promise<Conversation[] | null> {
  const [rows, stages] = await Promise.all([readRows(clientId, period, server), readStages(clientId, server)]);
  return rows && group(rows, stages);
}

// Las conversaciones de unos leads, con todo lo guardado y sin su etapa actual
// (stage null). Para las cotizaciones pendientes. `server`: como en getConversations.
export async function getLeadConversations(clientId: string, leadIds: string[], server = false): Promise<Conversation[] | null> {
  if (!leadIds.length) return [];
  const rows = await readRows(clientId, leadIds, server);
  return rows && group(rows, new Map());
}

function group(rows: Row[], stages: Map<string, string | null>): Conversation[] {
  const byKey = new Map<string, Conversation>();
  for (const r of rows) {
    const key = r.lead_id ?? `talk:${r.talk_id}`;
    let c = byKey.get(key);
    if (!c) {
      c = {
        key,
        leadId: r.lead_id,
        name: r.lead_name || (r.lead_id ? `Lead #${r.lead_id}` : "Chat sin lead"),
        owner: r.owner,
        stage: r.lead_id ? (stages.get(r.lead_id) ?? null) : null,
        talks: [],
        incoming: 0,
        outgoing: 0,
        last: r.at,
        waiting: false,
        origin: r.origin,
      };
      byKey.set(key, c);
    }
    if (!c.talks.includes(r.talk_id)) c.talks.push(r.talk_id);
    if (r.incoming) c.incoming++;
    else c.outgoing++;
    // Vienen en orden: el último pisa.
    c.last = r.at;
    c.waiting = r.incoming;
    if (r.lead_name) c.name = r.lead_name;
    if (r.owner) c.owner = r.owner;
  }
  return [...byKey.values()].sort((a, b) => b.last.localeCompare(a.last));
}

// Los talks de una conversación del cliente, para leer sus mensajes: valida que
// sean de ese cliente (con la sesión, RLS) antes de pedirlos a Kommo.
// `server`: como en getConversations.
export async function getConversationTalks(clientId: string, key: string, server = false): Promise<number[]> {
  const supabase = server ? createAdminClient() : await createClient();
  const talk = /^talk:(\d+)$/.exec(key);
  if (!talk && !/^\d+$/.test(key)) return [];
  const query = supabase.from("intranet_crm_chat_events").select("talk_id").eq("client_id", clientId);
  const { data, error } = await (talk ? query.eq("talk_id", Number(talk[1])).is("lead_id", null) : query.eq("lead_id", key))
    // Los más nuevos primero: si el lead tiene más de 1000 mensajes, no se pierde el talk actual.
    .order("at", { ascending: false })
    .limit(PAGE_SIZE)
    .returns<{ talk_id: number }[]>();
  if (error) throw error;
  return [...new Set((data ?? []).map((r) => r.talk_id))].reverse();
}
