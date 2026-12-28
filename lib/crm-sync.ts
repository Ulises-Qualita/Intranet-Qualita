// Sincroniza el CRM de cada cliente a Supabase (intranet_leads +
// intranet_crm_snapshot). Solo server: usa service_role y las credenciales
// guardadas del CRM.
//
// Cada cliente puede usar un CRM distinto; el proveedor sale de los secrets.
import { randomUUID } from "node:crypto";
import { after } from "next/server";
import { crmExclusions, crmStatusOf, ticketSaleDate, wonByAmount, type CrmLead, type CrmProvider } from "./crm-shared";
import { todayISO } from "./format";
import { leadAdsFromSubmissions } from "./form-submissions";
import { getFormSubmissions, getMetaAdsets } from "./form-submissions-db";
import { shiftDate } from "./period";
import { syncKommoChats } from "./crm-chat-sync";
import { syncKommoMessages } from "./crm-message-sync";
import { syncKommoStages, syncOdooStages } from "./crm-stage-sync";
import { readKommo, readKommoAmountDates, type KommoCredentials } from "./kommo";
import { getOdooOpportunities, getOdooStages, getOdooWonDates, odooConnect, type OdooCredentials } from "./odoo";
import { matchSales, readSalesSheet, type SheetQuote } from "./sales-sheet";
import { createAdminClient, isMissingTable } from "./supabase/server";

// Antigüedad a partir de la cual abrir la vista dispara un sync.
const STALE_MS = 6 * 60 * 60 * 1000;
// Tiempo por corrida para leer el texto de los chats: el cron recorre los clientes de a uno.
// Lo que no entra lo completa la próxima corrida o el análisis de Conversaciones.
const MESSAGE_BUDGET_MS = 10_000;

// Tope de filas por respuesta de PostgREST.
const PAGE_SIZE = 1000;
const DELETE_BATCH = 200;

