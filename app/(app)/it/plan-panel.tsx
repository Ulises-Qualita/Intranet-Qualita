"use client";

import dynamic from "next/dynamic";
import { type RefObject, useEffect, useEffectEvent, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { ActionButton, ConfirmDialog } from "@/components/actions";
import { Icon, type IconName } from "@/components/icons";
import { Busy, Loading } from "@/components/loader";
import { UserAvatar } from "@/components/user-avatar";
import { deadlineOf } from "@/lib/it-gantt";
import { PLAN_BUCKET, PLAN_MAX, type PlanFields, type PlanFile, type PlanMilestone, type PlanTask, stepsProgress } from "@/lib/it-plan";
import { createClient } from "@/lib/supabase/client";
import { createPlanUpload, deletePlanTask, discardPlanUploads, savePlanTask } from "./actions";
import { type NewFile, PlanFiles, PlanLinks } from "./plan-attachments";
import { PriorityPill, StatusPill } from "./plan-pills";
import type { PlanMember } from "./plan-view";

// El editor pesa: se baja recién al abrir un ticket.
const PlanEditor = dynamic(() => import("./plan-editor"), { ssr: false, loading: () => <Loading rows={3}>Abriendo la descripción</Loading> });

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
  links: [],
  files: [],
};

const DATES = [
  { key: "start_date", label: "Inicio", icon: "calendar" },
  { key: "end_date", label: "Fin previsto", icon: "clock" },
  { key: "due_date", label: "Entrega", icon: "check" },
] as const;

// Mismo corte que "móvil" en globals.css: ahí ocupa toda la pantalla.
const FULL_SCREEN = "(max-width: 820px), (max-width: 1000px) and (max-height: 500px)";

// Lo que se puede tocar fuera del panel sin que se cierre: un ticket (cambia a ese), un
// botón, un filtro u otro diálogo.
const USABLE = "a, button, select, input, textarea, label, dialog, .it-row";

// Un renglón de propiedades: ícono, nombre y valor.
function Prop({ icon, label, children }: { icon: IconName; label: string; children: React.ReactNode }) {
  return (
    <div>
      <span className="it-prop-name">
        <Icon name={icon} size={16} />
        {label}
      </span>
      <span className="it-prop-value">{children}</span>
    </div>
  );
}

