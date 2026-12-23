"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { ActionButton } from "@/components/actions";
import { Busy } from "@/components/loader";
import { PLAN_COLUMNS, PLAN_MAX, PLAN_PRIORITIES, type PlanCard, type PlanFields } from "@/lib/it-plan";
import type { TaskPriority, TaskStatus } from "@/lib/tasks";
import { savePlanCard } from "./actions";
import type { PlanMember } from "./plan-board";

const EMPTY: PlanFields = {
  title: "",
  description: null,
  status: "todo",
  priority: "media",
  assignee_id: null,
  due_date: null,
  steps: [],
};

// Crear o editar una tarjeta. Se monta al pedirlo y se abre solo, como ConfirmDialog.
export function PlanCardDialog({ card, members, onClose }: { card: PlanCard | null; members: PlanMember[]; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [form, setForm] = useState<PlanFields>(card ?? EMPTY);
  // Paso recién agregado: su campo toma el foco al aparecer.
  const [added, setAdded] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    ref.current?.showModal();
  }, []);

  const set = (change: Partial<PlanFields>) => setForm((f) => ({ ...f, ...change }));
  const close = () => {
    if (!pending) ref.current?.close();
  };

  function addStep() {
    if (form.steps.length >= PLAN_MAX.steps) return;
    const id = crypto.randomUUID();
    set({ steps: [...form.steps, { id, text: "", done: false }] });
    setAdded(id);
  }

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const result = await savePlanCard(card && { id: card.id, updatedAt: card.updated_at }, form);
      if (!result.ok) return setError(result.error);
      ref.current?.close();
    });
  }

  return (
    <dialog
      ref={ref}
      className="modal"
      aria-labelledby="plan-card-title"
      onClose={onClose}
      onCancel={(e) => {
        if (pending) e.preventDefault();
      }}
    >
      <form className="modal-card modal-form it-dialog" onSubmit={submit} noValidate>
        <div className="modal-head">
          <h2 id="plan-card-title">{card ? "Editar tarjeta" : "Nueva tarjeta"}</h2>
          <button type="button" className="modal-close" onClick={close} disabled={pending} aria-label="Cerrar">
            ×
          </button>
        </div>

        <div className="stack-form">
          <label>
            <span>Título</span>
            <input value={form.title} maxLength={PLAN_MAX.title} onChange={(e) => set({ title: e.target.value })} autoComplete="off" autoFocus />
          </label>
          <label>
            <span>Descripción</span>
            <textarea
              rows={4}
              value={form.description ?? ""}
              maxLength={PLAN_MAX.description}
              onChange={(e) => set({ description: e.target.value })}
            />
          </label>
          <div className="form-row">
            <label>
              <span>Columna</span>
              <select value={form.status} onChange={(e) => set({ status: e.target.value as TaskStatus })}>
                {PLAN_COLUMNS.map((c) => (
                  <option key={c.status} value={c.status}>
                    {c.title}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>Prioridad</span>
              <select value={form.priority} onChange={(e) => set({ priority: e.target.value as TaskPriority })}>
                {PLAN_PRIORITIES.map((p) => (
                  <option key={p.value} value={p.value}>
                    {p.label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>Responsable (opcional)</span>
              <select value={form.assignee_id ?? ""} onChange={(e) => set({ assignee_id: e.target.value || null })}>
                <option value="">Sin asignar</option>
                {members
                  .filter((m) => m.active || m.id === card?.assignee_id)
                  .map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.active ? m.name : `${m.name} (inactivo)`}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              <span>Fecha límite (opcional)</span>
              <input type="date" value={form.due_date ?? ""} onChange={(e) => set({ due_date: e.target.value || null })} />
            </label>
          </div>

          <fieldset className="it-steps-edit">
            <legend>Pasos</legend>
            {form.steps.map((s, i) => (
              <div key={s.id}>
                <input
                  type="checkbox"
                  checked={s.done}
                  onChange={(e) => set({ steps: form.steps.map((x) => (x.id === s.id ? { ...x, done: e.target.checked } : x)) })}
                  aria-label={`Paso ${i + 1} hecho`}
                />
                <input
                  value={s.text}
                  maxLength={PLAN_MAX.step}
                  onChange={(e) => set({ steps: form.steps.map((x) => (x.id === s.id ? { ...x, text: e.target.value } : x)) })}
                  // Enter suma otro paso en lugar de guardar la tarjeta.
                  onKeyDown={(e) => {
                    if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
                    e.preventDefault();
                    addStep();
                  }}
                  aria-label={`Paso ${i + 1}`}
                  autoComplete="off"
                  autoFocus={s.id === added}
                />
                <ActionButton icon="trash" danger onClick={() => set({ steps: form.steps.filter((x) => x.id !== s.id) })}>
                  Quitar
                </ActionButton>
              </div>
            ))}
            <ActionButton icon="plus" onClick={addStep} disabled={form.steps.length >= PLAN_MAX.steps}>
              Agregar paso
            </ActionButton>
          </fieldset>
        </div>

        <div role="alert">{error && <p className="form-error modal-error">{error}</p>}</div>

        <div className="modal-actions">
          <button type="button" className="btn-secondary" onClick={close} disabled={pending}>
            Cancelar
          </button>
          <button type="submit" className="btn-primary" disabled={pending}>
            {pending ? <Busy>Guardando</Busy> : card ? "Guardar" : "Crear tarjeta"}
          </button>
        </div>
      </form>
    </dialog>
  );
}
