"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useOptimistic, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { ConfirmDialog } from "@/components/actions";
import { Icon } from "@/components/icons";
import { ScrollTabs } from "@/components/scroll-tabs";
import { EmptyState } from "@/components/ui";
import { PLAN_DATES_SQL, PLAN_FILES_SQL, PLAN_STATUSES, type PlanChange, type PlanFilter, type PlanStatus, type PlanTask, matches, statusOf } from "@/lib/it-plan";
import { updatePlanTask } from "./actions";
import { PlanGantt } from "./plan-gantt";
import { PlanPanel } from "./plan-panel";
import { PlanTable } from "./plan-table";

export type PlanMember = { id: string; name: string; avatarUrl: string | null; active: boolean };

const ALL: PlanFilter = { status: "", assignee: "", showDone: false };

// Plan de acción: los mismos datos en tabla o en Gantt (`?vista=gantt`), con los
// mismos filtros. Lo que se cambia en la fila se ve en el momento; si no se pudo
// guardar, vuelve a lo que tenía.
export function PlanView({
  tasks,
  members,
  today,
  ready,
  attach,
}: {
  tasks: PlanTask[];
  members: PlanMember[];
  today: string;
  // Si ya se corrieron el SQL de fechas e hitos y el de links y archivos.
  ready: boolean;
  attach: boolean;
}) {
  const gantt = useSearchParams().get("vista") === "gantt";
  const [shown, patch] = useOptimistic(tasks, (list, { id, change }: { id: string; change: PlanChange }) =>
    list.map((t) => (t.id === id ? { ...t, ...change } : t)),
  );
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [filter, setFilter] = useState<PlanFilter>(ALL);
  const [open, setOpen] = useState<string | null>(null);

  // Al cambiar algo la fila puede moverse o salir de la lista y el teclado
  // perdería el foco: vuelve al mismo campo o, si ya no está, al aviso.
  const refocus = useRef<string | null>(null);
  const noticeRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (!refocus.current) return;
    if (document.activeElement === document.body) (document.getElementById(refocus.current) ?? noticeRef.current)?.focus();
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

  // `focusId`: el campo que se tocó, para devolverle el foco.
  function changeTask(task: PlanTask, change: PlanChange, focusId: string) {
    const next = { ...task, ...change };
    refocus.current = focusId;
    startTransition(async () => {
      setError(null);
      setNotice(matches(next, filter) ? null : `“${task.title}” pasó a ${statusOf(next.status).label} y ya no entra en esta lista.`);
      patch({ id: task.id, change });
      const result = await updatePlanTask(task.id, change);
      if (result.ok) return;
      setNotice(null);
      setError(result.error);
    });
  }

  // Con un cambio de su fila todavía guardándose se espera: el panel tiene que abrir con el
  // updated_at nuevo, o al guardar parecería que lo cambió otra persona.
  const saved = tasks.find((t) => t.id === open);
  const opened = saved && shown.includes(saved) ? saved : undefined;

  // Abre otro ticket o cierra el panel (null); con cambios sin guardar, pregunta antes.
  const dirtyRef = useRef(false);
  const [leaving, setLeaving] = useState<{ to: string | null } | null>(null);
  function go(to: string | null) {
    if (to === open) return;
    if (dirtyRef.current) setLeaving({ to });
    else setOpen(to);
  }
  const openTask = (t: PlanTask) => go(t.id);

  const visible = shown.filter((t) => matches(t, filter));
  // Los botones de estado, con cuántos hay de cada uno para el responsable elegido.
  const mine = shown.filter((t) => matches(t, { ...filter, status: "", showDone: true }));
  const count = (status: PlanStatus) => mine.filter((t) => t.status === status).length;
  const tabs = [
    { key: "active", label: "Activos", color: null, n: mine.length - count("done"), on: !filter.status && !filter.showDone, to: { status: "", showDone: false } },
    ...PLAN_STATUSES.filter((s) => count(s.value) > 0 || filter.status === s.value).map((s) => ({
      key: s.value,
      label: s.label,
      color: s.color,
      n: count(s.value),
      on: filter.status === s.value,
      to: { status: s.value, showDone: false },
    })),
    { key: "all", label: "Todos", color: null, n: mine.length, on: !filter.status && filter.showDone, to: { status: "", showDone: true } },
  ] satisfies { key: string; label: string; color: string | null; n: number; on: boolean; to: Partial<PlanFilter> }[];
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
        <button type="button" className="connect-btn" onClick={() => go("new")}>
          <Icon name="plus" size={17} strokeWidth={2} />
          Nuevo ticket
        </button>
      </div>
      {shown.length > 0 && (
        <ScrollTabs className="it-states" label="Filtrar por estado" current={filter.status}>
          {tabs.map((s) => (
            <button key={s.key} type="button" className={s.on ? "on" : undefined} aria-pressed={s.on} onClick={() => changeFilter(s.to)}>
              {s.color && <i style={{ background: s.color }} aria-hidden />}
              {s.label}
              <span>{s.n}</span>
            </button>
          ))}
        </ScrollTabs>
      )}

      {!ready && (
        <p className="it-sql">
          Para usar inicio, fin previsto, hitos y el estado “En prueba” falta correr <code>{PLAN_DATES_SQL}</code> en Supabase. Mientras
          tanto, lo ya cargado se ve y se edita como antes.
        </p>
      )}
      {ready && !attach && (
        <p className="it-sql">
          Para adjuntar links y archivos a los tickets falta correr <code>{PLAN_FILES_SQL}</code> en Supabase.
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
            <EmptyState label="Sin tickets">Todavía no hay tickets en el plan. Creá el primero con “Nuevo ticket”.</EmptyState>
          ) : (
            <EmptyState label="Nada para mostrar">
              {filter.status || filter.assignee ? "Ningún ticket coincide con estos filtros." : "No quedan tickets activos: están todos terminados."}
            </EmptyState>
          )
        ) : gantt ? (
          <PlanGantt tasks={visible} members={members} today={today} openId={open} onOpen={openTask} />
        ) : (
          <PlanTable tasks={visible} members={members} today={today} ready={ready} openId={open} onOpen={openTask} onChange={changeTask} />
        )}
      </div>

      {/* Atenúa todo menos el panel. No tapa los clics: la lista sigue usable. */}
      {(open === "new" || opened) && createPortal(<div className="it-scrim" aria-hidden />, document.body)}
      {(open === "new" || opened) && (
        <PlanPanel
          key={open}
          initial={opened ?? null}
          members={members}
          today={today}
          ready={ready}
          attach={attach}
          dirtyRef={dirtyRef}
          onClose={() => go(null)}
          onDone={() => setOpen(null)}
        />
      )}
      {leaving && (
        <ConfirmDialog
          title="Hay cambios sin guardar"
          confirmLabel="Descartar"
          pendingLabel="Descartando"
          onConfirm={async () => {
            setOpen(leaving.to);
            return { ok: true, error: null };
          }}
          onClose={() => setLeaving(null)}
        >
          Si seguís, se pierde lo que cambiaste en este ticket.
        </ConfirmDialog>
      )}
    </>
  );
}