// Panel de un ticket, al costado: verlo, editarlo, tildar pasos y borrarlo; sin `initial`,
// crear uno. No es un modal (pedido 2026-12-24): la lista sigue usable al lado; solo en el
// celular, donde la tapa entera, retiene el foco. `ready` false = falta el SQL de fechas:
// los campos nuevos no se ofrecen porque no se podrían guardar; `attach`, lo mismo con los
// links y archivos.
export function PlanPanel({
  initial,
  members,
  today,
  ready,
  attach,
  dirtyRef,
  onClose,
  onDone,
}: {
  initial: PlanTask | null;
  members: PlanMember[];
  today: string;
  ready: boolean;
  attach: boolean;
  // Le dice a la pantalla si hay cambios sin guardar, para preguntar antes de salir.
  dirtyRef: RefObject<boolean>;
  onClose: () => void;
  onDone: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  // El ticket como estaba al abrir: contra eso se compara, aunque la lista se actualice.
  const [task] = useState(initial);
  const [form, setForm] = useState<PlanFields>(task ?? EMPTY);
  // Paso o hito recién agregado: su campo toma el foco al aparecer.
  const [added, setAdded] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [wide, setWide] = useState(false);
  // Un link escrito sin agregar y los archivos elegidos, que se suben al guardar.
  const [link, setLink] = useState("");
  const [newFiles, setNewFiles] = useState<NewFile[]>([]);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    const el = ref.current;
    const before = document.activeElement;
    if (el && !el.open) {
      if (window.matchMedia(FULL_SCREEN).matches) el.showModal();
      else el.show();
      // Uno nuevo empieza por el título. En uno que ya existe no: en el celular taparía todo
      // con el teclado.
      if (!task) el.querySelector<HTMLElement>(".it-title-field")?.focus();
    }
    return () => {
      el?.close();
      if (before instanceof HTMLElement && before.isConnected) before.focus();
    };
  }, [task]);

  // Un paso tildado también es un cambio.
  const changed = JSON.stringify(form) !== JSON.stringify(task ?? EMPTY) || !!link.trim() || newFiles.length > 0;
  useEffect(() => {
    dirtyRef.current = changed;
    return () => {
      dirtyRef.current = false;
    };
  }, [changed, dirtyRef]);

  const set = (change: Partial<PlanFields>) => setForm((f) => ({ ...f, ...change }));
  const setMilestone = (id: string, change: Partial<PlanMilestone>) =>
    set({ milestones: form.milestones.map((m) => (m.id === id ? { ...m, ...change } : m)) });

  const close = () => {
    if (!pending) onClose();
  };

  // Tocar el fondo atenuado cierra. Cuenta dónde empezó el clic: seleccionar texto y soltar
  // afuera no es querer salir.
  const closeOutside = useEffectEvent(close);
  useEffect(() => {
    let outside = false;
    const down = (e: PointerEvent) => {
      const el = e.target as Element;
      outside = !!el.closest(".main, .sidebar") && !el.closest(USABLE);
    };
    const click = () => {
      if (outside) closeOutside();
      outside = false;
    };
    document.addEventListener("pointerdown", down);
    document.addEventListener("click", click);
    return () => {
      document.removeEventListener("pointerdown", down);
      document.removeEventListener("click", click);
    };
  }, []);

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

  // Sube los archivos nuevos y guarda. Si algo falla no queda nada suelto en Storage y los
  // archivos siguen elegidos, para volver a intentar.
  async function save(fields: PlanFields): Promise<string | null> {
    const uploaded: PlanFile[] = [];
    const undo = async (message: string) => {
      if (uploaded.length) await discardPlanUploads(uploaded.map((f) => f.id)).catch(() => {});
      return message;
    };
    try {
      for (const { file } of newFiles) {
        const signed = await createPlanUpload({ name: file.name, size: file.size });
        if (!signed.ok) return undo(signed.error);
        const { error: failed } = await createClient()
          .storage.from(PLAN_BUCKET)
          .uploadToSignedUrl(signed.id, signed.token, file, { contentType: file.type || "application/octet-stream" });
        if (failed) return undo(`No se pudo subir “${file.name}”.`);
        uploaded.push({ id: signed.id, name: file.name, size: file.size });
      }
      const result = await savePlanTask(task && { id: task.id, updatedAt: task.updated_at }, { ...fields, files: [...fields.files, ...uploaded] });
      return result.ok ? null : undo(result.error);
    } catch {
      return undo("No se pudo guardar el ticket. Revisá la conexión y probá de nuevo.");
    }
  }

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      // Un hito agregado y sin nombre se descarta, igual que un paso vacío.
      const known = new Set(task?.milestones.map((m) => m.id));
      const milestones = form.milestones.filter((m) => m.name.trim() || known.has(m.id));
      const links = link.trim() ? [...form.links, { id: crypto.randomUUID(), url: link }] : form.links;
      const failed = await save({ ...form, milestones, links });
      if (failed) setError(failed);
      else onDone();
    });
  }

  const assignee = members.find((m) => m.id === form.assignee_id);
  const progress = stepsProgress(form.steps);
  const limit = deadlineOf(form, today);

  // En body: así ningún contenedor con transform lo corre de lugar.
  return createPortal(
    <>
      <dialog
        ref={ref}
        className={`it-panel${wide ? " wide" : ""}`}
        aria-labelledby="plan-panel-title"
        onCancel={(e) => {
          e.preventDefault();
          close();
        }}
        onKeyDown={(e) => {
          if (e.key !== "Escape") return;
          // Sin esto, el mismo Escape cierra también el aviso de cambios sin guardar.
          e.preventDefault();
          close();
        }}
      >
        <form onSubmit={submit} noValidate>
          <header>
            <h2 id="plan-panel-title">{task ? "Ticket" : "Nuevo ticket"}</h2>
            <button
              type="button"
              className="modal-close it-widen"
              onClick={() => setWide(!wide)}
              aria-pressed={wide}
              aria-label="Panel ancho"
              title={wide ? "Achicar" : "Agrandar"}
            >
              <Icon name="expand" size={15} />
            </button>
            <button type="button" className="modal-close" onClick={close} disabled={pending} aria-label="Cerrar">
              ×
            </button>
          </header>

          <div className="it-panel-body q-scroll">
            <textarea
              className="it-title-field"
              rows={1}
              value={form.title}
              maxLength={PLAN_MAX.title}
              onChange={(e) => set({ title: e.target.value.replace(/\n/g, " ") })}
              onKeyDown={(e) => {
                if (e.key === "Enter") e.preventDefault();
              }}
              aria-label="Título"
              placeholder="Título del ticket"
            />

            <section className="it-props" aria-label="Propiedades">
              <Prop icon="target" label="Estado">
                <StatusPill ready={ready} value={form.status} label="Estado" onChange={(status) => set({ status })} />
              </Prop>
              <Prop icon="bolt" label="Prioridad">
                <PriorityPill value={form.priority} label="Prioridad" onChange={(priority) => set({ priority })} />
              </Prop>
              <Prop icon="users" label="Responsable">
                <span className="it-who">
                  {assignee && <UserAvatar className="av" name={assignee.name} avatarUrl={assignee.avatarUrl} />}
                  <select aria-label="Responsable" value={form.assignee_id ?? ""} onChange={(e) => set({ assignee_id: e.target.value || null })}>
                    <option value="">Sin asignar</option>
                    {members
                      .filter((m) => m.active || m.id === task?.assignee_id)
                      .map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.active ? m.name : `${m.name} (inactivo)`}
                        </option>
                      ))}
                  </select>
                </span>
              </Prop>
              {DATES.filter((d) => ready || d.key === "due_date").map(({ key, label, icon }) => (
                <Prop key={key} icon={icon} label={label}>
                  <input
                    type="date"
                    className={form[key] ? undefined : "empty"}
                    aria-label={label}
                    value={form[key] ?? ""}
                    onChange={(e) => set({ [key]: e.target.value || null })}
                  />
                  {/* Cuánto falta, en la fecha contra la que se cuenta. */}
                  {key === (form.due_date ? "due_date" : "end_date") && form[key] && limit.text && (
                    <small className={limit.late ? "late" : undefined}>{limit.text}</small>
                  )}
                </Prop>
              ))}
            </section>

            <section className="it-block" aria-label="Descripción">
              <PlanEditor initial={task?.description ?? null} onChange={(description) => set({ description })} />
            </section>

            {attach && (
              <>
                <PlanLinks links={form.links} draft={link} onDraft={setLink} onChange={(links) => set({ links })} />
                <PlanFiles files={form.files} added={newFiles} disabled={pending} onChange={(files) => set({ files })} onAdded={setNewFiles} />
              </>
            )}

            <fieldset className="it-list">
              <legend>
                Pasos
                {progress.total > 0 && (
                  <small>
                    {progress.done} de {progress.total}
                    <span className="it-track" aria-hidden>
                      <i style={{ width: `${progress.percent}%` }} />
                    </span>
                  </small>
                )}
              </legend>
              {form.steps.map((s, i) => (
                <div key={s.id} className={s.done ? "done" : undefined}>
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
                    // Enter suma otro paso en lugar de guardar el ticket.
                    onKeyDown={(e) => {
                      if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
                      e.preventDefault();
                      addStep();
                    }}
                    aria-label={`Paso ${i + 1}`}
                    placeholder="Qué hay que hacer"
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
                  <div key={m.id} className={`it-milestone${m.done ? " done" : ""}`}>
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

          <footer>
            <div role="alert">{error && <p className="form-error">{error}</p>}</div>
            {task && (
              <button type="button" className="btn-secondary it-delete" onClick={() => setDeleting(true)} disabled={pending}>
                <Icon name="trash" size={15} />
                Borrar
              </button>
            )}
            <button type="button" className="btn-secondary" onClick={close} disabled={pending}>
              {changed ? "Cancelar" : "Cerrar"}
            </button>
            <button type="submit" className="btn-secondary btn-primary" disabled={pending || !changed}>
              {pending ? <Busy>Guardando</Busy> : task ? "Guardar" : "Crear ticket"}
            </button>
          </footer>
        </form>
      </dialog>

      {deleting && task && (
        <ConfirmDialog
          title="Borrar ticket"
          confirmLabel="Borrar"
          onConfirm={async () => {
            const result = await deletePlanTask(task.id);
            if (result.ok) onDone();
            return result;
          }}
          onClose={() => setDeleting(false)}
        >
          Se borra <b>{task.title}</b> con sus pasos, hitos y archivos. No se puede deshacer.
        </ConfirmDialog>
      )}
    </>,
    document.body,
  );
}