export type CrmSecrets = {
  provider: CrmProvider;
  odoo?: OdooCredentials;
  kommo?: KommoCredentials;
  // Etapas en el orden del CRM: ordena el embudo de la vista.
  stage_order?: string[];
  // Etapas que cuentan como venta ganada, elegidas por cliente. El pipeline suele
  // seguir después del cierre (producción, entrega), y ahí el CRM ya no marca la
  // oportunidad como ganada.
  won_stages?: string[];
  // Además de las etapas ganadas, cuenta como venta todo lead abierto con monto
  // (en Kommo, el Presupuesto nativo; en Odoo, el campo "Ticket"). Amarante y
  // Disegno Milano solo lo cargan con la venta confirmada. Si no pasó antes a una etapa ganada, la venta cuenta el día en
  // que se cargó el monto. Sin efecto con sales_off o con planilla.
  won_by_amount?: boolean;
  // Los montos del CRM (Presupuesto / ticket) son en dólares: las vistas los
  // muestran con U$D y la Vista general los pasa a pesos al blue para el objetivo.
  // Silvana Ciucci (2026-12-15). Sin efecto con planilla (trae pesos y dólares aparte).
  amounts_usd?: boolean;
  // Etapas que significan oportunidad perdida aunque el CRM la deje abierta (Ciclo
  // de venta y crm_tiempos_etapas del agente, vía leadJourneys). Sin elegir, las que
  // se llaman "rechazada", "perdida", "descartada" o "no califica" (DEFAULT_LOST).
  lost_stages?: string[];
  // Etapas que atiende un bot (Arteplac: Leads Entrantes, Primer contacto): el paso
  // es instantáneo y no van en la tabla por etapa del Ciclo de venta.
  bot_stages?: string[];
  // Etapas abiertas que significan que el lead avanzó (card "Leads por anuncio y
  // etapa" de la solapa META). Sin elegir, advancedStages() de lib/ad-stages.ts.
  advanced_stages?: string[];
  // Las ventas no se registran en este CRM (p. ej. las llevan en Notion). Ningún
  // lead cuenta como ganado ni trae monto, y las vistas muestran las ventas como
  // pendientes en vez de 0. Con planilla de ventas no aplica: manda la planilla.
  sales_off?: boolean;
  // Con sales_off, la etapa que se muestra en lugar de "Ganadas": cuántas
  // oportunidades llegaron a ella (p. ej. "Lead Calificado"). Ver getStageReached.
  milestone_stage?: string;
  // Qué leads cuentan como oportunidad nueva (crmExclusions en lib/crm-shared.ts):
  // desde qué día el registro del CRM es completo y qué etapas no se cuentan.
  since?: string;
  excluded_stages?: string[];
  // Solo cuentan las ventas de leads creados desde este día (YYYY-MM-DD, hora
  // argentina): una venta de un lead anterior queda excluida (`before_start`),
  // aunque las ventas se salven siempre de las demás exclusiones. Sin pantalla:
  // se carga en la base. Amarante: 2026-11-01 (pedido 2026-12-15).
  sales_since?: string;
  synced_at?: string;
  sync_error?: string | null;
  // Actividad de los chats (solo Kommo): el motivo si la última lectura falló.
  // Va aparte de sync_error: que fallen los chats no invalida las oportunidades.
  chat_error?: string | null;
  // Historial de etapas (lib/crm-stage-sync.ts): igual que chat_error.
  stage_error?: string | null;
  // Texto de los chats (lib/crm-message-sync.ts, Chats API): igual que chat_error.
  message_error?: string | null;
  // Planilla de ventas confirmadas (lib/sales-sheet.ts). Con ella, la venta y su
  // monto salen de la planilla y no del CRM.
  sales_sheet?: { id: string; url: string; title?: string };
  // Cruces a mano venta → lead, para cuando la planilla no tiene teléfono y el
  // nombre no coincide con el del CRM: número de proyecto → external_id del lead.
  // Ganan sobre el cruce automático. Va aparte de sales_sheet para que no se
  // pierda al volver a conectar la planilla.
  sale_links?: Record<string, string>;
  // Anuncios que el CRM recibe con otro nombre: el lead creado desde `since`
  // (YYYY-MM-DD, hora argentina) con anuncio `from` se guarda con `to`. Caso
  // Arteplac: desde una edición en bloque del 20/10 en Meta, los clicks en
  // ..._WEB02 llegan a la web con el nombre de "AD 1 - Testimonio Depto PH".
  ad_aliases?: { from: string; to: string; since?: string }[];
  // Anuncio corregido por lead (external_id → nombre actual en Meta). Ganan sobre
  // el CRM y ad_aliases. Para leads cuyo anuncio llegó con un nombre que comparten
  // dos anuncios (Meta completa {{ad.name}} con el nombre que tenía al duplicarse),
  // resueltos por el id del conjunto (utm_term) del envío del formulario. Arteplac:
  // export de n8n del 2 al 15/12/2026 (WEB09 llegaba como WEB08, WEB14 como WEB11…).
  ad_overrides?: Record<string, string>;
  // Fecha de venta corregida por lead (external_id → YYYY-MM-DD, hora argentina),
  // para una venta que en el CRM pasó a ganada en otro mes que el que corresponde.
  // Gana sobre el historial del CRM. Solo cambia la fecha: el lead tiene que estar
  // ganado. Sin efecto con planilla (manda la confirmación). Sin pantalla.
  won_overrides?: Record<string, string>;
  // Va aparte de sync_error, como los chats: si la planilla falla se siguen
  // usando las ventas que ya estaban guardadas.
  sales_error?: string | null;
  sales_stats?: SalesStats;
  // Cotizaciones de la misma planilla: aparte, porque no invalidan las ventas.
  quotes_error?: string | null;
  // Cliente de demostración (Cliente X): los datos se cargaron a mano (copia
  // anonimizada de otro cliente) y no hay CRM detrás, así que nunca se sincroniza.
  demo?: boolean;
};

// Resumen de la última lectura de la planilla, para la pantalla de conexión.
// byName: de las cruzadas, cuántas por nombre (sin teléfono que coincida).
export type SalesStats = { projects: number; matched: number; byName?: number; noPhone: number; undated: number };

export async function getCrmSecrets(clientId: string): Promise<CrmSecrets | null> {
  const { data } = await createAdminClient()
    .from("intranet_integration_secrets")
    .select("secrets")
    .eq("client_id", clientId)
    .eq("provider", "crm")
    .maybeSingle<{ secrets: CrmSecrets }>();
  return data?.secrets?.provider ? data.secrets : null;
}

