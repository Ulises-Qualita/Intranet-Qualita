// Cotizaciones de la planilla de ventas (intranet_crm_quotes), por fecha de
// cotización. Lógica pura: la lectura está en lib/data.ts (getQuotes).

export type QuoteStatus = "confirmed" | "rejected" | "open";

export type Quote = {
  quote: string;
  quoted_on: string;
  status: QuoteStatus;
  amount_ars: number | null;
  amount_usd: number | null;
  // Número de proyecto si se confirmó (el project de la venta).
  project: string | null;
  // Tipo de mueble y vendedor, como los cargan en la planilla.
  kind: string | null;
  seller: string | null;
};

// Una cotización sin definir con su lead (lib/pending-quotes.ts). Solo del equipo.
export type PendingQuote = Pick<Quote, "quote" | "quoted_on" | "amount_ars" | "amount_usd" | "kind" | "seller"> & {
  usd_suspicious: boolean;
  // Presupuesto por hacer (isToDo).
  todo: boolean;
  customer: string | null;
  // "Respuesta del Cliente" de la planilla.
  note: string | null;
  // null si no se encontró en el CRM. chat: el último mensaje y si es del cliente.
  lead: { id: string; stage: string | null; chat: { at: string; waiting: boolean } | null } | null;
};

// Color de la nota del vendedor en "Ver pendientes", por palabras (es texto libre):
// "present" = hay que presentarla, "fix" = falta algo para cerrarla, "later" = el
// cliente la dejó para más adelante. Lo demás, sin color.
export type NoteTone = "present" | "fix" | "later" | "plain";

const LATER = /futur|mas adelante|retom|enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre/;

export function noteTone(note: string): NoteTone {
  const text = note.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  if (/\bpresenta(r|cion)\b/.test(text)) return "present";
  if (/\bfaltan?\b|\bactualizar\b|\bmodificacion|\brecotizar\b/.test(text)) return "fix";
  return LATER.test(text) ? "later" : "plain";
}

// Por encima de esto, el monto en dólares son pesos cargados en la columna
// equivocada (Arteplac: 17 de unas 3.490, de 161.010 a 14.000.000; las demás no
// pasan de 63.000). La cotización se cuenta, pero esos dólares no se suman.
export const QUOTE_USD_MAX = 100_000;

export const quoteUsd = (q: Quote) => (q.amount_usd !== null && q.amount_usd <= QUOTE_USD_MAX ? q.amount_usd : 0);

// Prefijo de la clave de una fila sin número de cotización (readQuotes).
export const NO_NUMBER = "fila-";

// Presupuesto por hacer: anotado en la planilla, todavía sin número ni precio. No es
// una cotización realizada.
export const isToDo = (q: Quote) => q.status === "open" && q.quote.startsWith(NO_NUMBER) && !q.amount_ars && !q.amount_usd;

const totals = (list: Quote[]) => ({
  count: list.length,
  ars: list.reduce((t, q) => t + (q.amount_ars ?? 0), 0),
  usd: list.reduce((t, q) => t + quoteUsd(q), 0),
  list,
});

export function quotesPeriod(quotes: Quote[], { since, until }: { since: string; until: string }) {
  const all = quotes.filter((q) => q.quoted_on >= since && q.quoted_on <= until);
  const list = all.filter((q) => !isToDo(q));
  return {
    ...totals(list),
    // Presupuestos por hacer: no entran en ninguna de las demás cuentas.
    todo: all.length - list.length,
    confirmed: list.filter((q) => q.status === "confirmed").length,
    // Ni confirmadas ni rechazadas.
    open: totals(list.filter((q) => q.status === "open")),
    // Sin precio en ninguna moneda: cuentan en la cantidad, no en el total.
    unpriced: list.filter((q) => !q.amount_ars && !q.amount_usd).length,
    // Con los dólares descartados por QUOTE_USD_MAX.
    suspicious: list.filter((q) => (q.amount_usd ?? 0) > QUOTE_USD_MAX).length,
  };
}

// De las ventas de un período, cuántas se cotizaron en ese mismo período y cuántas
// antes. Una venta sin cotización fechada (o cotizada después) no entra en ninguna.
export function salesByQuoteDate(projects: string[], quotes: Quote[], { since, until }: { since: string; until: string }) {
  const quotedOn = new Map(quotes.filter((q) => q.project).map((q) => [q.project, q.quoted_on]));
  let same = 0;
  let earlier = 0;
  for (const project of projects) {
    const day = quotedOn.get(project);
    if (!day || day > until) continue;
    if (day >= since) same++;
    else earlier++;
  }
  return { same, earlier };
}
