// Plan de acción de IT (/it): lógica pura del tablero, sin dependencias de server.
// Usa los mismos estados y prioridades que las tareas de los clientes (lib/tasks.ts),
// pero son otra cosa: esto es el desarrollo de la intranet.

import type { TaskPriority, TaskStatus } from "./tasks";

export type PlanStep = { id: string; text: string; done: boolean };

export type PlanCard = {
  id: string;
  title: string;
  description: string | null;
  status: TaskStatus;
  priority: TaskPriority;
  assignee_id: string | null;
  due_date: string | null;
  steps: PlanStep[];
  updated_at: string;
};

export type PlanFields = Omit<PlanCard, "id" | "updated_at">;

export const PLAN_COLUMNS: { status: TaskStatus; title: string; color: string }[] = [
  { status: "todo", title: "Pendiente", color: "#9457c9" },
  { status: "doing", title: "En curso", color: "#d68a00" },
  { status: "blocked", title: "Bloqueado", color: "#e0554a" },
  { status: "done", title: "Terminado", color: "#12a36b" },
];

export const PLAN_PRIORITIES: { value: TaskPriority; label: string }[] = [
  { value: "alta", label: "Alta" },
  { value: "media", label: "Media" },
  { value: "baja", label: "Baja" },
];

export const PLAN_MAX = { title: 160, description: 4000, step: 200, steps: 50 };

export const isPlanStatus = (v: unknown): v is TaskStatus => PLAN_COLUMNS.some((c) => c.status === v);
const isPlanPriority = (v: unknown): v is TaskPriority => PLAN_PRIORITIES.some((p) => p.value === v);

const isUuid = (v: unknown): v is string =>
  typeof v === "string" && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v);

// AAAA-MM-DD que exista en el calendario (2026-02-30 no).
function isDate(v: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(v);
}

// Lo que llega del formulario, revisado campo por campo. Los pasos vacíos se descartan.
export function parsePlanFields(raw: unknown): { fields: PlanFields } | { error: string } {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;

  const title = typeof r.title === "string" ? r.title.trim() : "";
  if (!title) return { error: "Poné un título." };
  if (title.length > PLAN_MAX.title) return { error: `El título puede tener hasta ${PLAN_MAX.title} caracteres.` };

  const description = typeof r.description === "string" ? r.description.trim() : "";
  if (description.length > PLAN_MAX.description) {
    return { error: `La descripción puede tener hasta ${PLAN_MAX.description} caracteres.` };
  }

  if (!isPlanStatus(r.status)) return { error: "Elegí una columna." };
  if (!isPlanPriority(r.priority)) return { error: "Elegí una prioridad." };

  const assignee = r.assignee_id || null;
  if (assignee !== null && !isUuid(assignee)) return { error: "El responsable no es válido." };

  const due = r.due_date || null;
  if (due !== null && (typeof due !== "string" || !isDate(due))) return { error: "La fecha límite no es válida." };

  const steps: PlanStep[] = [];
  for (const s of Array.isArray(r.steps) ? r.steps : []) {
    const text = typeof s?.text === "string" ? s.text.trim() : "";
    if (!text) continue;
    if (text.length > PLAN_MAX.step) return { error: `Cada paso puede tener hasta ${PLAN_MAX.step} caracteres.` };
    // El id distingue a cada paso al tildarlo: tiene que ser único en la tarjeta.
    const id = isUuid(s.id) && !steps.some((x) => x.id === s.id) ? s.id : crypto.randomUUID();
    steps.push({ id, text, done: s.done === true });
  }
  if (steps.length > PLAN_MAX.steps) return { error: `Una tarjeta puede tener hasta ${PLAN_MAX.steps} pasos.` };

  return {
    fields: { title, description: description || null, status: r.status, priority: r.priority, assignee_id: assignee, due_date: due, steps },
  };
}

export const setStep = (steps: PlanStep[], stepId: string, done: boolean) =>
  steps.map((s) => (s.id === stepId ? { ...s, done } : s));

export function stepsProgress(steps: PlanStep[]) {
  const done = steps.filter((s) => s.done).length;
  return { done, total: steps.length, percent: steps.length ? Math.round((done / steps.length) * 100) : 0 };
}

const PRIORITY_RANK: Record<TaskPriority, number> = { alta: 0, media: 1, baja: 2 };

// Las tarjetas de una columna: por prioridad y después por fecha límite (sin fecha,
// al final). En Terminado, lo último que se tocó primero.
export function columnCards<T extends PlanCard>(cards: T[], status: TaskStatus): T[] {
  const list = cards.filter((c) => c.status === status);
  if (status === "done") return list.sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  return list.sort(
    (a, b) =>
      PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] ||
      (a.due_date ?? "9999").localeCompare(b.due_date ?? "9999") ||
      a.title.localeCompare(b.title, "es"),
  );
}
