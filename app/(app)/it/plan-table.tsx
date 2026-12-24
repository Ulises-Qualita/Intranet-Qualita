"use client";

import { useState } from "react";
import { UserAvatar } from "@/components/user-avatar";
import { shortDate } from "@/lib/format";
import { deadlineOf } from "@/lib/it-gantt";
import { PLAN_PRIORITIES, PLAN_STATUSES, type PlanSort, type PlanStatus, type PlanTask, sortTasks, statusOf, stepsProgress } from "@/lib/it-plan";
import type { PlanMember } from "./plan-view";

export const statusSelectId = (taskId: string) => `plan-estado-${taskId}`;

// El año, solo si no es el actual.
export const planDate = (iso: string, today: string) => shortDate(iso) + (iso.slice(0, 4) === today.slice(0, 4) ? "" : ` ${iso.slice(0, 4)}`);

const COLUMNS: { label: string; by?: PlanSort["by"] }[] = [
  { label: "Tarea" },
  { label: "Estado", by: "status" },
  { label: "Prioridad", by: "priority" },
  { label: "Responsable" },
  { label: "Inicio", by: "start_date" },
  { label: "Fin previsto", by: "end_date" },
  { label: "Entrega", by: "due_date" },
  { label: "Avance" },
];

// En el celular cada fila es una ficha y los títulos que ordenan quedan como botones.
export function PlanTable({
  tasks,
  members,
  today,
  ready,
  onOpen,
  onStatus,
}: {
  tasks: PlanTask[];
  members: PlanMember[];
  today: string;
  ready: boolean;
  onOpen: (task: PlanTask) => void;
  onStatus: (task: PlanTask, status: PlanStatus) => void;
}) {
  const [sort, setSort] = useState<PlanSort>({ by: "priority", dir: 1 });
  const sortBy = (by: PlanSort["by"]) => setSort((s) => ({ by, dir: s.by === by && s.dir === 1 ? -1 : 1 }));

  return (
    <div className="table-wrap">
      <table className="ctable stacked roomy it-table">
        <thead>
          <tr>
            {COLUMNS.map(({ label, by }) => {
              const active = by !== undefined && sort.by === by;
              return (
                <th key={label} aria-sort={active ? (sort.dir === 1 ? "ascending" : "descending") : undefined}>
                  {by ? (
                    <button type="button" className={`dv-sort${active ? " on" : ""}`} onClick={() => sortBy(by)}>
                      {label}
                      {active && <span aria-hidden>{sort.dir === 1 ? "↑" : "↓"}</span>}
                    </button>
                  ) : (
                    label
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {sortTasks(tasks, sort).map((t) => {
            const assignee = members.find((m) => m.id === t.assignee_id);
            const progress = stepsProgress(t.steps);
            const limit = deadlineOf(t, today);
            const finished = t.status === "done";
            // El aviso va en la fecha contra la que se cuenta: la entrega o, si falta, el fin.
            const note = (limit.late || limit.text === "vence hoy") && <small className={limit.late ? "late" : undefined}>{limit.text}</small>;
            return (
              <tr key={t.id} className={finished ? "it-done" : undefined}>
                <td>
                  <button type="button" className="it-open" onClick={() => onOpen(t)}>
                    {t.title}
                  </button>
                </td>
                <td data-label="Estado">
                  <span className="it-status" style={{ "--col": statusOf(t.status).color } as React.CSSProperties}>
                    <select
                      id={statusSelectId(t.id)}
                      value={t.status}
                      onChange={(e) => onStatus(t, e.target.value as PlanStatus)}
                      aria-label={`Estado de ${t.title}`}
                    >
                      {PLAN_STATUSES.filter((s) => ready || s.value !== "testing").map((s) => (
                        <option key={s.value} value={s.value}>
                          {s.label}
                        </option>
                      ))}
                    </select>
                  </span>
                </td>
                <td data-label="Prioridad">
                  <span className={`it-prio prio ${t.priority}`}>{PLAN_PRIORITIES.find((p) => p.value === t.priority)?.label}</span>
                </td>
                <td data-label="Responsable">
                  {assignee ? (
                    <span className="it-who">
                      <UserAvatar className="av" name={assignee.name} avatarUrl={assignee.avatarUrl} />
                      <span>{assignee.name}</span>
                    </span>
                  ) : (
                    <span className="muted">Sin asignar</span>
                  )}
                </td>
                <td data-label="Inicio">{t.start_date ? planDate(t.start_date, today) : "—"}</td>
                <td data-label="Fin previsto">
                  {t.end_date ? planDate(t.end_date, today) : "—"}
                  {!t.due_date && note}
                </td>
                <td data-label="Entrega">
                  {t.due_date ? planDate(t.due_date, today) : "—"}
                  {t.due_date && note}
                </td>
                <td data-label="Avance">
                  {progress.total > 0 ? (
                    <span className="it-progress">
                      <span className="it-track" aria-hidden>
                        <i style={{ width: `${progress.percent}%` }} />
                      </span>
                      {progress.done} de {progress.total}
                    </span>
                  ) : (
                    <span className="muted">Sin pasos</span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
