// Cotizaciones pendientes de un período con su lead y su chat ("Ver pendientes" de
// la Vista general). Solo server.
import { getLeadConversations } from "./crm-conversations";
import { getQuotes } from "./data";
import type { Period } from "./period";
import { isToDo, type PendingQuote, QUOTE_USD_MAX, quoteUsd } from "./quotes";
import { createAdminClient, createClient, isMissingTable } from "./supabase/server";
import { getUsdRate } from "./usd-rate";
import { todayISO } from "./format";

// Por pedido, para no pasarse del largo de la URL de PostgREST.
const BATCH = 150;

type Detail = { quote: string; customer: string | null; note: string | null; lead_external_id: string | null };

const batches = <T>(list: T[]) => Array.from({ length: Math.ceil(list.length / BATCH) }, (_, i) => list.slice(i * BATCH, (i + 1) * BATCH));

// "no-table" = falta docs/sql/2026-12-22-cotizaciones-pendientes.sql. "not-synced" = hay
// pendientes pero ninguna con su detalle: el sync todavía no lo cargó (sin este aviso
// se veían todas "Sin nombre" y "Sin lead encontrado", como si faltaran en la planilla).
// `server`: leer con service_role. Solo para la cuenta del cliente, con el id de su
// empresa ya validado (getClientZone): no tiene RLS sobre los detalles ni los chats.
export async function getPendingQuotes(clientId: string, period: Period, server = false): Promise<PendingQuote[] | "no-table" | "not-synced"> {
  const open = ((await getQuotes(clientId)) ?? []).filter(
    (q) => q.status === "open" && q.quoted_on >= period.since && q.quoted_on <= period.until,
  );
  const supabase = server ? createAdminClient() : await createClient();

  const details = new Map<string, Detail>();
  // Con la lista vacía igual se consulta una vez: así se sabe si falta la tabla.
  for (const ids of open.length ? batches(open.map((q) => q.quote)) : [["-"]]) {
    const { data, error } = await supabase
      .from("intranet_crm_quote_details")
      .select("quote, customer, note, lead_external_id")
      .eq("client_id", clientId)
      .in("quote", ids)
      .returns<Detail[]>();
    if (error) {
      if (isMissingTable(error)) return "no-table";
      throw error;
    }
    for (const d of data ?? []) details.set(d.quote, d);
  }

  if (open.length && !details.size) return "not-synced";

  const leadIds = [...new Set([...details.values()].flatMap((d) => d.lead_external_id ?? []))];
  const stages = new Map<string, string | null>();
  const chats = new Map<string, { at: string; waiting: boolean }>();
  await Promise.all(
    batches(leadIds).map(async (ids) => {
      const [leads, conversations] = await Promise.all([
        supabase
          .from("intranet_leads")
          .select("external_id, stage")
          .eq("client_id", clientId)
          .in("external_id", ids)
          .returns<{ external_id: string; stage: string | null }[]>(),
        getLeadConversations(clientId, ids, server),
      ]);
      if (leads.error) throw leads.error;
      for (const l of leads.data ?? []) stages.set(l.external_id, l.stage);
      for (const c of conversations ?? []) chats.set(c.key, { at: c.last, waiting: c.waiting });
    }),
  );

  // De mayor a menor monto. El dólar de hoy es solo para ordenar: no se muestra.
  const rate = (await getUsdRate(todayISO(), "blue"))?.rate ?? 0;
  const size = (q: PendingQuote) => (q.amount_ars ?? 0) + (q.usd_suspicious ? 0 : (q.amount_usd ?? 0)) * rate;

  return open
    .map((q): PendingQuote => {
      const d = details.get(q.quote);
      const lead = d?.lead_external_id ?? null;
      return {
        quote: q.quote,
        quoted_on: q.quoted_on,
        amount_ars: q.amount_ars,
        amount_usd: q.amount_usd,
        usd_suspicious: (q.amount_usd ?? 0) > QUOTE_USD_MAX && quoteUsd(q) === 0,
        todo: isToDo(q),
        kind: q.kind,
        seller: q.seller,
        customer: d?.customer ?? null,
        note: d?.note ?? null,
        lead: lead ? { id: lead, stage: stages.get(lead) ?? null, chat: chats.get(lead) ?? null } : null,
      };
    })
    .sort((a, b) => Number(a.todo) - Number(b.todo) || size(b) - size(a) || a.quoted_on.localeCompare(b.quoted_on));
}
