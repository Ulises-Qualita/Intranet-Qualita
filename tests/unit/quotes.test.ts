import { describe, expect, it } from "vitest";
import { noteTone, type Quote, quotesPeriod, salesByQuoteDate } from "@/lib/quotes";

const q = (quote: string, quoted_on: string, over: Partial<Quote> = {}): Quote => ({
  quote,
  quoted_on,
  status: "open",
  amount_ars: null,
  amount_usd: null,
  project: null,
  kind: null,
  seller: null,
  ...over,
});
const diciembre = { since: "2026-12-01", until: "2026-12-22" };

const quotes = [
  q("1", "2026-11-28", { status: "confirmed", project: "2026-1", amount_ars: 500 }),
  q("2", "2026-12-01", { status: "confirmed", project: "2026-2", amount_ars: 1000, amount_usd: 200 }),
  q("3", "2026-12-22", { amount_ars: 3000 }),
  q("4", "2026-12-10", { status: "rejected", amount_usd: 100 }),
  q("5", "2026-12-11"),
  q("6", "2026-12-12", { amount_ars: 10, amount_usd: 14_000_000 }),
  q("fila-90", "2026-12-21"),
  q("fila-91", "2026-12-21", { status: "rejected", amount_ars: 0 }),
  q("7", "2026-12-23", { amount_ars: 9999, status: "confirmed", project: "2026-7" }),
];

describe("quotesPeriod", () => {
  const p = quotesPeriod(quotes, diciembre);
  it("cuenta por fecha de cotización, con los extremos incluidos", () => {
    expect(p.count).toBe(6);
    expect(p.confirmed).toBe(1);
  });
  it("suma cada moneda por separado, sin los dólares que son pesos mal cargados", () => {
    expect([p.ars, p.usd, p.suspicious, p.unpriced]).toEqual([4010, 300, 1, 2]);
  });
  it("un presupuesto por hacer (sin número ni precio) no cuenta como cotización", () => {
    expect(p.todo).toBe(1);
    expect(p.list.some((x) => x.quote === "fila-90")).toBe(false);
  });
  it("sin definir no incluye confirmadas ni rechazadas", () => {
    expect([p.open.count, p.open.ars, p.open.usd]).toEqual([3, 3010, 0]);
  });
});

describe("noteTone", () => {
  it("clasifica las notas reales de la planilla", () => {
    expect(["presentar mañana", "Presentación", "Presentar entre lunes y martes"].map(noteTone)).toEqual(["present", "present", "present"]);
    expect(["Faltan medidas", "actualizar/obra futura", "Ver modificaciones"].map(noteTone)).toEqual(["fix", "fix", "fix"]);
    expect(["Más adelante", "Futuro para cerrar en abril", "Diciembre"].map(noteTone)).toEqual(["later", "later", "later"]);
    expect(["Licitacion", "x6", "presupuesto comun"].map(noteTone)).toEqual(["plain", "plain", "plain"]);
  });
});

describe("salesByQuoteDate", () => {
  it("separa las cotizadas en el período de las anteriores", () => {
    expect(salesByQuoteDate(["2026-1", "2026-2", "2026-7", "2026-99"], quotes, diciembre)).toEqual({ same: 1, earlier: 1 });
  });
});
