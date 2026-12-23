"use client";

import { useEffect, useOptimistic, useRef, useState, useTransition } from "react";
import { ActionButton, ConfirmDialog } from "@/components/actions";
import { Icon } from "@/components/icons";
import { UserAvatar } from "@/components/user-avatar";
import { shortDate } from "@/lib/format";
import { PLAN_COLUMNS, type PlanCard, columnCards, setStep, stepsProgress } from "@/lib/it-plan";
import type { TaskStatus } from "@/lib/tasks";
import { type PlanResult, deletePlanCard, movePlanCard, togglePlanStep } from "./actions";
import { PlanCardDialog } from "./plan-card-dialog";

export type PlanMember = { id: string; name: string; avatarUrl: string | null; active: boolean };

const selectId = (cardId: string) => `plan-columna-${cardId}`;

// Tablero del plan de acción. La columna se cambia con el desplegable de cada
// tarjeta (teclado y celular) o arrastrándola con el mouse. Mover y tildar se ven
// en el momento; si no se pudo guardar, la tarjeta vuelve a como estaba.
export function PlanBoard({ cards, members, today }: { cards: PlanCard[]; members: PlanMember[]; today: string }) {
  const [shown, patch] = useOptimistic(cards, (list, change: Partial<PlanCard> & { id: string }) =>
    list.map((c) => (c.id === change.id ? { ...c, ...change } : c)),
  );
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<PlanCard | "new" | null>(null);
  const [deleting, setDeleting] = useState<PlanCard | null>(null);
  const [over, setOver] = useState<TaskStatus | null>(null);
  const dragged = useRef<string | null>(null);
  // Al cambiar de columna la tarjeta se vuelve a montar y el teclado perdería el
  // foco: se le devuelve al mismo desplegable.
  const refocus = useRef<string | null>(null);

  useEffect(() => {
    if (!refocus.current) return;
    if (document.activeElement === document.body) document.getElementById(selectId(refocus.current))?.focus();
    if (!pending) refocus.current = null;
  });

  const run = (change: Partial<PlanCard> & { id: string }, action: () => Promise<PlanResult>) =>
    startTransition(async () => {
      setError(null);
      patch(change);
      const result = await action();
      if (!result.ok) setError(result.error);
    });

  const move = (id: string, status: TaskStatus) => run({ id, status }, () => movePlanCard(id, status));

  function drop(status: TaskStatus) {
    const card = shown.find((c) => c.id === dragged.current);
    dragged.current = null;
    setOver(null);
    if (card && card.status !== status) move(card.id, status);
  }

  return (
    <>
      <div className="it-bar">
        <p>El desarrollo de la intranet, cargado a mano.</p>
        <button type="button" className="connect-btn" onClick={() => setEditing("new")}>
          <Icon name="plus" size={17} strokeWidth={2} />
          Nueva tarjeta
        </button>
      </div>
      <div role="alert">{error && <p className="form-error">{error}</p>}</div>

      <div className="task-cols">
        {PLAN_COLUMNS.map((col) => {
          const items = columnCards(shown, col.status);
          return (
            <section
              key={col.status}
              className={`task-col${over === col.status ? " it-over" : ""}`}
              style={{ "--col": col.color } as React.CSSProperties}
              aria-label={col.title}
              onDragOver={(e) => {
                if (!dragged.current) return;
                e.preventDefault();
                setOver(col.status);
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(null);
              }}
              onDrop={(e) => {
                if (!dragged.current) return;
                e.preventDefault();
                drop(col.status);
              }}
            >
              <div className="task-col-h">
                <span className="dot" />
                <b>{col.title}</b>
                <span className="count">{items.length}</span>
              </div>
              {items.length === 0 ? (
                <div className="empty">Sin tarjetas</div>
              ) : (
                items.map((c) => (
                  <PlanCardItem
                    key={c.id}
                    card={c}
                    today={today}
                    assignee={members.find((m) => m.id === c.assignee_id)}
                    onMove={(status) => {
                      refocus.current = c.id;
                      move(c.id, status);
                    }}
                    onStep={(stepId, done) =>
                      run({ id: c.id, steps: setStep(c.steps, stepId, done) }, () => togglePlanStep(c.id, stepId, done))
                    }
                    onEdit={() => setEditing(c)}
                    onDelete={() => setDeleting(c)}
                    onDragStart={() => {
                      dragged.current = c.id;
                    }}
                    onDragEnd={() => {
                      dragged.current = null;
                      setOver(null);
                    }}
                  />
                ))
              )}
            </section>
          );
        })}
      </div>

      {editing && (
        <PlanCardDialog card={editing === "new" ? null : editing} members={members} onClose={() => setEditing(null)} />
      )}
      {deleting && (
        <ConfirmDialog
          title="Borrar tarjeta"
          confirmLabel="Borrar"
          onConfirm={() => deletePlanCard(deleting.id)}
          onClose={() => setDeleting(null)}
        >
          Se borra <b>{deleting.title}</b> con sus pasos. No se puede deshacer.
        </ConfirmDialog>
      )}
    </>
  );
}