export async function saveCrmSecrets(clientId: string, secrets: CrmSecrets) {
  const { error } = await createAdminClient()
    .from("intranet_integration_secrets")
    .upsert({ client_id: clientId, provider: "crm", secrets, updated_at: new Date().toISOString() });
  if (error) throw error;
}

export async function deleteCrmSecrets(clientId: string) {
  await createAdminClient().from("intranet_integration_secrets").delete().eq("client_id", clientId).eq("provider", "crm");
}

// Lee el CRM que corresponda. Devuelve los leads ya traducidos y el orden de las
// etapas para el embudo.
async function readCrm(secrets: CrmSecrets): Promise<{ leads: CrmLead[]; stages: string[] }> {
  if (secrets.provider === "odoo") {
    if (!secrets.odoo) throw new Error("Faltan las credenciales de Odoo.");
    const session = await odooConnect(secrets.odoo);
    const [leads, stages] = await Promise.all([
      getOdooOpportunities(session),
      getOdooStages(session).catch(() => []),
    ]);
    // Fecha de la venta, del historial de etapas. Con planilla la fecha sale de ahí.
    // Si el historial falla, se sigue sin ella (la vista usa la de creación).
    if (!secrets.sales_sheet) {
      const won = leads.filter((l) => crmStatusOf(l, secrets.won_stages) === "won").map((l) => l.externalId);
      const dates = await getOdooWonDates(session, won, secrets.won_stages).catch((e) => {
        console.error("[crm] historial de etapas de Odoo", e instanceof Error ? e.message : e);
        return new Map<string, string>();
      });
      for (const lead of leads) lead.wonAt = dates.get(lead.externalId) ?? null;
    }
    return { leads, stages };
  }
  if (secrets.provider === "kommo") {
    if (!secrets.kommo) throw new Error("Falta el token de Kommo.");
    return readKommo(secrets.kommo);
  }
  throw new Error(`El CRM "${secrets.provider}" todavía no está integrado.`);
}

// Fila de intranet_crm_sales.
type SaleRow = {
  client_id: string;
  project: string;
  customer: string | null;
  confirmed_on: string;
  amount_ars: number | null;
  amount_usd: number | null;
  seller: string | null;
  channel: string | null;
  lead_external_id: string | null;
};

type Db = ReturnType<typeof createAdminClient>;

// Reemplaza lo guardado del cliente en una tabla por lo que dice la planilla. `key`
// es la columna que, con client_id, identifica la fila.
async function replaceRows(db: Db, table: string, key: string, clientId: string, rows: Record<string, unknown>[]) {
  const existing: string[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await db
      .from(table)
      .select(key)
      .eq("client_id", clientId)
      .order(key)
      .range(from, from + PAGE_SIZE - 1)
      .returns<Record<string, string>[]>();
    if (error) throw error;
    existing.push(...(data ?? []).map((r) => r[key]));
    if ((data?.length ?? 0) < PAGE_SIZE) break;
  }

  for (let i = 0; i < rows.length; i += PAGE_SIZE) {
    const { error } = await db
      .from(table)
      .upsert(rows.slice(i, i + PAGE_SIZE), { onConflict: `client_id,${key}` });
    if (error) throw error;
  }

  const current = new Set(rows.map((r) => r[key]));
  const gone = existing.filter((p) => !current.has(p));
  for (let i = 0; i < gone.length; i += DELETE_BATCH) {
    const { error } = await db
      .from(table)
      .delete()
      .eq("client_id", clientId)
      .in(key, gone.slice(i, i + DELETE_BATCH));
    if (error) throw error;
  }
}

async function storedSales(db: Db, clientId: string) {
  const rows: SaleRow[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await db
      .from("intranet_crm_sales")
      .select("*")
      .eq("client_id", clientId)
      .order("project")
      .range(from, from + PAGE_SIZE - 1)
      .returns<SaleRow[]>();
    if (error) {
      if (isMissingTable(error)) return rows;
      throw error;
    }
    rows.push(...(data ?? []));
    if ((data?.length ?? 0) < PAGE_SIZE) break;
  }
  return rows;
}

