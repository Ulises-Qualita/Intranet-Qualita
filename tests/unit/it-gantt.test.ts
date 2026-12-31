import { afterEach, describe, expect, it, vi } from "vitest";
import { todayISO } from "@/lib/format";
import { dayNumber, deadlineOf, ganttBar, ganttLabel, ganttMonths, ganttRange, groupByAssignee, isoOf, mondayOf } from "@/lib/it-gantt";
import type { PlanTask } from "@/lib/it-plan";

const TODAY = "2026-12-24";
const task = (over: Partial<PlanTask> = {}): PlanTask => ({
  id: "t", title: "t", description: null, status: "doing", priority: "media", assignee_id: null, start_date: null, end_date: null, due_date: null,
  milestones: [], steps: [], links: [], files: [], updated_at: "2026-12-23T12:00:00Z", ...over,
});
const m = (date: string, done = false) => ({ id: date, name: date, date, done });

afterEach(() => vi.useRealTimers());

describe("Gantt de IT: días y semanas", () => {
  it("va y vuelve de día sin correrse, también en años bisiestos", () => {
    for (const d of ["2026-12-31", "2027-01-01", "2028-02-29", "2027-03-28"]) expect(isoOf(dayNumber(d))).toBe(d);
    expect(dayNumber("2027-01-01") - dayNumber("2026-12-31")).toBe(1);
  });

  it("hoy es el día de Argentina: a las 22 h acá, en UTC ya es mañana", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-25T01:00:00Z"));
    expect(todayISO()).toBe(TODAY);
    expect(deadlineOf(task({ due_date: "2026-12-24" }), todayISO()).text).toBe("vence hoy");
  });

  it("la semana empieza el lunes", () => {
    const monday = (d: string) => isoOf(mondayOf(dayNumber(d)));
    expect(monday("2026-12-21")).toBe("2026-12-21");
    expect(monday("2026-12-27")).toBe("2026-12-21");
    expect(monday("2027-01-01")).toBe("2026-12-28");
    expect(monday("1969-12-31")).toBe("1969-12-29");
  });

  it("el rango cubre hoy y todas las fechas, en semanas enteras y con tope", () => {
    const r = ganttRange([task({ start_date: "2026-11-04", due_date: "2027-02-10", milestones: [m("2027-02-20")] })], TODAY);
    expect(isoOf(r.from)).toBe("2026-10-19");
    expect(r.from + r.weeks * 7).toBeGreaterThan(dayNumber("2027-02-20") + 27);
    const empty = ganttRange([], TODAY);
    expect(empty.weeks).toBe(12);
    expect(mondayOf(empty.from)).toBe(empty.from);
    expect(ganttRange([task({ start_date: "2001-01-01", due_date: "2090-01-01" })], TODAY).weeks).toBeLessThan(170);
  });

  it("agrupa las semanas por mes y escribe el año al empezar y en enero", () => {
    const months = ganttMonths({ from: dayNumber("2026-11-30"), weeks: 12 });
    expect(months.map((x) => [x.label, x.weeks])).toEqual([["Noviembre 2026", 1], ["Diciembre", 4], ["Enero 2027", 4], ["Febrero", 3]]);
  });
});

describe("Gantt de IT: barras", () => {
  const range = { from: dayNumber("2026-12-21"), weeks: 6 };
  const bar = (over: Partial<PlanTask>) => ganttBar(task(over), range);

  it("inicio, fin previsto y entrega, cruzando el año", () => {
    const b = bar({ start_date: "2026-12-28", end_date: "2027-01-03", due_date: "2027-01-06", milestones: [m("2026-12-30", true)] });
    expect(b).toMatchObject({ main: { from: 7, to: 14 }, margin: { from: 14, to: 17 }, due: 16, labelAt: 17, outside: false });
    expect(b.milestones).toMatchObject([{ at: 9, done: true }]);
  });

  it("sin margen cuando la entrega es el mismo día que el fin", () => {
    expect(bar({ start_date: "2026-12-21", end_date: "2026-12-22", due_date: "2026-12-22" })).toMatchObject({ main: { from: 0, to: 2 }, margin: null, due: 1 });
  });

  it("con fechas de menos dibuja algo razonable", () => {
    expect(bar({ start_date: "2026-12-22", due_date: "2026-12-24" })).toMatchObject({ main: { from: 1, to: 4 }, margin: null, due: 3 });
    expect(bar({ start_date: "2026-12-22" })).toMatchObject({ main: { from: 1, to: 2 }, due: null });
    expect(bar({ end_date: "2026-12-22" })).toMatchObject({ main: { from: 1, to: 2 }, margin: null });
    expect(bar({ end_date: "2026-12-22", due_date: "2026-12-24" })).toMatchObject({ main: { from: 1, to: 2 }, margin: { from: 2, to: 4 } });
    expect(bar({ due_date: "2026-12-24" })).toMatchObject({ main: null, margin: null, due: 3, labelAt: 4 });
    expect(bar({})).toMatchObject({ main: null, margin: null, due: null, labelAt: null, outside: false });
  });

  it("recorta lo que queda fuera del gráfico y lo avisa", () => {
    expect(bar({ start_date: "2026-01-01", end_date: "2026-12-22", due_date: "2060-01-01" })).toMatchObject({
      main: { from: 0, to: 2 }, margin: { from: 2, to: 42 }, due: null, outside: true,
    });
    expect(bar({ due_date: "2060-01-01" })).toMatchObject({ labelAt: null, outside: true });
  });
});

describe("Gantt de IT: textos y grupos", () => {
  it("cuenta hasta la entrega o, si falta, hasta el fin previsto", () => {
    const text = (over: Partial<PlanTask>) => ganttLabel(task(over), TODAY);
    expect(text({ status: "testing", end_date: "2026-12-20", due_date: "2027-01-05" })).toBe("En prueba, faltan 12 días");
    expect(text({ end_date: "2026-12-25" })).toBe("En curso, falta 1 día");
    expect(text({ due_date: "2026-12-23" })).toBe("En curso, vencido hace 1 día");
    expect(text({ due_date: "2026-12-04", status: "blocked" })).toBe("Bloqueado, vencido hace 20 días");
    expect(text({ due_date: "2026-12-04", status: "done" })).toBe("Terminado");
    expect(text({ start_date: "2026-12-27", status: "todo" })).toBe("Pendiente, empieza en 3 días, sin fecha de fin");
    expect(text({})).toBe("En curso, sin fecha");
    expect(deadlineOf(task({ due_date: "2026-12-23" }), TODAY).late).toBe(true);
    expect(deadlineOf(task({ due_date: TODAY }), TODAY).late).toBe(false);
  });

  it("agrupa por responsable en el orden del equipo, con Sin asignar al final", () => {
    const members = [{ id: "z", name: "Zoe" }, { id: "a", name: "Ana" }, { id: "n", name: "Nadie" }];
    const groups = groupByAssignee(
      [
        task({ id: "1" }), task({ id: "2", assignee_id: "a" }), task({ id: "3", assignee_id: "z", status: "done", start_date: "2026-01-01" }),
        task({ id: "4", assignee_id: "z" }), task({ id: "5", assignee_id: "z", due_date: "2026-12-30" }), task({ id: "6", assignee_id: "borrado" }),
      ],
      members,
    );
    expect(groups.map((g) => [g.name, g.tasks.map((t) => t.id)])).toEqual([["Zoe", ["5", "4", "3"]], ["Ana", ["2"]], ["Sin asignar", ["1", "6"]]]);
  });
});
