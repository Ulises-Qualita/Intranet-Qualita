"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ActionButton, ConfirmDialog } from "@/components/actions";
import { Icon } from "@/components/icons";
import { EmptyState } from "@/components/ui";
import {
  type BrainMeeting,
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
  updateBrainCriterion,
} from "../actions";

// "Criterios y aprendizajes" de un cerebro de área: lo que junta de todas sus
// reuniones, en bullets de un solo texto (sin título; en un renglón con "…", y al
// tocarlo se ve entero con la reunión de origen). La lista tiene alto fijo y scroll propio
// para que la tarjeta no se estire. "Fuentes" lista de dónde salió cada uno
// (reuniones, documentos y notas).
// Cada criterio abierto se puede editar o borrar a mano (pedido 2026-12-10), y
// "Agregar criterio" suma uno escrito a mano (pedido 2026-12-14; se guarda como
// una nota "Cargado a mano", sin pasar por Claude).

type View = "criterios" | "fuentes";

const KIND_ICON = { reunion: "play", documento: "file", nota: "pen" } as const;

const day = (iso: string) =>
  new Date(`${iso}T12:00:00-03:00`).toLocaleDateString("es-AR", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });

export function BrainKnowledge({
  meetings,
  area,
  areaName,
  missing,
}: {
  meetings: BrainMeeting[];
  area: string;
  areaName: string;
  missing: boolean;
}) {
  const [view, setView] = useState<View>("criterios");
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<BrainMeeting | null>(null);
  const [dropping, setDropping] = useState<{
    meeting: BrainMeeting;
    index: number;
    l: Learning;
  } | null>(null);
  const router = useRouter();
  const criteria = meetings.flatMap((m) =>
    m.insights.learnings.map((l, i) => ({
      key: `${m.id}-${i}-${l}`,
      l,
      index: i,
      from: m,
    })),
  );

  return (
    <div className="card brain-knowledge">
      <div className="brain-upload-head">
        <h3>Criterios y aprendizajes</h3>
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
          onCancel={() => setAdding(false)}
          onSave={async (text) => {
            const res = await addBrainCriterion(area, text);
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
        <ul className="brain-bullets q-scroll">
          {criteria.map(({ key, l, index, from }) => (
            <CriterionItem
              key={key}
              l={l}
              meta={[from.title, from.metOn && day(from.metOn)]
                .filter(Boolean)
                .join(" · ")}
              onSave={async (next) => {
                const res = await updateBrainCriterion(from.id, index, l, next);
                if (res.ok) router.refresh();
                return res;
              }}
              onDelete={() => setDropping({ meeting: from, index, l })}
            />
          ))}
        </ul>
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
  l,
  meta,
  onSave,
  onDelete,
}: {
  l: Learning;
  meta: string;
  onSave: (next: Learning) => Promise<{ ok: boolean; error: string | null }>;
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
          onCancel={() => setDraft(null)}
          onSave={async (next) => {
            const res = await onSave(next);
            if (res.ok) setDraft(null);
            return res;
          }}
        />
      </li>
    );
  }

  return (
    <li className={`brain-bullet${open ? " open" : ""}`}>
      <span className="brain-bullet-dot" aria-hidden />
      <div className="brain-bullet-body">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
        >
          <span className="brain-bullet-text">{l}</span>
          <em>{meta}</em>
        </button>
        {open && (
          <div className="brain-bullet-actions">
            <ActionButton icon="pencil" onClick={() => setDraft(l)}>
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
  onSave,
  onCancel,
}: {
  initial?: string;
  onSave: (text: Learning) => Promise<{ ok: boolean; error: string | null }>;
  onCancel: () => void;
}) {
  const [draft, setDraft] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    setSaving(true);
    setError(null);
    const res = await onSave(draft);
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
