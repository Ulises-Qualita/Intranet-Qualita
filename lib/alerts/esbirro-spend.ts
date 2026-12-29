// Aviso por Telegram cuando un esbirro pasa cada US$ 10 de gasto en el mes (10,
// 20, 30…). Solo server. Se revisa al terminar cada pedido (app/api/esbirrillos) y
// en el cron, que reintenta lo que no se haya podido mandar.
//
// El gasto es el estimado de Administración → Gastos (intranet_agent_usage), por
// mes calendario en hora argentina: el mes nuevo arranca de cero.
import { ESBIRROS, esbirroOf } from "../esbirros-shared";
import { dollars, integer, todayISO } from "../format";
import { monthName } from "../period";
import { createAdminClient } from "../supabase/server";
import { telegramConfigured, tgEscape } from "../telegram";
import { alertRecipients, deliver } from "./run";

export const SPEND_STEP_USD = 10;

// El último escalón alcanzado: 0 si todavía no llegó a los 10, 20 con 27,30.
export const spendStep = (cost: number) => Math.floor((cost + 1e-6) / SPEND_STEP_USD) * SPEND_STEP_USD;

export const spendKey = (esbirro: string, month: string, step: number) => `esbirro:${esbirro}:${month}:${step}`;

export function spendMessage(esbirro: string, month: string, cost: number, uses: number) {
  const e = esbirroOf(esbirro);
  const step = spendStep(cost);
  const who = e ? `${e.nick} (${e.agent})` : esbirro;
  const title = `${who} superó los ${dollars(step)}`;
  const url = (process.env.APP_URL ?? "").replace(/\/$/, "");
  const html =
    `💸 <b>${tgEscape(title)}</b>\n` +
    `Lleva ${dollars(cost, 2)} gastados en ${monthName(month).toLowerCase()}, en ${integer(uses)} ${uses === 1 ? "pedido" : "pedidos"}. ` +
    `El próximo aviso es a los ${dollars(step + SPEND_STEP_USD)}.` +
    (url ? `\n<a href="${url}/admin/gastos">Ver gastos</a>` : "");
  return { title, html };
}

type Db = ReturnType<typeof createAdminClient>;

async function monthSpend(db: Db, month: string, only?: string) {
  const totals = new Map<string, { cost: number; uses: number }>();
  const PAGE = 1000;
  for (let page = 0; ; page++) {
    let query = db
      .from("intranet_agent_usage")
      .select("esbirro, cost_usd")
      .eq("kind", "esbirro")
      .gte("created_at", new Date(`${month}-01T00:00:00-03:00`).toISOString());
    query = only ? query.eq("esbirro", only) : query.not("esbirro", "is", null);
    const { data, error } = await query
      .order("created_at")
      .order("id")
      .range(page * PAGE, page * PAGE + PAGE - 1)
      .returns<{ esbirro: string; cost_usd: string | number }[]>();
    if (error) throw error;
    for (const row of data ?? []) {
      const t = totals.get(row.esbirro) ?? { cost: 0, uses: 0 };
      totals.set(row.esbirro, { cost: t.cost + (Number(row.cost_usd) || 0), uses: t.uses + 1 });
    }
    if (!data || data.length < PAGE) return totals;
  }
}

// only: el esbirro que acaba de responder; sin él, todos. Si de un pedido al otro
// se saltea un escalón, va un solo aviso con el más alto. Devuelve cuántos mandó.
export async function esbirroSpendAlerts(only?: string): Promise<number> {
  if (!telegramConfigured()) return 0;
  const db = createAdminClient();
  const month = todayISO().slice(0, 7);
  const totals = await monthSpend(db, month, only);
  let sent = 0;
  for (const { key: esbirro } of ESBIRROS) {
    const total = totals.get(esbirro);
    const step = total ? spendStep(total.cost) : 0;
    if (!total || !step) continue;

    // La fila se crea antes de mandar: key es única, así que dos pedidos que
    // terminan a la vez no avisan dos veces. Va cerrada (no es algo que "se arregle").
    const key = spendKey(esbirro, month, step);
    const { title, html } = spendMessage(esbirro, month, total.cost, total.uses);
    const { error } = await db
      .from("intranet_alerts")
      .insert({ key, type: "esbirro", active: false, title, message: html, last_sent_at: new Date().toISOString() });
    if (error?.code === "23505") continue; // ya se avisó
    if (error) throw error;

    const delivered = await alertRecipients()
      .then((r) => deliver(r.esbirro, html))
      .catch((e) => {
        console.error("[alertas] gasto de esbirro", e);
        return 0;
      });
    if (delivered) sent += 1;
    // No le llegó a nadie: se libera para reintentar en el próximo pedido o en el cron.
    else await db.from("intranet_alerts").delete().eq("key", key);
  }
  return sent;
}