// Guarda las cotizaciones de la planilla. Devuelve el motivo si no se pudo; nunca
// tira, y si no se leyeron quedan las que estaban.
async function saveQuotes(
  db: Db,
  clientId: string,
  quotes: SheetQuote[] | null,
  leads: CrmLead[],
  excluded: Map<string, unknown>,
): Promise<string | null> {
  if (!quotes) return "La pestaña Cotizaciones no tiene las columnas Fecha, Confirmado y Precio Estimado Inicial.";
  let sql = "2026-12-22-cotizaciones-planilla.sql";
  try {
    const rows = quotes.map((q) => ({
      client_id: clientId,
      quote: q.quote,
      quoted_on: q.quoted_on,
      status: q.status,
      amount_ars: q.amount_ars,
      amount_usd: q.amount_usd,
      project: q.project,
      kind: q.kind,
      seller: q.seller,
      channel: q.channel,
    }));
    await replaceRows(db, "intranet_crm_quotes", "quote", clientId, rows);

    // Pendientes: de quién son, la nota del vendedor y su lead, con el mismo cruce que
    // las ventas (teléfono si la planilla lo tiene; si no, nombre) hasta el día en que
    // se cotizó. Las anteriores al primer lead no tienen con qué cruzarse.
    sql = "2026-12-22-cotizaciones-pendientes.sql";
    const pending = quotes.filter((q) => q.status === "open");
    const firstLead = leads.reduce((min, l) => (l.createdAt < min ? l.createdAt : min), "9999").slice(0, 10);
    const { matches } = matchSales(
      pending
        .filter((q) => q.quoted_on >= firstLead)
        .map((q) => ({ project: q.quote, customer: q.customer, phoneKey: q.phoneKey, confirmedOn: q.quoted_on })),
      leads,
      excluded,
    );
    await replaceRows(
      db,
      "intranet_crm_quote_details",
      "quote",
      clientId,
      pending.map((q) => ({ client_id: clientId, quote: q.quote, customer: q.customer, note: q.note, lead_external_id: matches.get(q.quote) ?? null })),
    );
    return null;
  } catch (e) {
    const message = isMissingTable(e as { code?: string })
      ? `Falta correr docs/sql/${sql} en Supabase.`
      : ((e as { message?: string })?.message ?? "No se pudieron guardar las cotizaciones.");
    console.error("[crm] cotizaciones", clientId, message);
    return message;
  }
}

// Lee la planilla, cruza cada venta con su lead y la guarda. Nunca tira: si la
// planilla falla, devuelve las ventas que ya estaban guardadas y el motivo.
async function syncSales(
  db: Db,
  clientId: string,
  sheetId: string,
  leads: CrmLead[],
  excluded: Map<string, unknown>,
  links: Record<string, string> = {},
): Promise<{ rows: SaleRow[]; error: string | null; stats?: SalesStats; quotesError?: string | null }> {
  try {
    const { sales, quotes, undated } = await readSalesSheet(sheetId);
    const quotesError = await saveQuotes(db, clientId, quotes, leads, excluded);
    const { matches, byName } = matchSales(sales, leads, excluded);
    // Cruces a mano (sale_links): solo si la venta y el lead siguen existiendo.
    const known = new Set(leads.map((l) => l.externalId));
    const projects = new Set(sales.map((s) => s.project));
    for (const [project, lead] of Object.entries(links)) {
      if (projects.has(project) && known.has(lead)) matches.set(project, lead);
    }
    const rows: SaleRow[] = sales.map((s) => ({
      client_id: clientId,
      project: s.project,
      customer: s.customer,
      confirmed_on: s.confirmedOn,
      amount_ars: s.ars,
      amount_usd: s.usd,
      seller: s.seller,
      channel: s.channel,
      lead_external_id: matches.get(s.project) ?? null,
    }));
    const stats: SalesStats = {
      projects: sales.length,
      matched: matches.size,
      byName,
      noPhone: sales.filter((s) => !s.phoneKey).length,
      undated,
    };
    try {
      await replaceRows(db, "intranet_crm_sales", "project", clientId, rows);
    } catch (e) {
      // Lo leído se aplica igual a los leads; solo falta guardarlo.
      const message = isMissingTable(e as { code?: string })
        ? "Falta correr docs/sql/2026-10-06-ventas-planilla.sql en Supabase."
        : ((e as { message?: string })?.message ?? "No se pudieron guardar las ventas.");
      return { rows, error: message, stats, quotesError };
    }
    return { rows, error: null, stats, quotesError };
  } catch (e) {
    const message = e instanceof Error ? e.message : "No se pudo leer la planilla.";
    console.error("[crm] planilla", clientId, message);
    return { rows: await storedSales(db, clientId).catch(() => []), error: message };
  }
}

