"use client";

import { useOptimistic, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ActionButton, ConfirmDialog } from "@/components/actions";
import { Icon } from "@/components/icons";
import { EmptyState } from "@/components/ui";
import {
  type BrainMeeting,
  type BrainStage,
  type Importance,
  IMPORTANCE,
  IMPORTANCE_LABEL,
  KIND_LABEL,
  type Learning,
  SOURCE_LABEL,
  sourceKind,
} from "@/lib/brain-meetings-shared";
import { Busy } from "@/components/loader";
import {
  addBrainCriterion,
  deleteBrainCriterion,
  deleteBrainMeeting,
  reorderBrainCriteria,
  setBrainCriterionImportance,
  setBrainCriterionStage,
  updateBrainCriterion,
} from "../actions";
import {
  ImportancePicker,
  ImportanceTag,
  StageSelect,
} from "./importance-picker";
import { StagesDialog } from "./stages-dialog";

// "Criterios y aprendizajes" de un cerebro de área: lo que junta de todas sus
// reuniones, en bullets de un solo texto (sin título; en un renglón con "…", y al
// tocarlo se ve entero con la reunión de origen). La lista tiene alto fijo y scroll propio
// para que la tarjeta no se estire. "Fuentes" lista de dónde salió cada uno
// (reuniones, documentos y notas).
// Cada criterio abierto se puede editar o borrar a mano (pedido 2026-12-10), y
// "Agregar criterio" suma uno escrito a mano (pedido 2026-12-14; se guarda como
// una nota "Cargado a mano", sin pasar por Claude).
//
// Orden (pedido 2026-12-14, y "que sea más fácil ordenar"): la lista va en
// secciones y los criterios se ARRASTRAN de la manija. "Por etapa" (áreas con
// etapas, por ahora Branding): una sección por etapa del proceso; soltar ordena
// dentro de la etapa o pasa el criterio a otra, en el lugar exacto. "Por
// importancia": secciones Alta / Media / Baja; soltar en otra cambia la
// importancia. Lo arrastrado se ve en su lugar nuevo al toque (useOptimistic)
// mientras se guarda. En el celular (sin arrastre) quedan los controles del
// criterio abierto: importancia, etapa y Subir / Bajar.

type View = "criterios" | "fuentes";
type Sort = "etapas" | "importancia";

const KIND_ICON = { reunion: "play", documento: "file", nota: "pen" } as const;

const day = (iso: string) =>
  new Date(`${iso}T12:00:00-03:00`).toLocaleDateString("es-AR", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });

type Criterion = {
  key: string;
  l: Learning;
  index: number;
  importance: Importance;
  stage: string | null;
  position: number | null;
  from: BrainMeeting;
};
type Patch = Partial<Pick<Criterion, "importance" | "stage" | "position">>;
type Result = { ok: boolean; error: string | null };
type Group = {
  id: string;
  title: string;
  tone?: Importance;
  deliverable?: boolean;
  items: Criterion[];
};

const when = (m: BrainMeeting) => m.metOn ?? m.createdAt.slice(0, 10);
const rank = (c: Criterion) => IMPORTANCE.indexOf(c.importance);
// Desempate: el más nuevo primero; en la misma fecha, el cargado después; dentro
// de una misma fuente, en el orden en que salieron.
const newest = (a: Criterion, b: Criterion) =>
  when(b.from).localeCompare(when(a.from)) ||
  b.from.createdAt.localeCompare(a.from.createdAt) ||
  a.index - b.index;
const byImportance = (a: Criterion, b: Criterion) =>
  rank(a) - rank(b) || newest(a, b);
// Dentro de una etapa: primero los que tienen lugar a mano; los demás, al final
// por importancia.
const byPosition = (a: Criterion, b: Criterion) =>
  (a.position ?? Infinity) - (b.position ?? Infinity) || byImportance(a, b);
const ref = (c: Criterion) => ({ id: c.from.id, index: c.index, seen: c.l });

