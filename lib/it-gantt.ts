// Gantt del plan de acción de IT: semanas, barras y textos, lógica pura. Trabaja con
// números de día (días desde 1970) sacados de "AAAA-MM-DD" en UTC: no hay horas ni
// zona horaria en el medio, así que una fecha nunca se corre de día. "Hoy" llega ya
// calculado en hora argentina (todayISO).

import { type PlanTask, statusOf } from "./it-plan";

const DAY = 86_400_000;
export const dayNumber = (iso: string) => Date.parse(`${iso}T00:00:00Z`) / DAY;
export const isoOf = (day: number) => new Date(day * DAY).toISOString().slice(0, 10);
// Lunes de la semana de ese día (el día 0, 1/1/1970, fue jueves).
export const mondayOf = (day: number) => day - ((((day + 3) % 7) + 7) % 7);

export type GanttRange = { from: number; weeks: number };

// Hasta dónde se dibuja: una fecha perdida (2060) no arma miles de semanas.
const MAX_BACK = 52 * 7;
const MAX_AHEAD = 104 * 7;

const taskDays = (t: PlanTask) =>
  [t.start_date, t.end_date, t.due_date, ...t.milestones.map((m) => m.date)].filter((d) => d !== null).map(dayNumber);

// Semanas enteras, de lunes a domingo, que cubren hoy y todas las fechas. Sobran dos
// antes y cuatro después, donde entra el texto de la última barra.
export function ganttRange(tasks: PlanTask[], today: string): GanttRange {
  const now = dayNumber(today);
  const days = [now, ...tasks.flatMap(taskDays)];
  const first = Math.max(Math.min(...days), now - MAX_BACK);
  const last = Math.min(Math.max(...days), now + MAX_AHEAD);
  const from = mondayOf(first) - 14;
  return { from, weeks: Math.max((mondayOf(last) - from) / 7 + 5, 12) };
}

const month = new Intl.DateTimeFormat("es-AR", { month: "long", timeZone: "UTC" });

export type GanttMonth = { key: string; label: string; weeks: number };

// Los meses de arriba: cada semana va en el mes de su lunes. El año se escribe en el
// primero y en cada enero.
export function ganttMonths({ from, weeks }: GanttRange): GanttMonth[] {
  const out: GanttMonth[] = [];
  for (let w = 0; w < weeks; w++) {
    const iso = isoOf(from + w * 7);
    const key = iso.slice(0, 7);
    const last = out.at(-1);
    if (last?.key === key) {
      last.weeks++;
      continue;
    }
    const name = month.format(new Date(`${iso}T00:00:00Z`));
    const label = name[0].toUpperCase() + name.slice(1);
    out.push({ key, label: !last || key.endsWith("-01") ? `${label} ${key.slice(0, 4)}` : label, weeks: 1 });
  }
  return out;
}

// Un tramo, en días desde el comienzo del gráfico; `to` no incluido.
export type Span = { from: number; to: number };
export type GanttBar = {
  // Barra llena: de inicio a fin previsto.
  main: Span | null;
  // Tramo claro: de fin previsto a entrega.
  margin: Span | null;
  // Día de la entrega y de cada hito.
  due: number | null;
  milestones: { id: string; name: string; done: boolean; at: number }[];
  // Dónde arranca el texto; null si no hay nada dibujado.
  labelAt: number | null;
  // Alguna fecha quedó afuera de lo que se dibuja.
  outside: boolean;
};

// Con fechas de menos: sin fin previsto, la barra llega hasta la entrega; con solo el
// inicio o solo el fin, ocupa ese día; con solo la entrega, queda su marca.
export function ganttBar(t: PlanTask, { from, weeks }: GanttRange): GanttBar {
  const total = weeks * 7;
  const at = (iso: string | null) => (iso ? dayNumber(iso) - from : null);
  const inside = (d: number) => d >= 0 && d < total;
  const span = (a: number, b: number): Span | null => {
    const s = { from: Math.max(a, 0), to: Math.min(b, total) };
    return s.to > s.from ? s : null;
  };

  const start = at(t.start_date);
  const end = at(t.end_date);
  const due = at(t.due_date);
  const first = start ?? end;
  const last = end ?? (start !== null ? (due ?? start) : null);

  const main = first !== null && last !== null ? span(first, last + 1) : null;
  const margin = end !== null && due !== null && due > end ? span(end + 1, due + 1) : null;
  const marks = t.milestones.map((m) => ({ id: m.id, name: m.name, done: m.done, at: dayNumber(m.date) - from }));
  const milestones = marks.filter((m) => inside(m.at));
  const shownDue = due !== null && inside(due) ? due : null;

  const ends = [main?.to, margin?.to, shownDue !== null ? shownDue + 1 : null, ...milestones.map((m) => m.at + 2)].filter((d) => d != null);
  const all = [start, end, due, ...marks.map((m) => m.at)].filter((d) => d !== null);
  return { main, margin, due: shownDue, milestones, labelAt: ends.length ? Math.max(...ends) : null, outside: all.some((d) => !inside(d)) };
}

const days = (n: number) => `${n} ${n === 1 ? "día" : "días"}`;

// Cuánto falta para la entrega (o para el fin previsto, si no hay entrega).
export function deadlineOf(t: Pick<PlanTask, "status" | "start_date" | "end_date" | "due_date">, today: string): { text: string; late: boolean } {
  if (t.status === "done") return { text: "", late: false };
  const limit = t.due_date ?? t.end_date;
  if (!limit) {
    if (!t.start_date) return { text: "sin fecha", late: false };
    const left = dayNumber(t.start_date) - dayNumber(today);
    return { text: left > 0 ? `empieza en ${days(left)}, sin fecha de fin` : "sin fecha de fin", late: false };
  }
  const left = dayNumber(limit) - dayNumber(today);
  if (left === 0) return { text: "vence hoy", late: false };
  if (left < 0) return { text: `vencido hace ${days(-left)}`, late: true };
  return { text: `${left === 1 ? "falta" : "faltan"} ${days(left)}`, late: false };
}

// Texto al lado de la barra: "En prueba, faltan 12 días".
export function ganttLabel(t: PlanTask, today: string) {
  const { text } = deadlineOf(t, today);
  return text ? `${statusOf(t.status).label}, ${text}` : statusOf(t.status).label;
}

// Grupos por responsable, en el orden del equipo; "Sin asignar" al final. Adentro, por
// la primera fecha que tenga cada ticket; lo terminado y lo que no tiene fecha, después.
export function groupByAssignee<M extends { id: string; name: string }>(tasks: PlanTask[], members: M[]) {
  const firstDay = (t: PlanTask) => t.start_date ?? t.end_date ?? t.due_date ?? "9999";
  const sorted = [...tasks].sort(
    (a, b) =>
      Number(a.status === "done") - Number(b.status === "done") ||
      firstDay(a).localeCompare(firstDay(b)) ||
      a.title.localeCompare(b.title, "es"),
  );
  const known = new Set(members.map((m) => m.id));
  return [
    ...members.map((m) => ({ id: m.id, name: m.name, tasks: sorted.filter((t) => t.assignee_id === m.id) })),
    { id: "none", name: "Sin asignar", tasks: sorted.filter((t) => !t.assignee_id || !known.has(t.assignee_id)) },
  ].filter((g) => g.tasks.length > 0);
}
