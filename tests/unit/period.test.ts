import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  customPeriod,
  lastDays,
  monthPeriod,
  monthShortcuts,
  periodPhrase,
  periodQuery,
  previousPeriod,
  readPeriod,
  shiftDate,
  versusLabel,
} from "@/lib/period";

// 15 de octubre de 2026, 15 h en Argentina.
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-10-15T18:00:00Z"));
});
afterEach(() => vi.useRealTimers());

describe("shiftDate", () => {
  it("cruza meses y años", () => {
    expect(shiftDate("2026-01-01", 1)).toBe("2025-12-31");
    expect(shiftDate("2024-03-01", 1)).toBe("2024-02-29");
    expect(shiftDate("2026-10-15", -20)).toBe("2026-11-04");
  });
});

describe("monthPeriod", () => {
  it("mes actual: hasta hoy", () => {
    expect(monthPeriod("2026-10")).toMatchObject({ since: "2026-10-01", until: "2026-10-15", month: "2026-10", label: "octubre" });
  });
  it("mes pasado: entero", () => {
    expect(monthPeriod("2026-02")).toMatchObject({ since: "2026-02-01", until: "2026-02-28" });
  });
  it("otro año lleva el año en la etiqueta", () => {
    expect(monthPeriod("2025-12").label).toBe("diciembre 2025");
  });
});

describe("monthShortcuts", () => {
  it("los últimos tres meses, del más viejo al actual", () => {
    expect(monthShortcuts()).toEqual([
      { month: "2026-08", label: "Agosto" },
      { month: "2026-09", label: "Septiembre" },
      { month: "2026-10", label: "Octubre" },
    ]);
  });
  it("en enero cruza el año", () => {
    vi.setSystemTime(new Date("2026-01-10T15:00:00Z"));
    expect(monthShortcuts().map((s) => s.month)).toEqual(["2025-11", "2025-12", "2026-01"]);
  });
});

describe("previousPeriod", () => {
  it("mes en curso: mismos días del anterior", () => {
    const prev = previousPeriod(monthPeriod("2026-10"));
    expect(prev).toMatchObject({ since: "2026-09-01", until: "2026-09-15", month: null });
    expect(versusLabel(monthPeriod("2026-10"))).toBe("vs. mismos días de septiembre");
  });
  it("mes cerrado: el anterior entero", () => {
    const prev = previousPeriod(monthPeriod("2026-09"));
    expect(prev).toMatchObject({ since: "2026-08-01", until: "2026-08-31", month: "2026-08" });
    expect(versusLabel(monthPeriod("2026-09"))).toBe("vs. agosto");
  });
  it("31 de marzo en curso contra febrero: no se pasa del último día", () => {
    vi.setSystemTime(new Date("2026-03-30T15:00:00Z"));
    expect(previousPeriod(monthPeriod("2026-03"))).toMatchObject({ since: "2026-02-01", until: "2026-02-28" });
  });
  it("rango: el tramo anterior del mismo largo", () => {
    const p = customPeriod("2026-09-10", "2026-09-19");
    expect(previousPeriod(p)).toMatchObject({ since: "2026-08-31", until: "2026-09-09" });
  });
  it("últimos N días", () => {
    const prev = previousPeriod(lastDays(30));
    expect(prev.until).toBe("2026-09-14");
    expect(versusLabel(lastDays(30))).toBe("vs. 30 días anteriores");
  });
});

describe("customPeriod", () => {
  it("ordena los extremos y no pasa de hoy", () => {
    expect(customPeriod("2026-10-20", "2026-10-01")).toMatchObject({ since: "2026-10-01", until: "2026-10-15" });
    expect(customPeriod("2026-11-01", "2026-12-01")).toMatchObject({ since: "2026-10-15", until: "2026-10-15" });
  });
});

describe("readPeriod", () => {
  it("sin nada: mes actual", () => {
    expect(readPeriod({}).month).toBe("2026-10");
  });
  it("mes válido", () => {
    expect(readPeriod({ mes: "2026-08" }).month).toBe("2026-08");
  });
  it("mes futuro o mal formado cae en el actual", () => {
    expect(readPeriod({ mes: "2026-11" }).month).toBe("2026-10");
    expect(readPeriod({ mes: "2026-13" }).month).toBe("2026-10");
    expect(readPeriod({ mes: "<script>" }).month).toBe("2026-10");
  });
  it("dias: entre 1 y 366", () => {
    expect(readPeriod({ dias: "30" }).days).toBe(30);
    expect(readPeriod({ dias: "0" }).month).toBe("2026-10");
    expect(readPeriod({ dias: "999" }).month).toBe("2026-10");
    expect(readPeriod({ dias: "1.5" }).month).toBe("2026-10");
  });
  it("desde/hasta tiene prioridad", () => {
    expect(readPeriod({ mes: "2026-08", desde: "2026-09-01", hasta: "2026-09-10" })).toMatchObject({ since: "2026-09-01", until: "2026-09-10", days: null });
  });
});

describe("periodQuery / periodPhrase", () => {
  it("ida y vuelta por la URL", () => {
    for (const p of [monthPeriod("2026-09"), lastDays(7), customPeriod("2026-09-01", "2026-09-10")]) {
      const q = Object.fromEntries(new URLSearchParams(periodQuery(p)));
      const back = readPeriod(q);
      expect([back.since, back.until]).toEqual([p.since, p.until]);
    }
  });
  it("frases", () => {
    expect(periodPhrase(monthPeriod("2026-09"))).toBe("en septiembre");
    expect(periodPhrase(lastDays(30))).toBe("en los últimos 30 días");
  });
});
