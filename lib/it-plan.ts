// Plan de acción de IT (/it): tickets del desarrollo de la intranet, lógica pura sin
// dependencias de server. Las prioridades son las de lib/tasks.ts; los estados suman
// "En prueba". El Gantt está en lib/it-gantt.ts.

import type { TaskPriority, TaskStatus } from "./tasks";

export type PlanStatus = TaskStatus | "testing";
export type PlanStep = { id: string; text: string; done: boolean };
export type PlanMilestone = { id: string; name: string; date: string; done: boolean };
export type PlanLink = { id: string; url: string };
// El archivo está en PLAN_BUCKET con su id como nombre.
export type PlanFile = { id: string; name: string; size: number };

// Fechas: días de calendario "AAAA-MM-DD", nunca timestamps.
export type PlanTask = {
  id: string;
  title: string;
  description: string | null;
  status: PlanStatus;
  priority: TaskPriority;
  assignee_id: string | null;
  start_date: string | null;
  // Fin previsto; de ahí a la entrega (due_date) es margen o prueba.
  end_date: string | null;
  due_date: string | null;
  milestones: PlanMilestone[];
  steps: PlanStep[];
  links: PlanLink[];
  files: PlanFile[];
  updated_at: string;
};

export type PlanFields = Omit<PlanTask, "id" | "updated_at">;

// SQL que crea la tabla, el que le suma fechas, hitos y "En prueba", y el de los adjuntos.
export const PLAN_SQL = "docs/sql/2026-12-23-it-plan.sql";
export const PLAN_DATES_SQL = "docs/sql/2026-12-24-it-plan-fechas.sql";
export const PLAN_FILES_SQL = "docs/sql/2026-12-31-it-plan-adjuntos.sql";
export const PLAN_BUCKET = "intranet-it-files";

export const PLAN_STATUSES: { value: PlanStatus; label: string; color: string }[] = [
  { value: "todo", label: "Pendiente", color: "#8b8aa3" },
  { value: "doing", label: "En curso", color: "#9457c9" },
  { value: "testing", label: "En prueba", color: "#d68a00" },
  { value: "blocked", label: "Bloqueado", color: "#e0554a" },
  { value: "done", label: "Terminado", color: "#12a36b" },
];
export const statusOf = (value: PlanStatus) => PLAN_STATUSES.find((s) => s.value === value) ?? PLAN_STATUSES[0];

export const PLAN_PRIORITIES: { value: TaskPriority; label: string }[] = [
  { value: "alta", label: "Alta" },
  { value: "media", label: "Media" },
  { value: "baja", label: "Baja" },
];

export const PLAN_MAX = {
  title: 160, description: 4000, step: 200, steps: 50, milestone: 80, milestones: 20,
  url: 2000, links: 20, files: 20, fileName: 200, fileBytes: 20 * 1024 * 1024, fileLabel: "20 MB",
};

export const isPlanStatus = (v: unknown): v is PlanStatus => PLAN_STATUSES.some((s) => s.value === v);
const isPlanPriority = (v: unknown): v is TaskPriority => PLAN_PRIORITIES.some((p) => p.value === v);

export const isUuid = (v: unknown): v is string =>
  typeof v === "string" && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v);

