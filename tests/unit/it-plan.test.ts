import { describe, expect, it } from "vitest";
import { PLAN_MAX, type PlanTask, datesError, legacyFields, matches, parsePlanChange, parsePlanFields, sortTasks, stepsProgress } from "@/lib/it-plan";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const base = {
  title: " Tarea ", description: " ", status: "todo", priority: "media", assignee_id: "", start_date: "", end_date: "", due_date: "", milestones: [], steps: [],
};
const clean = {
  title: "Tarea", description: null, status: "todo", priority: "media", assignee_id: null, start_date: null, end_date: null, due_date: null, milestones: [], steps: [],
};
const task = (id: string, over: Partial<PlanTask> = {}): PlanTask => ({
  id, title: id, description: null, status: "todo", priority: "media", assignee_id: null, start_date: null, end_date: null, due_date: null,
  milestones: [], steps: [], updated_at: "2026-12-23T12:00:00Z", ...over,
});
const fieldsOf = (raw: unknown) => {
  const r = parsePlanFields(raw);
  if ("error" in r) throw new Error(r.error);
  return r.fields;
};
const ids = (list: PlanTask[]) => list.map((t) => t.id);

describe("plan de acción de IT: validación", () => {
  it("limpia los campos y deja en null los opcionales vacíos", () => {
    expect(fieldsOf({ ...base, otro: 1 })).toEqual(clean);
    expect(fieldsOf({ ...base, status: "testing", assignee_id: A, due_date: "2028-02-29" })).toMatchObject({ status: "testing", assignee_id: A, due_date: "2028-02-29" });
  });

  it("un cambio desde la fila lleva solo los campos editables que vienen", () => {
    expect(parsePlanChange({ priority: "alta", title: "x" })).toEqual({ change: { priority: "alta" } });
    expect(parsePlanChange({ status: "done", assignee_id: "", due_date: "2026-12-30" })).toEqual({ change: { status: "done" } });
    for (const bad of [null, {}, { title: "x" }, { status: "x" }, { priority: "" }, { due_date: "2026-12-30" }]) {
      expect(parsePlanChange(bad)).toHaveProperty("error");
    }
  });

  it("rechaza lo que no es válido", () => {
    const m = { id: A, name: "Demo", date: "2026-12-30", done: false };
    const bad = [
      null, {}, { ...base, title: "  " }, { ...base, title: "x".repeat(PLAN_MAX.title + 1) },
      { ...base, description: "x".repeat(PLAN_MAX.description + 1) }, { ...base, status: "archivado" }, { ...base, priority: "urgente" },
      { ...base, assignee_id: "yo" }, { ...base, due_date: "2026-02-30" }, { ...base, start_date: "23/12/2026" }, { ...base, end_date: 5 }, { ...base, due_date: "0202-12-01" },
      { ...base, steps: [{ id: A, text: "x".repeat(PLAN_MAX.step + 1) }] },
      { ...base, steps: Array.from({ length: PLAN_MAX.steps + 1 }, () => ({ text: "paso" })) },
      { ...base, milestones: [{ ...m, name: " " }] }, { ...base, milestones: [{ ...m, date: "" }] }, { ...base, milestones: [{ ...m, date: "2026-13-01" }] },
      { ...base, milestones: [{ ...m, name: "x".repeat(PLAN_MAX.milestone + 1) }] }, { ...base, milestones: Array.from({ length: PLAN_MAX.milestones + 1 }, () => m) },
    ];
    for (const b of bad) expect(parsePlanFields(b)).toHaveProperty("error");
  });

  it("exige inicio <= fin previsto <= entrega entre las que estén", () => {
    const d = (start_date: string | null, end_date: string | null, due_date: string | null) => datesError({ start_date, end_date, due_date });
    expect(d("2026-12-31", "2027-01-01", "2027-01-01")).toBeNull();
    expect(d(null, null, "2026-01-01")).toBeNull();
    expect(d("2027-01-02", "2027-01-01", null)).toMatch(/inicio.*fin previsto/);
    expect(d(null, "2027-01-02", "2027-01-01")).toMatch(/fin previsto.*entrega/);
    expect(d("2027-01-02", null, "2027-01-01")).toMatch(/inicio.*entrega/);
    expect(parsePlanFields({ ...base, start_date: "2027-01-02", due_date: "2027-01-01" })).toHaveProperty("error");
  });

  it("descarta pasos e hitos vacíos, no repite ids y ordena los hitos por fecha", () => {
    const f = fieldsOf({
      ...base,
      steps: [null, { id: A, text: " uno ", done: true }, { id: B, text: " " }, { id: A, text: "dos", done: "sí" }],
      milestones: [null, { id: A, name: " Fin ", date: "2027-01-10", done: true }, { id: B, name: "", date: "" }, { id: A, name: "Demo", date: "2026-12-30" }],
    });
    expect(f.steps.map((s) => [s.text, s.done])).toEqual([["uno", true], ["dos", false]]);
    expect(f.steps[1].id).not.toBe(A);
    expect(f.milestones.map((m) => [m.name, m.date, m.done])).toEqual([["Demo", "2026-12-30", false], ["Fin", "2027-01-10", true]]);
    expect(f.milestones[0].id).not.toBe(f.milestones[1].id);
  });

  it("sin el SQL de fechas guarda lo de siempre y no pierde lo nuevo en silencio", () => {
    const old = legacyFields(fieldsOf({ ...base, due_date: "2026-12-30" }));
    expect(old).toMatchObject({ title: "Tarea", due_date: "2026-12-30" });
    for (const k of ["start_date", "end_date", "milestones"]) expect(old).not.toHaveProperty(k);
    for (const over of [{ status: "testing" }, { start_date: "2026-12-01" }, { end_date: "2026-12-01" }, { milestones: [{ name: "Demo", date: "2026-12-30" }] }]) {
      expect(legacyFields(fieldsOf({ ...base, ...over }))).toBeNull();
    }
  });
});

