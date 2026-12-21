import { afterEach, describe, expect, it, vi } from "vitest";
import { groupUsageByMonth, lastMonths } from "@/lib/agent/usage";

describe("historial de gasto de IA", () => {
  afterEach(() => vi.useRealTimers());

  it("lastMonths: los últimos meses en hora argentina, del más viejo al actual", () => {
    vi.useFakeTimers();
    // 1/1 a las 01:00 UTC todavía es 31/12 en Argentina.
    vi.setSystemTime(new Date("2027-01-01T01:00:00Z"));
    expect(lastMonths(3)).toEqual(["2026-10", "2026-11", "2026-12"]);
  });

  it("groupUsageByMonth: por mes, caso de uso y usuario; sin tipo cuenta como agente", () => {
    const h = groupUsageByMonth(
      [
        { kind: "agente", user_id: "a", cost_usd: "0.5", created_at: "2026-11-10T12:00:00Z" },
        { kind: "reporte", user_id: "b", cost_usd: 2, created_at: "2026-12-01T02:00:00Z" }, // 30/11 en AR
        { kind: null, user_id: "a", cost_usd: 1, created_at: "2026-12-05T12:00:00Z" },
        { kind: "agente", user_id: "a", cost_usd: 9, created_at: "2026-08-05T12:00:00Z" }, // fuera
      ],
      ["2026-11", "2026-12"],
    );
    expect(h.total).toEqual({ costUsd: 3.5, usos: 3 });
    expect(h.months[0].total).toEqual({ costUsd: 2.5, usos: 2 });
    expect(h.months[0].byKind.reporte).toEqual({ costUsd: 2, usos: 1 });
    expect(h.months[0].usersByKind.reporte).toEqual([{ userId: "b", costUsd: 2, usos: 1 }]);
    expect(h.months[0].usersByKind.agente).toEqual([{ userId: "a", costUsd: 0.5, usos: 1 }]);
    expect(h.months[1].usersByKind.agente).toEqual([{ userId: "a", costUsd: 1, usos: 1 }]);
    expect(h.months[1].byKind.agente).toEqual({ costUsd: 1, usos: 1 });
  });

  it("groupUsageByMonth: los esbirrillos por robot; sin esbirro, sin identificar", () => {
    const h = groupUsageByMonth(
      [
        { kind: "esbirro", esbirro: "web", user_id: "a", cost_usd: "0.4", created_at: "2026-12-10T15:00:00Z" },
        { kind: "esbirro", esbirro: "web", user_id: "b", cost_usd: 0.1, created_at: "2026-12-11T15:00:00Z" },
        { kind: "esbirro", esbirro: "seo", user_id: "a", cost_usd: 0.2, created_at: "2026-12-12T15:00:00Z" },
        { kind: "esbirro", user_id: "a", cost_usd: 0.3, created_at: "2026-12-01T15:00:00Z" },
        { kind: "agente", esbirro: "web", user_id: "a", cost_usd: 9, created_at: "2026-12-01T15:00:00Z" },
      ],
      ["2026-12"],
    );
    const m = h.months[0];
    expect(m.byEsbirro.web.usos).toBe(2);
    expect(m.byEsbirro.web.costUsd).toBeCloseTo(0.5);
    expect(m.byEsbirro.seo).toEqual({ costUsd: 0.2, usos: 1 });
    expect(m.byEsbirro[""]).toEqual({ costUsd: 0.3, usos: 1 });
    expect(m.byKind.esbirro.usos).toBe(4);
  });
});
