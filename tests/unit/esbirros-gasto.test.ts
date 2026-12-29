import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ usage: [] as { esbirro: string; cost_usd: string }[], alerts: new Set<string>() }));
const deliver = vi.hoisted(() => vi.fn<(to: unknown, html: string) => Promise<number>>(async () => 1));

vi.mock("@/lib/alerts/run", () => ({ deliver, alertRecipients: async () => ({ esbirro: [{ profileId: "u", chatId: 1 }] }) }));
vi.mock("@/lib/supabase/server", () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      if (table === "intranet_alerts") {
        return {
          insert: async ({ key }: { key: string }) => {
            if (db.alerts.has(key)) return { error: { code: "23505" } };
            db.alerts.add(key);
            return { error: null };
          },
          delete: () => ({ eq: async (_: string, key: string) => void db.alerts.delete(key) }),
        };
      }
      let rows = db.usage;
      const q = {
        select: () => q,
        gte: () => q,
        not: () => q,
        order: () => q,
        eq: (col: string, v: string) => {
          if (col === "esbirro") rows = rows.filter((r) => r.esbirro === v);
          return q;
        },
        range: () => q,
        returns: async () => ({ data: rows, error: null }),
      };
      return q;
    },
  }),
}));

import { esbirroSpendAlerts, spendMessage, spendStep } from "@/lib/alerts/esbirro-spend";
import { esbirroOf } from "@/lib/esbirros-shared";

describe("aviso de gasto por esbirro", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-29T15:00:00Z"));
    vi.stubEnv("TELEGRAM_BOT_TOKEN", "x");
    db.usage = [];
    db.alerts.clear();
    deliver.mockClear();
  });

  it("escalones de a US$ 10", () => {
    expect([0, 9.99, 10, 19.99, 27.3, 104].map(spendStep)).toEqual([0, 0, 10, 10, 20, 100]);
  });

  it("el mensaje dice qué esbirro es, cuánto lleva y cuándo vuelve a avisar", () => {
    const { html } = spendMessage("seo", "2026-12", 20.456, 37);
    expect(html).toContain(esbirroOf("seo")!.nick);
    expect(html).toMatch(/superó los U\$D 20/);
    expect(html).toContain("20,46");
    expect(html).toContain("diciembre");
    expect(html).toContain("U$D 30");
  });

  it("avisa una vez por escalón y cada esbirro va por separado", async () => {
    db.usage = [{ esbirro: "seo", cost_usd: "6" }, { esbirro: "web", cost_usd: "6" }];
    expect(await esbirroSpendAlerts()).toBe(0); // 12 entre los dos: ninguno llegó
    db.usage.push({ esbirro: "seo", cost_usd: "5" });
    expect(await esbirroSpendAlerts("seo")).toBe(1);
    expect(await esbirroSpendAlerts("seo")).toBe(0);
    db.usage.push({ esbirro: "seo", cost_usd: "21" }); // de 11 a 32: solo el de 30
    expect(await esbirroSpendAlerts("seo")).toBe(1);
    expect(deliver.mock.calls.at(-1)![1]).toMatch(/superó los U\$D 30/);
  });

  it("si no le llegó a nadie, lo reintenta", async () => {
    db.usage = [{ esbirro: "seo", cost_usd: "11" }];
    deliver.mockResolvedValueOnce(0);
    expect(await esbirroSpendAlerts()).toBe(0);
    expect(await esbirroSpendAlerts()).toBe(1);
  });
});