function PlanCardItem({
  card,
  today,
  assignee,
  onMove,
  onStep,
  onEdit,
  onDelete,
  onDragStart,
  onDragEnd,
}: {
  card: PlanCard;
  today: string;
  assignee?: PlanMember;
  onMove: (status: TaskStatus) => void;
  onStep: (stepId: string, done: boolean) => void;
  onEdit: () => void;
  onDelete: () => void;
  onDragStart: () => void;
  onDragEnd: () => void;
}) {
  const finished = card.status === "done";
  const late = !finished && !!card.due_date && card.due_date <= today;
  const progress = stepsProgress(card.steps);

  return (
    <article
      className="task it-card"
      draggable
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", card.title);
        onDragStart();
      }}
      onDragEnd={onDragEnd}
    >
      <span className={`prio ${card.priority}`}>{card.priority}</span>
      <p className={finished ? "done" : undefined}>{card.title}</p>
      {card.description && <div className="it-desc">{card.description}</div>}

      {progress.total > 0 && (
        <details className="it-steps">
          <summary>
            <span>Pasos</span>
            <span className="it-track" aria-hidden>
              <i style={{ width: `${progress.percent}%` }} />
            </span>
            <span>
              {progress.done} de {progress.total}
            </span>
          </summary>
          {card.steps.map((s) => (
            <label key={s.id} className={s.done ? "on" : undefined}>
              <input type="checkbox" checked={s.done} onChange={(e) => onStep(s.id, e.target.checked)} />
              <span>{s.text}</span>
            </label>
          ))}
        </details>
      )}

      <div className="foot">
        <span className={`due${late ? " late" : ""}`}>
          <Icon name="clock" size={13} strokeWidth={2} />
          {!card.due_date
            ? "Sin fecha límite"
            : finished || card.due_date > today
              ? shortDate(card.due_date)
              : card.due_date === today
                ? "Vence hoy"
                : `Venció el ${shortDate(card.due_date)}`}
        </span>
        {assignee ? (
          <span title={assignee.name}>
            <UserAvatar className="who" name={assignee.name} avatarUrl={assignee.avatarUrl} />
            <span className="sr-only">Responsable: {assignee.name}</span>
          </span>
        ) : (
          <span className="muted" style={{ fontSize: 12 }}>
            Sin asignar
          </span>
        )}
      </div>

      <div className="it-acts">
        <select
          id={selectId(card.id)}
          value={card.status}
          onChange={(e) => onMove(e.target.value as TaskStatus)}
          aria-label={`Columna de ${card.title}`}
        >
          {PLAN_COLUMNS.map((c) => (
            <option key={c.status} value={c.status}>
              {c.title}
            </option>
          ))}
        </select>
        <ActionButton icon="pencil" onClick={onEdit}>
          Editar
        </ActionButton>
        <ActionButton icon="trash" danger onClick={onDelete}>
          Borrar
        </ActionButton>
      </div>
    </article>
  );
}