// Lead → anuncio de Meta por los envíos del formulario de los últimos 180 días
// (lib/form-submissions.ts). Sin envíos (o sin las tablas), vacío.
async function formLeadAds(clientId: string, createdAt: Map<string, string>): Promise<Map<string, string>> {
  const since = shiftDate(todayISO(), 180);
  const subs = await getFormSubmissions(clientId, { sinceIso: `${since}T00:00:00-03:00` });
  if (!subs.some((s) => s.crm_lead_id && s.utm_term)) return new Map();
  return leadAdsFromSubmissions(subs, await getMetaAdsets(clientId, shiftDate(since, 30)), createdAt);
}

// Nombre del anuncio del lead con los alias del cliente aplicados (ad_aliases).
function aliasAd(lead: CrmLead, aliases: CrmSecrets["ad_aliases"]) {
  const ad = lead.ad?.trim();
  if (!ad || !aliases?.length) return lead.ad;
  const created = Date.parse(lead.createdAt);
  const alias = aliases.find(
    (a) => a.from.trim() === ad && (!a.since || created >= Date.parse(`${a.since}T00:00:00-03:00`)),
  );
  return alias ? alias.to : lead.ad;
}

// Las ventas de este cliente no salen del CRM ni de una planilla (sales_off).
export function salesOutsideCrm(secrets: Pick<CrmSecrets, "sales_off" | "sales_sheet"> | null | undefined): boolean {
  return !!secrets?.sales_off && !secrets.sales_sheet;
}

// Un lead como quedó en el sync anterior (monto y fecha, solo para ticketSaleDate).
type StoredLead = { id: string; external_id: string | null; amount: number | null; won_at: string | null };

export type CrmSyncResult ={ clientId: string; ok: boolean; leads: number; error?: string };

