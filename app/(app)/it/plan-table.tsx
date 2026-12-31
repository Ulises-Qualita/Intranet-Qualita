"use client";

import { useState } from "react";
import { ActionButton } from "@/components/actions";
import { UserAvatar } from "@/components/user-avatar";
import { shortDate } from "@/lib/format";
import { deadlineOf } from "@/lib/it-gantt";
import { type PlanChange, type PlanSort, type PlanTask, plainDescription, sortTasks, stepsProgress } from "@/lib/it-plan";
import { PriorityPill, StatusPill } from "./plan-pills";
import type { PlanMember } from "./plan-view";

// El año, solo si no es el actual.
export const planDate = (iso: string, today: string) => shortDate(iso) + (iso.slice(0, 4) === today.slice(0, 4) ? "" : ` ${iso.slice(0, 4)}`);

const COLUMNS: { label: string; by?: PlanSort["by"]; hidden?: boolean }[] = [
  { label: "Ticket" },
  { label: "Estado", by: "status" },
  { label: "Prioridad", by: "priority" },
  { label: "Responsable" },
  { label: "Inicio y fin", by: "start_date" },
  { label: "Entrega", by: "due_date" },
  { label: "Avance" },
  { label: "Acciones", hidden: true },
];

const NONE = <span className="muted">—</span>;

function workDates({ start_date: start, end_date: end }: PlanTask, today: string) {
  // El año una sola vez si es el mismo en las dos.
  if (start && end) return `${start.slice(0, 4) === end.slice(0, 4) ? shortDate(start) : planDate(start, today)} → ${planDate(end, today)}`;
  if (start) return `Desde ${planDate(start, today)}`;
  return end ? `Hasta ${planDate(end, today)}` : NONE;
}

// En la fila se cambian solo el estado y la prioridad (pedido 2026-12-24); lo demás, en el
// detalle, que se abre desde cualquier parte de la fila. En el celular cada fila es una
// ficha y los títulos que ordenan quedan como botones.
export function PlanTable({
  tasks,
  members,
  today,
  ready,
  openId,
  onOpen,
  onChange,
}: {
  tasks: PlanTask[];
  members: PlanMember[];
  today: string;
  ready: boolean;
  // El ticket abierto en el panel: se marca y se edita solo ahí.
  openId: string | null;
  onOpen: (task: PlanTask) => void;
  onChange: (task: PlanTask, change: PlanChange, focusId: string) => void;
}) {
  const [sort, setSort] = useState<PlanSort>({ by: "priority", dir: 1 });
  const sortBy = (by: PlanSort["by"]) => setSort((s) => ({ by, dir: s.by === by && s.dir === 1 ? -1 : 1 }));

  return (
    <div className="table-wrap">
      <table className="ctable stacked roomy it-table">
        <thead>
          <tr>
            {COLUMNS.map(({ label, by, hidden }) => {
              const active = by !== undefined && sort.by === by;
              return (
                <th key={label} aria-sort={active ? (sort.dir === 1 ? "ascending" : "descending") : undefined}>
                  {by ? (
                    <button type="button" className={`dv-sort${active ? " on" : ""}`} onClick={() => sortBy(by)}>
                      {label}
                      {active && <span aria-hidden>{sort.dir === 1 ? "↑" : "↓"}</span>}
                    </button>
                  ) : (
                    <span className={hidden ? "sr-only" : undefined}>{label}</span>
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
            // Cuánto falta, en la fecha contra la que se cuenta: la entrega o, si falta, el fin.
            const note = limit.text && <small className={limit.late ? "late" : limit.text === "vence hoy" ? "today" : undefined}>{limit.text}</small>;
            return (
              <tr
                key={t.id}
                className={`it-row${t.status === "done" ? " it-done" : ""}${t.id === openId ? " on" : ""}`}
                // Con teclado, el botón Abrir o el del título.
                onClick={(e) => {
                  if (!(e.target as Element).closest("button, select")) onOpen(t);
                }}
              >
                <td>
                  <button type="button" className="it-open" onClick={() => onOpen(t)}>
                    {t.title}
                  </button>
                  {/* Solo el comienzo (dos renglones); entera está en el detalle. */}
                  {t.description && <p className="it-desc">{plainDescription(t.description)}</p>}
                </td>
                <td data-label="Estado">
                  <StatusPill
                    id={`plan-status-${t.id}`}
                    ready={ready}
                    value={t.status}
                    label={`Estado de ${t.title}`}
                    disabled={t.id === openId}
                    onChange={(status, id) => onChange(t, { status }, id)}
                  />
                </td>
                <td data-label="Prioridad">
                  <PriorityPill
                    id={`plan-priority-${t.id}`}
                    value={t.priority}
                    label={`Prioridad de ${t.title}`}
                    disabled={t.id === openId}
                    onChange={(priority, id) => onChange(t, { priority }, id)}
                  />
                </td>
                <td data-label="Responsable">
                  {assignee ? (
                    <span className="it-who">
                      <UserAvatar className="av" name={assignee.name} avatarUrl={assignee.avatarUrl} />
                      <span title={assignee.name}>{assignee.name}</span>
                    </span>
                  ) : (
                    <span className="muted">Sin asignar</span>
                  )}
                </td>
                <td data-label="Inicio y fin">
                  {workDates(t, today)}
                  {!t.due_date && t.end_date && note}
                </td>
                <td data-label="Entrega">
                  {t.due_date ? <b className="it-due">{planDate(t.due_date, today)}</b> : NONE}
                  {t.due_date && note}
                </td>
                <td data-label="Avance">
                  {progress.total > 0 ? (
                    <span className="it-progress">
                      {progress.done} de {progress.total}
                      <span className="it-track" aria-hidden>
                        <i style={{ width: `${progress.percent}%` }} />
                      </span>
                    </span>
                  ) : (
                    NONE
                  )}
                </td>
                <td>
                  <ActionButton icon="expand" onClick={() => onOpen(t)} title={`Abrir ${t.title}`}>
                    Abrir
                  </ActionButton>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