export function BrainKnowledge({
  meetings,
  area,
  areaName,
  stages,
  missing,
}: {
  meetings: BrainMeeting[];
  area: string;
  areaName: string;
  // null: el área no usa etapas.
  stages: BrainStage[] | null;
  missing: boolean;
}) {
  const [view, setView] = useState<View>("criterios");
  const [adding, setAdding] = useState(false);
  const [editingStages, setEditingStages] = useState(false);
  const [sort, setSort] = useState<Sort>(stages ? "etapas" : "importancia");
  const [error, setError] = useState<string | null>(null);
  const [drag, setDrag] = useState<string | null>(null);
  const [over, setOver] = useState<{ group: string; index: number } | null>(
    null,
  );
  const [removing, setRemoving] = useState<BrainMeeting | null>(null);
  const [dropping, setDropping] = useState<{
    meeting: BrainMeeting;
    index: number;
    l: Learning;
  } | null>(null);
  const router = useRouter();
  const [saving, startTransition] = useTransition();
  const [overrides, addOverrides] = useOptimistic(
    {} as Record<string, Patch>,
    (cur, patch: Record<string, Patch>) => {
      const next = { ...cur };
      for (const [k, v] of Object.entries(patch))
        next[k] = { ...next[k], ...v };
      return next;
    },
  );
  const stageList = stages ?? [];

  // Lo que cambia (arrastre, importancia, etapa) se ve al toque y se guarda
  // atrás; si falla, vuelve como estaba y se avisa.
  const apply = (patch: Record<string, Patch>, save: () => Promise<Result>) =>
    new Promise<Result>((resolve) =>
      startTransition(async () => {
        addOverrides(patch);
        setError(null);
        const res = await save();
        if (res.ok) router.refresh();
        else setError(res.error);
        resolve(res);
      }),
    );

  const criteria: Criterion[] = meetings.flatMap((m) =>
    m.insights.learnings.map((l, i) => {
      const key = `${m.id}-${i}-${l}`;
      return {
        key,
        l,
        index: i,
        importance: m.insights.importance[i] ?? m.insights.relevance,
        stage: m.insights.stage[i] ?? null,
        position: m.insights.position[i] ?? null,
        from: m,
        ...overrides[key],
      };
    }),
  );

  // Todas las secciones se ven aunque estén vacías: son lugares donde soltar.
  // "Sin etapa" junta también los de una etapa que se borró.
  const known = new Set(stageList.map((s) => s.id));
  const groups: Group[] =
    sort === "etapas"
      ? [
          ...stageList.map((s, i) => ({
            id: s.id,
            title: `${i + 1}. ${s.name}`,
            deliverable: s.deliverable,
            items: criteria.filter((c) => c.stage === s.id).sort(byPosition),
          })),
          {
            id: "",
            title: "Sin etapa",
            items: criteria
              .filter((c) => !c.stage || !known.has(c.stage))
              .sort(byPosition),
          },
        ]
      : IMPORTANCE.map((imp) => ({
          id: imp,
          title: IMPORTANCE_LABEL[imp],
          tone: imp,
          items: criteria.filter((c) => c.importance === imp).sort(newest),
        }));

  // Poner `moved` en el lugar `at` de una etapa (y pasarlo a esa etapa si venía
  // de otra): toda la etapa queda con su lugar a mano.
  function placeInStage(group: Group, moved: Criterion, at: number) {
    const rest = group.items.filter((c) => c.key !== moved.key);
    const list = [...rest.slice(0, at), moved, ...rest.slice(at)];
    const stage = group.id || null;
    const patch = Object.fromEntries(
      list.map((c, i) => [c.key, { stage, position: i }]),
    );
    return apply(patch, () => reorderBrainCriteria(list.map(ref), stage));
  }

  function setImportance(c: Criterion, importance: Importance) {
    return apply({ [c.key]: { importance } }, () =>
      setBrainCriterionImportance(c.from.id, c.index, c.l, importance),
    );
  }

  function setStage(c: Criterion, stage: string | null) {
    return apply({ [c.key]: { stage, position: null } }, () =>
      setBrainCriterionStage(c.from.id, c.index, c.l, stage),
    );
  }

  function drop(group: Group) {
    const moved = criteria.find((c) => c.key === drag);
    const target = over;
    setDrag(null);
    setOver(null);
    if (!moved || !target) return;
    if (sort === "importancia") {
      if (moved.importance !== group.id)
        void setImportance(moved, group.id as Importance);
      return;
    }
    // El índice se midió con el arrastrado todavía en la lista: si estaba antes
    // en la misma etapa, corre uno.
    const from = group.items.findIndex((c) => c.key === moved.key);
    const at =
      from >= 0 && from < target.index ? target.index - 1 : target.index;
    if (from === at) return;
    void placeInStage(group, moved, at);
  }

  const dragging = drag !== null;

  return (
    <div className="card brain-knowledge">
      <div className="brain-upload-head">
        <h3>Criterios y aprendizajes</h3>
        {!missing && stages && (
          <ActionButton icon="list" onClick={() => setEditingStages(true)}>
            Etapas
          </ActionButton>
        )}
        {!missing && !adding && (
          <ActionButton
            icon="plus"
            onClick={() => {
              setView("criterios");
              setAdding(true);
            }}
          >
            Agregar criterio
          </ActionButton>
        )}
        {meetings.length > 0 && (
          <div className="brain-seg" role="tablist" aria-label="Ver">
            <button
              type="button"
              role="tab"
              aria-selected={view === "criterios"}
              className={view === "criterios" ? "on" : ""}
              onClick={() => setView("criterios")}
            >
              Criterios <span className="brain-seg-n">{criteria.length}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={view === "fuentes"}
              className={view === "fuentes" ? "on" : ""}
              onClick={() => setView("fuentes")}
            >
              Fuentes <span className="brain-seg-n">{meetings.length}</span>
            </button>
          </div>
        )}
      </div>

      {adding && !missing && (
        <CriterionForm
          stages={stageList}
          onCancel={() => setAdding(false)}
          onSave={async (text, importance, stage) => {
            const res = await addBrainCriterion(area, text, importance, stage);
            if (res.ok) {
              setAdding(false);
              router.refresh();
            }
            return res;
          }}
        />
      )}

      {missing ? (
        <EmptyState label="Pendiente">
          Falta correr docs/sql/2026-11-26-cerebros-reuniones.sql en Supabase
          para guardar reuniones.
        </EmptyState>
      ) : !meetings.length ? (
        adding ? null : (
          <EmptyState label="Vacío">
            Todavía no tiene criterios. Cargá una reunión, un archivo o una nota
            y Claude saca los criterios y aprendizajes de {areaName}, o agregá
            uno a mano.
          </EmptyState>
        )
      ) : view === "criterios" ? (
        <>
          <div className="brain-sort-bar">
            <div
              className="brain-sort"
              role="radiogroup"
              aria-label="Ordenar criterios"
            >
              {(stages
                ? ([
                    ["etapas", "Por etapa"],
                    ["importancia", "Por importancia"],
                  ] as const)
                : ([["importancia", "Por importancia"]] as const)
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  role="radio"
                  aria-checked={sort === key}
                  className={sort === key ? "on" : ""}
                  onClick={() => setSort(key)}
                >
                  {label}
                </button>
              ))}
            </div>
            <span className="brain-sort-hint">
              {saving ? (
                <Busy>Guardando</Busy>
              ) : (
                <>
                  <Icon name="grip" size={13} strokeWidth={2.4} />
                  {sort === "etapas"
                    ? "Arrastrá para ordenar o pasar a otra etapa"
                    : "Arrastrá a Alta, Media o Baja"}
                </>
              )}
            </span>
          </div>
          {sort === "etapas" && !stageList.length && (
            <p className="brain-stages-hint">
              Todavía no hay etapas. Cargalas con <b>Etapas</b> para ordenar los
              criterios según el proceso.
            </p>
          )}
          {error && <p className="form-error">{error}</p>}
          <div
            className={`brain-bullets q-scroll${dragging ? " is-dragging" : ""}`}
          >
            {groups.map((g) => {
              const isOver = dragging && over?.group === g.id;
              const lineAt = isOver && sort === "etapas" ? over!.index : null;
              return (
                <section
                  key={g.id || "sin"}
                  className={`brain-stage-group${isOver ? " drop-over" : ""}`}
                  onDragOver={(e) => {
                    if (!dragging) return;
                    e.preventDefault();
                    e.dataTransfer.dropEffect = "move";
                    // Fuera de una fila (abajo, o una sección vacía): al final.
                    if (over?.group !== g.id || over.index !== g.items.length)
                      setOver({ group: g.id, index: g.items.length });
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    drop(g);
                  }}
                >
                  <h4
                    className={`brain-stage-title${g.tone ? ` tone-${g.tone}` : ""}`}
                    onDragOver={(e) => {
                      if (!dragging) return;
                      e.preventDefault();
                      e.stopPropagation();
                      if (over?.group !== g.id || over.index !== 0)
                        setOver({ group: g.id, index: 0 });
                    }}
                  >
                    {g.tone && (
                      <span
                        className={`brain-tone-dot ${g.tone}`}
                        aria-hidden
                      />
                    )}
                    <span>{g.title}</span>
                    {g.deliverable && (
                      <span className="brain-stage-deliv">Entregable</span>
                    )}
                    <span className="brain-seg-n">{g.items.length}</span>
                  </h4>
                  {g.items.length ? (
                    <ul>
                      {g.items.map((c, i) => (
                        <CriterionItem
                          key={c.key}
                          c={c}
                          stages={stageList}
                          showStage={sort === "importancia"}
                          stageName={
                            stageList.find((s) => s.id === c.stage)?.name ??
                            null
                          }
                          meta={[
                            c.from.title,
                            c.from.metOn && day(c.from.metOn),
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                          line={
                            lineAt === i
                              ? "before"
                              : lineAt === g.items.length &&
                                  i === g.items.length - 1
                                ? "after"
                                : null
                          }
                          dragged={drag === c.key}
                          onDragStart={(e) => {
                            e.dataTransfer.effectAllowed = "move";
                            e.dataTransfer.setData("text/plain", c.l);
                            setDrag(c.key);
                          }}
                          onDragEnd={() => {
                            setDrag(null);
                            setOver(null);
                          }}
                          onDragOver={(e) => {
                            if (!dragging) return;
                            e.preventDefault();
                            e.stopPropagation();
                            e.dataTransfer.dropEffect = "move";
                            const box = e.currentTarget.getBoundingClientRect();
                            const index =
                              e.clientY < box.top + box.height / 2 ? i : i + 1;
                            if (over?.group !== g.id || over.index !== index)
                              setOver({ group: g.id, index });
                          }}
                          move={
                            sort === "etapas" && g.items.length > 1
                              ? {
                                  up:
                                    i > 0
                                      ? () => placeInStage(g, c, i - 1)
                                      : null,
                                  down:
                                    i < g.items.length - 1
                                      ? () => placeInStage(g, c, i + 1)
                                      : null,
                                }
                              : null
                          }
                          onImportance={(next) => setImportance(c, next)}
                          onStage={(next) => setStage(c, next)}
                          onSave={async (next, importance, stage) => {
                            const res = await updateBrainCriterion(
                              c.from.id,
                              c.index,
                              c.l,
                              next,
                              importance,
                              stage,
                            );
                            if (res.ok) router.refresh();
                            return res;
                          }}
                          onDelete={() =>
                            setDropping({
                              meeting: c.from,
                              index: c.index,
                              l: c.l,
                            })
                          }
                        />
                      ))}
                    </ul>
                  ) : (
                    <p className="brain-stage-empty">
                      {dragging ? "Soltalo acá" : "Sin criterios"}
                    </p>
                  )}
                </section>
              );
            })}
          </div>
        </>
      ) : (
        <ul className="brain-items q-scroll">
          {meetings.map((m) => (
            <li key={m.id} className="brain-item">
              <span className="brain-item-ico">
                <Icon name={KIND_ICON[sourceKind(m.source)]} size={15} />
              </span>
              <div className="brain-item-title">
                <b>{m.title}</b>
                <span>
                  {[
                    m.metOn && day(m.metOn),
                    SOURCE_LABEL[m.source],
                    `${m.insights.learnings.length} ${m.insights.learnings.length === 1 ? "criterio" : "criterios"}`,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </div>
              <ActionButton icon="trash" danger onClick={() => setRemoving(m)}>
                Borrar
              </ActionButton>
            </li>
          ))}
        </ul>
      )}

      {editingStages && stages && (
        <StagesDialog
          area={area}
          areaName={areaName}
          stages={stages}
          onClose={() => setEditingStages(false)}
        />
      )}

      {dropping && (
        <ConfirmDialog
          title="Borrar criterio"
          confirmLabel="Borrar"
          onConfirm={async () => {
            const r = await deleteBrainCriterion(
              dropping.meeting.id,
              dropping.index,
              dropping.l,
            );
            if (r.ok) router.refresh();
            return r;
          }}
          onClose={() => setDropping(null)}
        >
          «{dropping.l}» deja de ser parte del cerebro de {areaName}.{" "}
          {KIND_LABEL[sourceKind(dropping.meeting.source)].the
            .replace(/^l/, "L")
            .replace(/^e/, "E")}{" "}
          de donde salió ({dropping.meeting.title}) queda cargad
          {sourceKind(dropping.meeting.source) === "documento" ? "o" : "a"}.
        </ConfirmDialog>
      )}

      {removing && (
        <ConfirmDialog
          title={`Borrar ${KIND_LABEL[sourceKind(removing.source)].one.toLowerCase()}`}
          confirmLabel="Borrar"
          onConfirm={async () => {
            const r = await deleteBrainMeeting(removing.id);
            if (r.ok) router.refresh();
            return r;
          }}
          onClose={() => setRemoving(null)}
        >
          <b>{removing.title}</b> y sus {removing.insights.learnings.length}{" "}
          criterios dejan de ser parte del cerebro de {areaName}.
        </ConfirmDialog>
      )}
    </div>
  );
}

function CriterionItem({
  c,
  stages,
  showStage,
  stageName,
  meta,
  line,
  dragged,
  onDragStart,
  onDragEnd,
  onDragOver,
  move,
  onImportance,
  onStage,
  onSave,
  onDelete,
}: {
  c: Criterion;
  stages: BrainStage[];
  // En la vista por importancia la sección ya dice la importancia: al lado del
  // texto va la etapa (si el área tiene) en lugar de la marca de importancia.
  showStage: boolean;
  stageName: string | null;
  meta: string;
  // Dónde va la línea que marca el lugar donde caería lo arrastrado.
  line: "before" | "after" | null;
  dragged: boolean;
  onDragStart: (e: React.DragEvent<HTMLLIElement>) => void;
  onDragEnd: () => void;
  onDragOver: (e: React.DragEvent<HTMLLIElement>) => void;
  // Subir / Bajar dentro de su etapa (sin arrastre: teclado, celular).
  move: { up: (() => void) | null; down: (() => void) | null } | null;
  onImportance: (next: Importance) => Promise<Result>;
  onStage: (next: string | null) => Promise<Result>;
  onSave: (
    next: Learning,
    importance: Importance,
    stage: string | null,
  ) => Promise<Result>;
  onDelete: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<Learning | null>(null);

  if (draft !== null) {
    return (
      <li className="brain-bullet editing">
        <span className="brain-bullet-dot" aria-hidden />
        <CriterionForm
          initial={draft}
          initialImportance={c.importance}
          initialStage={c.stage}
          stages={stages}
          onCancel={() => setDraft(null)}
          onSave={async (next, importance, stage) => {
            const res = await onSave(next, importance, stage);
            if (res.ok) setDraft(null);
            return res;
          }}
        />
      </li>
    );
  }

  return (
    <li
      className={`brain-bullet draggable${open ? " open" : ""}${dragged ? " dragged" : ""}${line ? ` line-${line}` : ""}`}
      draggable
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onDragOver={onDragOver}
    >
      <span className="brain-grip" aria-hidden title="Arrastrar">
        <Icon name="grip" size={14} strokeWidth={2.4} />
      </span>
      <div className="brain-bullet-body">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
        >
          <span className="brain-bullet-line">
            <span className="brain-bullet-text">{c.l}</span>
            {showStage && stageName && (
              <span className="brain-stage-tag">{stageName}</span>
            )}
            {!showStage && <ImportanceTag value={c.importance} />}
          </span>
          <em>{meta}</em>
        </button>
        {open && (
          <div className="brain-bullet-actions">
            <div className="brain-crit-meta">
              <ImportancePicker
                value={c.importance}
                onChange={(next) => void onImportance(next)}
              />
              <StageSelect
                stages={stages}
                value={c.stage}
                onChange={(next) => void onStage(next)}
              />
            </div>
            {move && (
              <span className="brain-stages-move">
                <button
                  type="button"
                  aria-label="Subir"
                  title="Subir"
                  disabled={!move.up}
                  onClick={() => move.up?.()}
                >
                  <Icon name="chevron" size={14} strokeWidth={2.2} />
                </button>
                <button
                  type="button"
                  className="down"
                  aria-label="Bajar"
                  title="Bajar"
                  disabled={!move.down}
                  onClick={() => move.down?.()}
                >
                  <Icon name="chevron" size={14} strokeWidth={2.2} />
                </button>
              </span>
            )}
            <ActionButton icon="pencil" onClick={() => setDraft(c.l)}>
              Editar
            </ActionButton>
            <ActionButton icon="trash" danger onClick={onDelete}>
              Borrar
            </ActionButton>
          </div>
        )}
      </div>
    </li>
  );
}

// Texto de un criterio con Guardar / Cancelar (Escape cancela): para editar uno
// y para agregar uno nuevo.
function CriterionForm({
  initial = "",
  initialImportance = "media",
  initialStage = null,
  stages,
  onSave,
  onCancel,
}: {
  initial?: string;
  initialImportance?: Importance;
  initialStage?: string | null;
  stages: BrainStage[];
  onSave: (
    text: Learning,
    importance: Importance,
    stage: string | null,
  ) => Promise<Result>;
  onCancel: () => void;
}) {
  const [draft, setDraft] = useState(initial);
  const [importance, setImportance] = useState(initialImportance);
  const [stage, setStage] = useState(initialStage);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    setSaving(true);
    setError(null);
    const res = await onSave(draft, importance, stage);
    setSaving(false);
    if (!res.ok) setError(res.error);
  };
  return (
    <form
      className="brain-bullet-form"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <div className="brain-review-item">
        <textarea
          className="input"
          rows={3}
          value={draft}
          placeholder="La regla y por qué"
          maxLength={1000}
          aria-label="Criterio"
          autoFocus
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") onCancel();
          }}
        />
      </div>
      <div className="brain-crit-meta">
        <ImportancePicker
          value={importance}
          onChange={setImportance}
          disabled={saving}
        />
        <StageSelect
          stages={stages}
          value={stage}
          onChange={setStage}
          disabled={saving}
        />
      </div>
      {error && <p className="form-error">{error}</p>}
      <div className="brain-bullet-actions">
        <button
          type="button"
          className="btn-secondary"
          onClick={() => onCancel()}
          disabled={saving}
        >
          Cancelar
        </button>
        <button
          type="submit"
          className="btn-secondary btn-primary"
          disabled={saving || !draft.trim()}
        >
          {saving ? <Busy>Guardando</Busy> : "Guardar"}
        </button>
      </div>
    </form>
  );
}
