import { describe, expect, it } from "vitest";
import { type PlanCard, PLAN_MAX, columnCards, parsePlanFields, setStep, stepsProgress } from "@/lib/it-plan";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const base = { title: " Tarjeta ", description: " ", status: "todo", priority: "media", assignee_id: "", due_date: "", steps: [] };
const card = (id: string, over: Partial<PlanCard> = {}): PlanCard => ({
  id, title: id, description: null, status: "todo", priority: "media", assignee_id: null, due_date: null, steps: [], updated_at: "2026-12-23T12:00:00Z", ...over,
});

describe("plan de acción de IT", () => {
  it("limpia los campos y deja en null los opcionales vacíos", () => {
    expect(parsePlanFields({ ...base, otro: 1 })).toEqual({
      fields: { title: "Tarjeta", description: null, status: "todo", priority: "media", assignee_id: null, due_date: null, steps: [] },
    });
    expect(parsePlanFields({ ...base, assignee_id: A, due_date: "2028-02-29" })).toMatchObject({ fields: { assignee_id: A, due_date: "2028-02-29" } });
  });

  it("rechaza lo que no es válido", () => {
    const bad = [
      null, {}, { ...base, title: "  " }, { ...base, title: "x".repeat(PLAN_MAX.title + 1) },
      { ...base, description: "x".repeat(PLAN_MAX.description + 1) }, { ...base, status: "archivado" }, { ...base, priority: "urgente" },
      { ...base, assignee_id: "yo" }, { ...base, due_date: "2026-02-30" }, { ...base, due_date: "23/12/2026" }, { ...base, due_date: 5 },
      { ...base, steps: [{ id: A, text: "x".repeat(PLAN_MAX.step + 1) }] },
      { ...base, steps: Array.from({ length: PLAN_MAX.steps + 1 }, () => ({ text: "paso" })) },
    ];
    for (const b of bad) expect(parsePlanFields(b)).toHaveProperty("error");
  });

  it("descarta pasos vacíos y no repite ids", () => {
    const r = parsePlanFields({ ...base, steps: [null, { id: A, text: " uno ", done: true }, { id: B, text: " " }, { id: A, text: "dos", done: "sí" }] });
    if ("error" in r) throw new Error(r.error);
    expect(r.fields.steps.map((s) => [s.text, s.done])).toEqual([["uno", true], ["dos", false]]);
    expect(r.fields.steps[0].id).toBe(A);
    expect(r.fields.steps[1].id).not.toBe(A);
  });

  it("tilda un paso y calcula el avance", () => {
    const steps = [{ id: A, text: "uno", done: false }, { id: B, text: "dos", done: false }, { id: "c", text: "tres", done: false }];
    expect(stepsProgress(setStep(steps, B, true))).toEqual({ done: 1, total: 3, percent: 33 });
    expect(steps[1].done).toBe(false);
    expect(stepsProgress([])).toEqual({ done: 0, total: 0, percent: 0 });
  });

  it("ordena por prioridad y fecha; en Terminado, lo último primero", () => {
    const cards = [
      card("baja", { priority: "baja", due_date: "2026-01-01" }), card("sin fecha", { priority: "alta" }),
      card("con fecha", { priority: "alta", due_date: "2026-12-30" }), card("media"),
      card("vieja", { status: "done", updated_at: "2026-12-01T00:00:00Z" }), card("nueva", { status: "done", updated_at: "2026-12-20T00:00:00Z" }),
    ];
    expect(columnCards(cards, "todo").map((c) => c.id)).toEqual(["con fecha", "sin fecha", "media", "baja"]);
    expect(columnCards(cards, "done").map((c) => c.id)).toEqual(["nueva", "vieja"]);
  });
});
