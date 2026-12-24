"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useOptimistic, useRef, useState, useTransition } from "react";
import { Icon } from "@/components/icons";
import { EmptyState } from "@/components/ui";
import { PLAN_DATES_SQL, PLAN_STATUSES, type PlanFilter, type PlanStatus, type PlanTask, matches, statusOf } from "@/lib/it-plan";
import { setPlanStatus } from "./actions";
import { PlanDialog } from "./plan-dialog";
import { PlanGantt } from "./plan-gantt";
import { PlanTable, statusSelectId } from "./plan-table";

export type PlanMember = { id: string; name: string; avatarUrl: string | null; active: boolean };

const ALL: PlanFilter = { status: "", assignee: "", showDone: false };

// Plan de acción: los mismos datos en tabla o en Gantt (`?vista=gantt`), con los
// mismos filtros. El estado se ve cambiado en el momento; si no se pudo guardar,
// vuelve al que tenía.
export function PlanView({ tasks, members, today, ready }: { tasks: PlanTask[]; members: PlanMember[]; today: string; ready: boolean }) {
  const gantt = useSearchParams().get("vista") === "gantt";
  const [shown, patch] = useOptimistic(tasks, (list, change: { id: string; status: PlanStatus }) =>
    list.map((t) => (t.id === change.id ? { ...t, ...change } : t)),
  );
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [filter, setFilter] = useState<PlanFilter>(ALL);
  const [open, setOpen] = useState<PlanTask | "new" | null>(null);

  // Al cambiar el estado la fila puede moverse o salir de la lista y el teclado
  // perdería el foco: vuelve a su desplegable o, si ya no está, al aviso.
  const refocus = useRef<string | null>(null);
  const noticeRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (!refocus.current) return;
    if (document.activeElement === document.body) (document.getElementById(statusSelectId(refocus.current)) ?? noticeRef.current)?.focus();
    if (!pending) refocus.current = null;
  });

  // Sin volver al server: los datos son los mismos en las dos vistas.
  function show(next: boolean) {
    const url = new URL(window.location.href);
    if (next) url.searchParams.set("vista", "gantt");
    else url.searchParams.delete("vista");
    window.history.pushState(null, "", url);
  }

  function changeFilter(change: Partial<PlanFilter>) {
    setNotice(null);
    setFilter((f) => ({ ...f, ...change }));
  }

  function changeStatus(task: PlanTask, status: PlanStatus) {
    refocus.current = task.id;
    startTransition(async () => {
      setError(null);
      setNotice(matches({ ...task, status }, filter) ? null : `“${task.title}” pasó a ${statusOf(status).label} y ya no entra en esta lista.`);
      patch({ id: task.id, status });
      const result = await setPlanStatus(task.id, status);
      if (result.ok) return;
      setNotice(null);
      setError(result.error);
    });
  }

  const visible = shown.filter((t) => matches(t, filter));
  const doneCount = shown.filter((t) => matches(t, { ...filter, status: "done" })).length;
  const people = members.filter((m) => m.id === filter.assignee || shown.some((t) => t.assignee_id === m.id));

  return (
    <>
      <div className="it-bar">
        <div className="range" role="group" aria-label="Vista">
          <button type="button" className={gantt ? undefined : "on"} aria-pressed={!gantt} onClick={() => show(false)}>
            Tabla
          </button>
          <button type="button" className={gantt ? "on" : undefined} aria-pressed={gantt} onClick={() => show(true)}>
            Gantt
          </button>
        </div>
        <select
          className="it-select"
          aria-label="Filtrar por estado"
          value={filter.status}
          onChange={(e) => changeFilter({ status: e.target.value as PlanFilter["status"] })}
        >
          <option value="">Estado: todos</option>
          {PLAN_STATUSES.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </select>
        <select
          className="it-select"
          aria-label="Filtrar por responsable"
          value={filter.assignee}
          onChange={(e) => changeFilter({ assignee: e.target.value })}
        >
          <option value="">Responsable: todos</option>
          {people.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
          <option value="none">Sin asignar</option>
        </select>
        {!filter.status && doneCount > 0 && (
          <button
            type="button"
            className={`chip${filter.showDone ? " on" : ""}`}
            aria-pressed={filter.showDone}
            onClick={() => changeFilter({ showDone: !filter.showDone })}
          >
            Ver terminadas ({doneCount})
          </button>
        )}
        <button type="button" className="connect-btn" onClick={() => setOpen("new")}>
          <Icon name="plus" size={17} strokeWidth={2} />
          Nueva tarea
        </button>
      </div>

      {!ready && (
        <p className="it-sql">
          Para usar inicio, fin previsto, hitos y el estado “En prueba” falta correr <code>{PLAN_DATES_SQL}</code> en Supabase. Mientras
          tanto, lo ya cargado se ve y se edita como antes.
        </p>
      )}
      <div role="alert">{error && <p className="form-error">{error}</p>}</div>
      <div role="status">
        {notice && (
          <p className="it-notice" ref={noticeRef} tabIndex={-1}>
            {notice}
          </p>
        )}
      </div>

      <div className={`card${gantt && visible.length > 0 ? " it-gantt-card" : ""}`}>
        {visible.length === 0 ? (
          shown.length === 0 ? (
            <EmptyState label="Sin tareas">Todavía no hay tareas en el plan. Creá la primera con “Nueva tarea”.</EmptyState>
          ) : (
            <EmptyState label="Nada para mostrar">
              {filter.status || filter.assignee ? "Ninguna tarea coincide con estos filtros." : "No quedan tareas activas: están todas terminadas."}
            </EmptyState>
          )
        ) : gantt ? (
          <PlanGantt tasks={visible} members={members} today={today} onOpen={setOpen} />
        ) : (
          <PlanTable tasks={visible} members={members} today={today} ready={ready} onOpen={setOpen} onStatus={changeStatus} />
        )}
      </div>

      {open && (
        <PlanDialog task={open === "new" ? null : open} members={members} today={today} ready={ready} onClose={() => setOpen(null)} />
      )}
    </>
  );
}
