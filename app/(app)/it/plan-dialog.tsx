"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { ActionButton, ConfirmDialog } from "@/components/actions";
import { Busy } from "@/components/loader";
import { PLAN_MAX, PLAN_PRIORITIES, PLAN_STATUSES, type PlanFields, type PlanMilestone, type PlanStatus, type PlanTask } from "@/lib/it-plan";
import type { TaskPriority } from "@/lib/tasks";
import { deletePlanTask, savePlanTask } from "./actions";
import type { PlanMember } from "./plan-view";

const EMPTY: PlanFields = {
  title: "",
  description: null,
  status: "todo",
  priority: "media",
  assignee_id: null,
  start_date: null,
  end_date: null,
  due_date: null,
  milestones: [],
  steps: [],
};

// Detalle de una tarea: verla, editarla, tildar pasos y borrarla; sin `task`, crear
// una. Se monta al pedirlo y se abre solo. `ready` false = falta el SQL de fechas: los
// campos nuevos no se ofrecen porque no se podrían guardar.
export function PlanDialog({
  task,
  members,
  today,
  ready,
  onClose,
}: {
  task: PlanTask | null;
  members: PlanMember[];
  today: string;
  ready: boolean;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [form, setForm] = useState<PlanFields>(task ?? EMPTY);
  // Paso o hito recién agregado: su campo toma el foco al aparecer.
  const [added, setAdded] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [asking, setAsking] = useState<"delete" | "discard" | null>(null);
  const [pending, startTransition] = useTransition();
  // Se confirmó en el otro modal: al cerrarse ese, se cierra también este.
  const leaving = useRef(false);

  useEffect(() => {
    ref.current?.showModal();
  }, []);

  const set = (change: Partial<PlanFields>) => setForm((f) => ({ ...f, ...change }));
  const setMilestone = (id: string, change: Partial<PlanMilestone>) =>
    set({ milestones: form.milestones.map((m) => (m.id === id ? { ...m, ...change } : m)) });

  // Un paso tildado también es un cambio: cerrar sin guardar pregunta antes.
  function close() {
    if (pending) return;
    if (JSON.stringify(form) !== JSON.stringify(task ?? EMPTY)) setAsking("discard");
    else ref.current?.close();
  }

  function addStep() {
    if (form.steps.length >= PLAN_MAX.steps) return;
    const id = crypto.randomUUID();
    set({ steps: [...form.steps, { id, text: "", done: false }] });
    setAdded(id);
  }

  function addMilestone() {
    const id = crypto.randomUUID();
    set({ milestones: [...form.milestones, { id, name: "", date: form.end_date ?? form.start_date ?? today, done: false }] });
    setAdded(id);
  }

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      // Un hito agregado y sin nombre se descarta, igual que un paso vacío.
      const known = new Set(task?.milestones.map((m) => m.id));
      const milestones = form.milestones.filter((m) => m.name.trim() || known.has(m.id));
      const result = await savePlanTask(task && { id: task.id, updatedAt: task.updated_at }, { ...form, milestones });
      if (!result.ok) return setError(result.error);
      ref.current?.close();
    });
  }

  return (
    <>
      <dialog
        ref={ref}
        className="modal"
        aria-labelledby="plan-task-title"
        onClose={onClose}
        onCancel={(e) => {
          e.preventDefault();
          close();
        }}
      >
        <form className="modal-card modal-form it-dialog" onSubmit={submit} noValidate>
          <div className="modal-head">
            <h2 id="plan-task-title">{task ? "Detalle de la tarea" : "Nueva tarea"}</h2>
            <button type="button" className="modal-close" onClick={close} disabled={pending} aria-label="Cerrar">
              ×
            </button>
          </div>

          <div className="stack-form">
            <label>
              <span>Título</span>
              {/* Al abrir una que ya existe no toma el foco: en el celular taparía todo con el teclado. */}
              <input value={form.title} maxLength={PLAN_MAX.title} onChange={(e) => set({ title: e.target.value })} autoComplete="off" autoFocus={!task} />
            </label>
            <label>
              <span>Descripción</span>
              <textarea rows={3} value={form.description ?? ""} maxLength={PLAN_MAX.description} onChange={(e) => set({ description: e.target.value || null })} />
            </label>
            <div className="form-row it-three">
              <label>
                <span>Estado</span>
                <select value={form.status} onChange={(e) => set({ status: e.target.value as PlanStatus })}>
                  {PLAN_STATUSES.filter((s) => ready || s.value !== "testing").map((s) => (
                    <option key={s.value} value={s.value}>
                      {s.label}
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
                <span>Responsable</span>
                <select value={form.assignee_id ?? ""} onChange={(e) => set({ assignee_id: e.target.value || null })}>
                  <option value="">Sin asignar</option>
                  {members
                    .filter((m) => m.active || m.id === task?.assignee_id)
                    .map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.active ? m.name : `${m.name} (inactivo)`}
                      </option>
                    ))}
                </select>
              </label>
            </div>
            <div className={`form-row${ready ? " it-three" : ""}`}>
              {ready && (
                <>
                  <label>
                    <span>Inicio</span>
                    <input type="date" value={form.start_date ?? ""} onChange={(e) => set({ start_date: e.target.value || null })} />
                  </label>
                  <label>
                    <span>Fin previsto</span>
                    <input type="date" value={form.end_date ?? ""} onChange={(e) => set({ end_date: e.target.value || null })} />
                  </label>
                </>
              )}
              <label>
                <span>Entrega</span>
                <input type="date" value={form.due_date ?? ""} onChange={(e) => set({ due_date: e.target.value || null })} />
              </label>
            </div>

            <fieldset className="it-list">
              <legend>Pasos</legend>
              {form.steps.map((s, i) => (
                <div key={s.id}>
                  <label className="it-check">
                    <input
                      type="checkbox"
                      checked={s.done}
                      onChange={(e) => set({ steps: form.steps.map((x) => (x.id === s.id ? { ...x, done: e.target.checked } : x)) })}
                      aria-label={`Paso ${i + 1} hecho`}
                    />
                  </label>
                  <input
                    value={s.text}
                    maxLength={PLAN_MAX.step}
                    onChange={(e) => set({ steps: form.steps.map((x) => (x.id === s.id ? { ...x, text: e.target.value } : x)) })}
                    // Enter suma otro paso en lugar de guardar la tarea.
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

            {ready && (
              <fieldset className="it-list">
                <legend>Hitos</legend>
                {form.milestones.map((m, i) => (
                  <div key={m.id} className="it-milestone">
                    <label className="it-check">
                      <input
                        type="checkbox"
                        checked={m.done}
                        onChange={(e) => setMilestone(m.id, { done: e.target.checked })}
                        aria-label={`Hito ${i + 1} hecho`}
                      />
                    </label>
                    <input
                      value={m.name}
                      maxLength={PLAN_MAX.milestone}
                      onChange={(e) => setMilestone(m.id, { name: e.target.value })}
                      aria-label={`Nombre del hito ${i + 1}`}
                      placeholder="Nombre del hito"
                      autoComplete="off"
                      autoFocus={m.id === added}
                    />
                    <input type="date" value={m.date} onChange={(e) => setMilestone(m.id, { date: e.target.value })} aria-label={`Fecha del hito ${i + 1}`} />
                    <ActionButton icon="trash" danger onClick={() => set({ milestones: form.milestones.filter((x) => x.id !== m.id) })}>
                      Quitar
                    </ActionButton>
                  </div>
                ))}
                <ActionButton icon="plus" onClick={addMilestone} disabled={form.milestones.length >= PLAN_MAX.milestones}>
                  Agregar hito
                </ActionButton>
              </fieldset>
            )}
          </div>

          <div role="alert">{error && <p className="form-error modal-error">{error}</p>}</div>

          <div className="modal-actions">
            {task && (
              <button type="button" className="btn-secondary it-delete" onClick={() => setAsking("delete")} disabled={pending}>
                Borrar
              </button>
            )}
            <button type="button" className="btn-secondary" onClick={close} disabled={pending}>
              Cancelar
            </button>
            <button type="submit" className="btn-primary" disabled={pending}>
              {pending ? <Busy>Guardando</Busy> : task ? "Guardar" : "Crear tarea"}
            </button>
          </div>
        </form>
      </dialog>

      {asking && (
        <ConfirmDialog
          title={asking === "delete" ? "Borrar tarea" : "Hay cambios sin guardar"}
          confirmLabel={asking === "delete" ? "Borrar" : "Descartar"}
          pendingLabel={asking === "delete" ? "Borrando" : "Descartando"}
          onConfirm={async () => {
            const result = asking === "delete" && task ? await deletePlanTask(task.id) : { ok: true, error: null };
            leaving.current = result.ok;
            return result;
          }}
          onClose={() => {
            setAsking(null);
            if (leaving.current) ref.current?.close();
          }}
        >
          {asking === "delete" ? (
            <>
              Se borra <b>{task?.title}</b> con sus pasos e hitos. No se puede deshacer.
            </>
          ) : (
            "Si cerrás ahora, se pierde lo que cambiaste en esta tarea."
          )}
        </ConfirmDialog>
      )}
    </>
  );
}
