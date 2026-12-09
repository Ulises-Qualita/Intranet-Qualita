import { describe, expect, it } from "vitest";
import { compare } from "@/lib/compare";
import { goalFor, parseAmount, parseBillingGoals } from "@/lib/billing-goals";

const fmt = (v: number) => String(v);
const opts = (better: "up" | "down" | "neutral") => ({ better, format: fmt, versus: "vs. septiembre" });

describe("compare", () => {
  it("sin contra qué comparar devuelve null", () => {
    expect(compare(null, 10, opts("up"))).toBeNull();
    expect(compare(10, null, opts("up"))).toBeNull();
    expect(compare(10, 0, opts("up"))).toBeNull();
    expect(compare(NaN, 10, opts("up"))).toBeNull();
    expect(compare(10, Infinity, opts("up"))).toBeNull();
  });
  it("subir es bueno para leads", () => {
    expect(compare(120, 100, opts("up"))).toMatchObject({ dir: "up", tone: "up", label: "20%", detail: "vs. septiembre: 100" });
  });
  it("subir es malo para el CPL", () => {
    expect(compare(120, 100, opts("down"))).toMatchObject({ dir: "up", tone: "down" });
    expect(compare(80, 100, opts("down"))).toMatchObject({ dir: "down", tone: "up" });
  });
  it("el gasto va sin color", () => {
    expect(compare(200, 100, opts("neutral"))).toMatchObject({ dir: "up", tone: "flat" });
  });
  it("menos de 0,5% es sin cambio", () => {
    expect(compare(100.4, 100, opts("up"))).toMatchObject({ dir: "flat", tone: "flat" });
  });
  it("decimales: uno por debajo de 10%", () => {
    expect(compare(104.25, 100, opts("up"))!.label).toBe("4,3%");
    expect(compare(112.6, 100, opts("up"))!.label).toBe("13%");
  });
  it("anterior negativo: usa el valor absoluto", () => {
    expect(compare(-50, -100, opts("up"))).toMatchObject({ dir: "up", label: "50%" });
  });
});

describe("parseAmount", () => {
  it.each([
    ["5.000.000", 5_000_000],
    ["$ 5000000", 5_000_000],
    ["5000000,50", 5_000_001],
    ["1.000", 1000],
    ["  $1.234.567,4 ", 1_234_567],
  ])("%s → %d", (text, value) => expect(parseAmount(text)).toBe(value));
  it("vacío es null", () => {
    expect(parseAmount("")).toBeNull();
    expect(parseAmount(" $ ")).toBeNull();
  });
  it.each(["0", "-5", "12.34", "1.00.000", "abc", "1e9", "99999999999999"])("%s es inválido", (text) =>
    expect(parseAmount(text)).toBe("invalid"),
  );
});

describe("billing goals", () => {
  it("parse filtra meses y montos malos", () => {
    expect(parseBillingGoals({ "2026-09": 100, "2026-13": 5, x: 1, "2026-10": -1, "2026-11": "200" })).toEqual({ "2026-09": 100 });
    expect(parseBillingGoals([1, 2])).toEqual({});
    expect(parseBillingGoals(null)).toEqual({});
  });
  it("un mes sin objetivo hereda el último cargado antes", () => {
    const goals = { "2026-06": 100, "2026-09": 300 };
    expect(goalFor(goals, "2026-05")).toBeNull();
    expect(goalFor(goals, "2026-06")).toEqual({ amount: 100, from: "2026-06" });
    expect(goalFor(goals, "2026-08")).toEqual({ amount: 100, from: "2026-06" });
    expect(goalFor(goals, "2026-12")).toEqual({ amount: 300, from: "2026-09" });
  });
});