// Día que exista en el calendario (2026-02-30 no) y de este siglo: un año a medio
// escribir ("0202") también es una fecha válida para el navegador.
function isDate(v: unknown): v is string {
  if (typeof v !== "string" || !/^20\d{2}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(v);
}

// El link completo, o null si no sirve. Sin "https://" se le agrega; solo http y https, para
// que nadie guarde un "javascript:".
export function linkUrl(raw: unknown): string | null {
  const text = typeof raw === "string" ? raw.trim() : "";
  if (!text || /\s/.test(text)) return null;
  try {
    const url = new URL(/^[a-z][a-z\d+.-]*:(?!\d)/i.test(text) ? text : `https://${text}`);
    const ok = /^https?:$/.test(url.protocol) && (url.hostname.includes(".") || url.hostname === "localhost");
    return ok && url.href.length <= PLAN_MAX.url ? url.href : null;
  } catch {
    return null;
  }
}

// Por qué no se puede adjuntar un archivo, o null si está bien.
export function fileError(file: { name: string; size: number }): string | null {
  if (!(file.size > 0)) return "el archivo está vacío.";
  if (file.size > PLAN_MAX.fileBytes) return `pasa los ${PLAN_MAX.fileLabel}.`;
  return file.name.length > PLAN_MAX.fileName ? "el nombre es demasiado largo." : null;
}

type Dates = Pick<PlanTask, "start_date" | "end_date" | "due_date">;

// Inicio <= fin previsto <= entrega, entre las que estén cargadas.
export function datesError({ start_date: start, end_date: end, due_date: due }: Dates): string | null {
  if (start && end && start > end) return "El inicio no puede ser posterior al fin previsto.";
  if (end && due && end > due) return "El fin previsto no puede ser posterior a la entrega.";
  if (start && due && start > due) return "El inicio no puede ser posterior a la entrega.";
  return null;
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

  if (!isPlanStatus(r.status)) return { error: "Elegí un estado." };
  if (!isPlanPriority(r.priority)) return { error: "Elegí una prioridad." };

  const assignee = r.assignee_id || null;
  if (assignee !== null && !isUuid(assignee)) return { error: "El responsable no es válido." };

  const start = r.start_date || null;
  const end = r.end_date || null;
  const due = r.due_date || null;
  if (start !== null && !isDate(start)) return { error: "La fecha de inicio no es válida." };
  if (end !== null && !isDate(end)) return { error: "La fecha de fin previsto no es válida." };
  if (due !== null && !isDate(due)) return { error: "La fecha de entrega no es válida." };
  const dates = { start_date: start, end_date: end, due_date: due };
  const wrong = datesError(dates);
  if (wrong) return { error: wrong };

  // El id distingue a cada paso o hito: tiene que ser único en el ticket.
  const idFor = (id: unknown, used: { id: string }[]) =>
    isUuid(id) && !used.some((x) => x.id === id) ? id : crypto.randomUUID();

  const milestones: PlanMilestone[] = [];
  for (const m of Array.isArray(r.milestones) ? r.milestones : []) {
    const name = typeof m?.name === "string" ? m.name.trim() : "";
    const date = m?.date || null;
    if (!name && !date) continue;
    if (!name) return { error: "Poné el nombre de cada hito." };
    if (name.length > PLAN_MAX.milestone) return { error: `El nombre de un hito puede tener hasta ${PLAN_MAX.milestone} caracteres.` };
    if (!isDate(date)) return { error: `Poné una fecha válida en el hito “${name}”.` };
    milestones.push({ id: idFor(m.id, milestones), name, date, done: m.done === true });
  }
  if (milestones.length > PLAN_MAX.milestones) return { error: `Un ticket puede tener hasta ${PLAN_MAX.milestones} hitos.` };
  milestones.sort((a, b) => a.date.localeCompare(b.date));

  const steps: PlanStep[] = [];
  for (const s of Array.isArray(r.steps) ? r.steps : []) {
    const text = typeof s?.text === "string" ? s.text.trim() : "";
    if (!text) continue;
    if (text.length > PLAN_MAX.step) return { error: `Cada paso puede tener hasta ${PLAN_MAX.step} caracteres.` };
    steps.push({ id: idFor(s.id, steps), text, done: s.done === true });
  }
  if (steps.length > PLAN_MAX.steps) return { error: `Un ticket puede tener hasta ${PLAN_MAX.steps} pasos.` };

  const links: PlanLink[] = [];
  for (const l of Array.isArray(r.links) ? r.links : []) {
    const url = linkUrl(l?.url);
    if (!url) return { error: "Hay un link que no es válido." };
    if (!links.some((x) => x.url === url)) links.push({ id: idFor(l.id, links), url });
  }
  if (links.length > PLAN_MAX.links) return { error: `Un ticket puede tener hasta ${PLAN_MAX.links} links.` };

  // Acá el id no se inventa: es el nombre del archivo guardado.
  const files: PlanFile[] = [];
  for (const f of Array.isArray(r.files) ? r.files : []) {
    const name = typeof f?.name === "string" ? f.name.trim() : "";
    if (!isUuid(f?.id) || !name || typeof f.size !== "number" || fileError({ name, size: f.size })) return { error: "Hay un archivo que no es válido." };
    if (!files.some((x) => x.id === f.id)) files.push({ id: f.id, name, size: f.size });
  }
  if (files.length > PLAN_MAX.files) return { error: `Un ticket puede tener hasta ${PLAN_MAX.files} archivos.` };

  return {
    fields: {
      title, description: description || null, status: r.status, priority: r.priority, assignee_id: assignee,
      ...dates, milestones, steps, links, files,
    },
  };
}

// Lo que se cambia desde la fila de la tabla, sin abrir el ticket.
export type PlanChange = Partial<Pick<PlanFields, "status" | "priority">>;

// Solo los campos que vienen, revisados. El resto se edita en el detalle.
export function parsePlanChange(raw: unknown): { change: PlanChange } | { error: string } {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const change: PlanChange = {};
  if ("status" in r) {
    if (!isPlanStatus(r.status)) return { error: "Ese estado no existe." };
    change.status = r.status;
  }
  if ("priority" in r) {
    if (!isPlanPriority(r.priority)) return { error: "Esa prioridad no existe." };
    change.priority = r.priority;
  }
  return Object.keys(change).length ? { change } : { error: "No hay nada para cambiar." };
}

// Mientras falte PLAN_FILES_SQL: la fila sin links ni archivos, o null si el ticket tiene.
export function withoutAttachments({ links, files, ...rest }: PlanFields) {
  return links.length > 0 || files.length > 0 ? null : rest;
}

// Mientras falte PLAN_DATES_SQL: la fila sin las columnas nuevas, para poder guardar
// lo de siempre. null si el ticket usa algo que esa base todavía no puede guardar.
export function legacyFields({ start_date, end_date, milestones, ...rest }: Omit<PlanFields, "links" | "files">) {
  return start_date || end_date || milestones.length > 0 || rest.status === "testing" ? null : rest;
}

// La descripción sin las marcas del formato (se guarda en Markdown, lib/it-markdown.ts), en
// un renglón: para mostrar el comienzo en la tabla.
export function plainDescription(markdown: string): string {
  const entities: Record<string, string> = { lt: "<", gt: ">", amp: "&", nbsp: " " };
  return (
    markdown
      .split("\n")
      .filter((l) => !/^\s*(-{3,}|```.*)\s*$/.test(l))
      .map((l) => l.replace(/^\s*(>\s?)*(#{1,6}\s+|[-*+]\s+(\[[ xX]\]\s+)?)?/, ""))
      .join(" ")
      // Un signo escrito a mano llega con barra: se aparta para no tomarlo como formato.
      .replace(/\\([!-/:-@[-`{-~])/g, (_, c: string) => String.fromCharCode(0xe000 + c.charCodeAt(0)))
      .replace(/\[([^\]]+)\]\([^)\s]*\)/g, "$1")
      .replace(/`([^`]+)`/g, "$1")
      .replace(/\*\*(?=\S)(.+?)\*\*/g, "$1")
      .replace(/\+\+(?=\S)(.+?)\+\+/g, "$1")
      .replace(/~~(?=\S)(.+?)~~/g, "$1")
      .replace(/(^|[^\w*])\*(?=\S)([^*]+)\*(?![\w*])/g, "$1$2")
      .replace(/&(lt|gt|amp|nbsp);/g, (_, e: string) => entities[e])
      .replace(/[\ue000-\ue07f]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xe000))
      .replace(/\s+/g, " ")
      .trim()
  );
}

export function stepsProgress(steps: PlanStep[]) {
  const done = steps.filter((s) => s.done).length;
  return { done, total: steps.length, percent: steps.length ? Math.round((done / steps.length) * 100) : 0 };
}

export type PlanSort = { by: "status" | "priority" | "start_date" | "end_date" | "due_date"; dir: 1 | -1 };

const rank = <T,>(list: { value: T }[], value: T) => list.findIndex((x) => x.value === value);

// Los terminados van siempre al final y lo que no tiene fecha, después de lo que sí,
// en los dos sentidos. Empates: prioridad, entrega y título.
export function sortTasks(tasks: PlanTask[], { by, dir }: PlanSort): PlanTask[] {
  const byDate = (key: "start_date" | "end_date" | "due_date", d: number) => (a: PlanTask, b: PlanTask) => {
    const x = a[key];
    const y = b[key];
    return x && y ? d * x.localeCompare(y) : Number(!x) - Number(!y);
  };
  const byPriority = (a: PlanTask, b: PlanTask) => rank(PLAN_PRIORITIES, a.priority) - rank(PLAN_PRIORITIES, b.priority);
  const main =
    by === "priority"
      ? (a: PlanTask, b: PlanTask) => dir * byPriority(a, b)
      : by === "status"
        ? (a: PlanTask, b: PlanTask) => dir * (rank(PLAN_STATUSES, a.status) - rank(PLAN_STATUSES, b.status))
        : byDate(by, dir);
  return [...tasks].sort(
    (a, b) =>
      Number(a.status === "done") - Number(b.status === "done") ||
      main(a, b) ||
      byPriority(a, b) ||
      byDate("due_date", 1)(a, b) ||
      a.title.localeCompare(b.title, "es"),
  );
}

// `status` y `assignee` vacíos = todos; "none" = sin asignar. Los terminados solo se
// ven si se piden (`showDone`) o si se filtra por ese estado.
export type PlanFilter = { status: PlanStatus | ""; assignee: string; showDone: boolean };

export const matches = (t: PlanTask, f: PlanFilter) =>
  (f.status ? t.status === f.status : f.showDone || t.status !== "done") &&
  (!f.assignee || (t.assignee_id ?? "none") === f.assignee);