export async function syncCrmClient(clientId: string): Promise<CrmSyncResult> {
  const secrets = await getCrmSecrets(clientId);
  if (!secrets) return { clientId, ok: false, leads: 0, error: "El cliente no tiene un CRM conectado." };
  if (secrets.demo) return { clientId, ok: true, leads: 0 };

  try {
    const { leads, stages } = await readCrm(secrets);
    const db = createAdminClient();

    // Estado de cada oportunidad según las etapas que el equipo marcó como venta.
    const statuses = new Map(leads.map((l) => [l.externalId, crmStatusOf(l, secrets.won_stages)]));
    // Los que no son una oportunidad nueva: se guardan marcados y no entran en las métricas.
    const excluded = crmExclusions(leads, { since: secrets.since, excludedStages: secrets.excluded_stages });

    // Con planilla de ventas, ganada = tiene una venta en la planilla, y el monto
    // es el de esa venta (pesos y dólares por separado). Las etapas ganadas y los
    // presupuestos del CRM dejan de contar.
    const sales = secrets.sales_sheet
      ? await syncSales(db, clientId, secrets.sales_sheet.id, leads, excluded, secrets.sale_links)
      : null;
    // La venta cuenta el día de la primera confirmación de la planilla.
    const sold = new Map<string, { ars: number | null; usd: number | null; on: string }>();
    for (const sale of sales?.rows ?? []) {
      if (!sale.lead_external_id) continue;
      const total = sold.get(sale.lead_external_id) ?? { ars: null, usd: null, on: sale.confirmed_on };
      if (sale.amount_ars) total.ars = (total.ars ?? 0) + Number(sale.amount_ars);
      if (sale.amount_usd) total.usd = (total.usd ?? 0) + Number(sale.amount_usd);
      if (sale.confirmed_on < total.on) total.on = sale.confirmed_on;
      sold.set(sale.lead_external_id, total);
    }
    // En Odoo la fecha de carga del ticket no existe: se deduce de lo ya guardado.
    const ticketDates = !!secrets.won_by_amount && secrets.provider === "odoo";
    const now = new Date().toISOString();
    const stored = new Map<string | null, StoredLead>();
    const wonAt = (l: CrmLead) => {
      if (statuses.get(l.externalId) !== "won") return null;
      const fixed = secrets.won_overrides?.[l.externalId];
      if (!sales && !fixed && ticketDates) return ticketSaleDate(l, stored.get(l.externalId), now, soldByAmount.has(l.externalId));
      if (!sales && !fixed) return l.wonAt ?? amountWonAt.get(l.externalId) ?? null;
      const on = sales ? sold.get(l.externalId)?.on : fixed;
      // Mediodía de Argentina: el día no se corre al pasarlo a UTC y volver.
      return on ? `${on}T12:00:00-03:00` : null;
    };
    if (sales) {
      for (const l of leads) statuses.set(l.externalId, sold.has(l.externalId) ? "won" : l.lost ? "lost" : "open");
    }
    // Sin ventas en el CRM: lo que el CRM marca como ganado queda abierto.
    const salesOff = salesOutsideCrm(secrets);
    if (salesOff) for (const [id, status] of statuses) if (status === "won") statuses.set(id, "open");
    // Venta por monto cargado (won_by_amount), con la fecha de carga del monto.
    const amountWonAt = new Map<string, string>();
    const soldByAmount = new Set<string>();
    if (secrets.won_by_amount && !sales && !salesOff) {
      const byAmount = leads.filter((l) => wonByAmount(l, statuses.get(l.externalId)));
      for (const l of byAmount) {
        statuses.set(l.externalId, "won");
        soldByAmount.add(l.externalId);
      }
      if (secrets.provider === "kommo" && secrets.kommo && byAmount.length) {
        // Si falla, la venta queda con la fecha de creación (saleDay en lib/data.ts).
        const dates = await readKommoAmountDates(secrets.kommo, byAmount.map((l) => l.externalId)).catch((e) => {
          console.error("[crm] fecha del presupuesto", clientId, e instanceof Error ? e.message : e);
          return new Map<string, string>();
        });
        for (const [id, at] of dates) amountWonAt.set(id, at);
      }
    }
    // Una venta cuenta siempre como oportunidad del CRM (pedido del usuario): el
    // lead ganado no se excluye aunque sea de un contacto que ya estaba, repetido
    // o anterior al registro completo. Si no, la venta queda sin origen ni anuncio.
    for (const [id, status] of statuses) if (status === "won") excluded.delete(id);
    // Salvo con sales_since: la venta de un lead creado antes de ese día no cuenta
    // en ningún lado (vistas, agente y reportes leen los leads sin excluidos).
    const salesStart = secrets.sales_since ? Date.parse(`${secrets.sales_since}T00:00:00-03:00`) : null;
    if (salesStart !== null) {
      for (const l of leads) {
        if (statuses.get(l.externalId) === "won" && Date.parse(l.createdAt) < salesStart) excluded.set(l.externalId, "before_start");
      }
    }
    const counted = leads.filter((l) => !excluded.has(l.externalId));

    // Se conserva el id de los leads que ya estaban (el CRM manda external_id).
    // PostgREST corta en 1000 filas sin avisar: se lee de a páginas, porque un lead
    // que quede afuera se tomaría como nuevo y chocaría con el que ya existe.
    const existing: StoredLead[] = [];
    for (let from = 0; ; from += PAGE_SIZE) {
      const { data, error: readError } = await db
        .from("intranet_leads")
        .select(ticketDates ? "id, external_id, amount, won_at" : "id, external_id")
        .eq("client_id", clientId)
        .order("id")
        .range(from, from + PAGE_SIZE - 1)
        .returns<StoredLead[]>();
      if (readError) throw readError;
      existing.push(...(data ?? []));
      if ((data?.length ?? 0) < PAGE_SIZE) break;
    }

    const ids = new Map(existing.map((row) => [row.external_id, row.id]));
    for (const row of existing) stored.set(row.external_id, { ...row, amount: row.amount ?? null, won_at: row.won_at ?? null });

    // Anuncio de cada lead según el conjunto del envío del formulario (n8n): Meta
    // manda el nombre que el anuncio tenía al duplicarse. Es un extra: si falla,
    // queda el del CRM.
    const formAds = await formLeadAds(clientId, new Map(leads.map((l) => [l.externalId, l.createdAt]))).catch((e) => {
      console.error("[crm] envíos del formulario", clientId, e instanceof Error ? e.message : e);
      return new Map<string, string>();
    });

    if (leads.length) {
      const rows = leads.map((l) => ({
        id: ids.get(l.externalId) ?? randomUUID(),
        client_id: clientId,
        external_id: l.externalId,
        name: l.name,
        source: l.source,
        amount: sales ? (sold.get(l.externalId)?.ars ?? null) : salesOff ? null : l.amount,
        stage: l.stage,
        temperature: l.temperature,
        created_at: l.createdAt,
        // Columnas agregadas después (ver docs/sql/): si la base todavía no las
        // tiene, se guarda el resto en vez de perder el sync entero.
        status: statuses.get(l.externalId),
        owner: l.owner,
        ad: secrets.ad_overrides?.[l.externalId] ?? formAds.get(l.externalId) ?? aliasAd(l, secrets.ad_aliases),
        tags: l.tags,
        stage_changed_at: l.stageChangedAt,
        contact_created_at: l.contactCreatedAt,
        excluded: excluded.get(l.externalId) ?? null,
        // Solo la carga la planilla de ventas; sin ella queda vacía.
        amount_usd: sold.get(l.externalId)?.usd ?? null,
        won_at: wonAt(l),
      }));

      // Se sacan de a tandas, de la más nueva a la más vieja, así una migración
      // pendiente no se lleva puestas columnas que ya existen.
      const sinColumnas = (columnas: string[]) =>
        rows.map((row) => {
          const copia: Record<string, unknown> = { ...row };
          for (const columna of columnas) delete copia[columna];
          return copia;
        });
      // El choque se resuelve por (cliente, id del CRM) y no por id: si dos syncs
      // corren a la vez, los dos dan de alta el mismo lead nuevo con ids distintos,
      // y el segundo tiene que actualizarlo en vez de fallar.
      const upsert = (batch: Record<string, unknown>[]) =>
        db.from("intranet_leads").upsert(batch, { onConflict: "client_id,external_id" });
      // Columna inexistente: 42703 si responde Postgres, PGRST204 si PostgREST no
      // la tiene en su schema cache.
      const faltaColumna = (e: { code?: string } | null) => e?.code === "42703" || e?.code === "PGRST204";
      const tandas = [
        ["won_at"],
        ["amount_usd"],
        ["contact_created_at", "excluded"],
        ["stage_changed_at"],
        ["tags"],
        ["status", "owner", "ad"],
      ];
      let { error } = await upsert(rows);
      for (let n = 1; n <= tandas.length && faltaColumna(error); n++) {
        ({ error } = await upsert(sinColumnas(tandas.slice(0, n).flat())));
      }
      if (error) throw error;
    }

    // Lo que el CRM ya no devuelve (borrado o fuera del período) se saca.
    const vigentes = new Set(leads.map((l) => l.externalId));
    const sobran = existing.filter((row) => !vigentes.has(row.external_id ?? "")).map((row) => row.id);
    // Los ids van en la URL del DELETE: de a tandas, para no pasarse de largo.
    for (let i = 0; i < sobran.length; i += DELETE_BATCH) {
      const { error } = await db.from("intranet_leads").delete().in("id", sobran.slice(i, i + DELETE_BATCH));
      if (error) throw error;
    }

    // Snapshot del día: se reemplaza el de hoy si ya existía. Upsert y no borrar +
    // insertar: dos syncs a la vez (el refresco en segundo plano de dos solapas)
    // borraban los dos y el segundo insert chocaba con el unique (client_id, as_of).
    const today = todayISO();
    const cerradas = counted.filter((l) => statuses.get(l.externalId) !== "open").length;
    const ganadas = counted.filter((l) => statuses.get(l.externalId) === "won").length;
    const { error: snapshotError } = await db.from("intranet_crm_snapshot").upsert({
      id: randomUUID(),
      client_id: clientId,
      pipeline_value: counted
        .filter((l) => statuses.get(l.externalId) === "open")
        .reduce((total, l) => total + (l.amount ?? 0), 0),
      leads_count: counted.length,
      // Sobre las cerradas: qué porcentaje se ganó.
      conversion_rate: cerradas ? (ganadas * 100) / cerradas : 0,
      // WhatsApp es otra integración; acá no hay dato.
      active_chats: 0,
      as_of: today,
    }, { onConflict: "client_id,as_of" });
    if (snapshotError) throw snapshotError;

    // Actividad de los chats: nunca tira, así un problema ahí no pierde el sync.
    const chats = secrets.provider === "kommo" && secrets.kommo ? await syncKommoChats(clientId, secrets.kommo, leads) : null;
    // Historial de etapas: tampoco tira.
    const stageHistory =
      secrets.provider === "kommo" && secrets.kommo
        ? await syncKommoStages(clientId, secrets.kommo)
        : secrets.provider === "odoo" && secrets.odoo
          ? await syncOdooStages(clientId, secrets.odoo)
          : null;
    // Texto de los chats (Chats API): un rato por corrida, sigue en la próxima. Sin
    // la Chats API se saltea solo. Tampoco tira.
    const texts =
      secrets.provider === "kommo" && secrets.kommo && !secrets.demo
        ? await syncKommoMessages(clientId, secrets.kommo, { budgetMs: MESSAGE_BUDGET_MS })
        : null;

    // Sobre los secrets de ahora, no los del arranque: el sync tarda hasta un minuto
    // y lo que se configuró mientras tanto (alias, cruces, etapas) se perdía. Si
    // mientras tanto se desconectó el CRM, no se vuelven a guardar.
    const current = await getCrmSecrets(clientId);
    if (!current) return { clientId, ok: true, leads: counted.length };
    await saveCrmSecrets(clientId, {
      ...current,
      stage_order: stages.length ? stages : secrets.stage_order,
      synced_at: new Date().toISOString(),
      sync_error: null,
      chat_error: chats?.error ?? null,
      stage_error: stageHistory?.error ?? null,
      message_error: texts?.error ?? null,
      ...(sales ? { sales_error: sales.error, sales_stats: sales.stats ?? secrets.sales_stats } : {}),
      ...(sales && sales.quotesError !== undefined ? { quotes_error: sales.quotesError } : {}),
    });
    return { clientId, ok: true, leads: counted.length };
  } catch (e) {
    const detail = e instanceof Error ? e.message : ((e as { message?: string })?.message ?? "");
    console.error("[crm] sync", clientId, detail || e);
    const message = detail || "No se pudo leer el CRM.";
    const current = await getCrmSecrets(clientId).catch(() => null);
    if (current) await saveCrmSecrets(clientId, { ...current, sync_error: message }).catch(() => {});
    return { clientId, ok: false, leads: 0, error: message };
  }
}

export async function syncAllCrmClients(): Promise<CrmSyncResult[]> {
  const { data, error } = await createAdminClient()
    .from("intranet_client_integrations")
    .select("client_id")
    .eq("provider", "crm")
    .eq("connected", true)
    .returns<{ client_id: string }[]>();
  if (error) throw error;

  const results: CrmSyncResult[] = [];
  for (const row of data ?? []) results.push(await syncCrmClient(row.client_id));
  return results;
}

// Igual que en Meta: la primera vez se espera, después se refresca en segundo plano.
export async function prepareCrmView(clientId: string) {
  const secrets = await getCrmSecrets(clientId);
  if (!secrets || secrets.demo) return secrets;

  if (!secrets.synced_at) {
    await syncCrmClient(clientId);
    return getCrmSecrets(clientId);
  }
  if (Date.now() - Date.parse(secrets.synced_at) > STALE_MS) after(() => syncCrmClient(clientId));
  return secrets;
}
