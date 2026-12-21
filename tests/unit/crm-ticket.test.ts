import { describe, expect, it } from "vitest";
import { ticketSaleDate, wonByAmount } from "@/lib/crm-shared";

const NOW = "2026-12-21T15:00:00.000Z";
const lead = { createdAt: "2026-12-09T21:00:56Z", wonAt: null as string | null };

describe("ventas por monto (won_by_amount)", () => {
  it("cuenta un lead abierto con ticket, no el ingreso esperado ni las perdidas", () => {
    expect(wonByAmount({ amount: 4180548, hasTicket: true }, "open")).toBe(true);
    expect(wonByAmount({ amount: 4180548, hasTicket: false }, "open")).toBe(false);
    expect(wonByAmount({ amount: null, hasTicket: false }, "open")).toBe(false);
    expect(wonByAmount({ amount: 4180548, hasTicket: true }, "lost")).toBe(false);
  });
  it("Kommo no informa hasTicket: alcanza con el monto", () => {
    expect(wonByAmount({ amount: 1000 }, "open")).toBe(true);
  });
});

describe("fecha de la venta por ticket en Odoo", () => {
  it("ticket cargado entre dos lecturas: el día en que se vio", () => {
    expect(ticketSaleDate(lead, { amount: null, won_at: null }, NOW, true)).toBe(NOW);
  });
  it("ya tenía ticket o es un lead nuevo: la creación", () => {
    expect(ticketSaleDate(lead, { amount: 100, won_at: null }, NOW, true)).toBe(lead.createdAt);
    expect(ticketSaleDate(lead, undefined, NOW, true)).toBe(lead.createdAt);
  });
  it("no cambia de mes al pasar después a una etapa ganada", () => {
    const stored = { amount: 100, won_at: "2026-12-09T21:00:56+00:00" };
    expect(ticketSaleDate({ ...lead, wonAt: "2027-01-05T12:00:00Z" }, stored, NOW, true)).toBe(stored.won_at);
  });
  it("etapa ganada, sin ticket y sin fecha en el historial: no se le inventa la de hoy", () => {
    expect(ticketSaleDate(lead, { amount: null, won_at: null }, NOW, false)).toBeNull();
  });
  it("una venta común conserva la fecha de su etapa", () => {
    const wonAt = "2026-10-07T16:11:15Z";
    expect(ticketSaleDate({ ...lead, wonAt }, { amount: 100, won_at: wonAt }, NOW, false)).toBe(wonAt);
  });
});