describe("plan de acción de IT: tabla", () => {
  it("calcula el avance de los pasos", () => {
    const steps = [{ id: A, text: "uno", done: false }, { id: B, text: "dos", done: true }, { id: "c", text: "tres", done: false }];
    expect(stepsProgress(steps)).toEqual({ done: 1, total: 3, percent: 33 });
    expect(stepsProgress([])).toEqual({ done: 0, total: 0, percent: 0 });
  });

  it("ordena por prioridad, estado o fecha; terminadas y sin fecha, al final en los dos sentidos", () => {
    const list = [
      task("hecha", { status: "done", priority: "alta", due_date: "2020-01-01" }),
      task("baja", { priority: "baja", due_date: "2027-01-05", status: "blocked" }),
      task("sin fecha", { priority: "alta", status: "testing" }),
      task("alta", { priority: "alta", due_date: "2026-12-30", status: "doing" }),
    ];
    expect(ids(sortTasks(list, { by: "priority", dir: 1 }))).toEqual(["alta", "sin fecha", "baja", "hecha"]);
    expect(ids(sortTasks(list, { by: "priority", dir: -1 }))).toEqual(["baja", "alta", "sin fecha", "hecha"]);
    expect(ids(sortTasks(list, { by: "status", dir: 1 }))).toEqual(["alta", "sin fecha", "baja", "hecha"]);
    expect(ids(sortTasks(list, { by: "due_date", dir: 1 }))).toEqual(["alta", "baja", "sin fecha", "hecha"]);
    expect(ids(sortTasks(list, { by: "due_date", dir: -1 }))).toEqual(["baja", "alta", "sin fecha", "hecha"]);
    expect(list[0].id).toBe("hecha");
  });

  it("filtra por estado y responsable, y esconde las terminadas salvo que se pidan", () => {
    const list = [task("a", { assignee_id: A }), task("b", { status: "blocked" }), task("c", { status: "done", assignee_id: A })];
    const f = (over: object) => ids(list.filter((t) => matches(t, { status: "", assignee: "", showDone: false, ...over })));
    expect(f({})).toEqual(["a", "b"]);
    expect(f({ showDone: true })).toEqual(["a", "b", "c"]);
    expect(f({ status: "done" })).toEqual(["c"]);
    expect(f({ assignee: "none" })).toEqual(["b"]);
    expect(f({ assignee: A, showDone: true })).toEqual(["a", "c"]);
  });
});
