"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ActionButton } from "@/components/actions";
import { Icon } from "@/components/icons";
import {
  type BrainStage,
  type Importance,
  KIND_LABEL,
  type MeetingDraft,
  RELEVANCE_LABEL,
  sourceKind,
} from "@/lib/brain-meetings-shared";
import { discardBrainMeeting, saveBrainMeeting } from "../actions";
import { Busy } from "@/components/loader";
import { ImportancePicker, StageSelect } from "./importance-picker";

// Revisión de los criterios y aprendizajes que Claude sacó de una reunión (o de
// un documento o una nota), antes
// de sumarlos al cerebro: se corrigen el título, la fecha y cada criterio, se
// sacan los que no van y se pueden agregar otros. Cerrar sin guardar borra el borrador.

let nextKey = 1;

export function MeetingReview({
  draft,
  areaName,
  stages = [],
  onClose,
}: {
  draft: MeetingDraft;
  areaName: string;
  stages?: BrainStage[];
  // saved: si se sumó al cerebro (si no, el borrador se descartó).
  onClose: (saved: boolean) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const kind = KIND_LABEL[sourceKind(draft.source)];
  const router = useRouter();
  const saved = useRef(false);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [title, setTitle] = useState(draft.title);
  const [metOn, setMetOn] = useState(draft.metOn ?? "");
  const [items, setItems] = useState(() =>
    draft.insights.learnings.map((text, i) => ({
      key: nextKey++,
      text,
      importance: draft.insights.importance[i] as Importance,
      stage: null as string | null,
    })),
  );
  const { relevance, relevanceNote } = draft.insights;
  const kept = items.filter((i) => i.text.trim());
  const filled = kept.map((i) => i.text.trim());
  // El criterio recién agregado toma el foco (y el navegador lo trae a la vista).
  const [added, setAdded] = useState<number | null>(null);
  const add = () => {
    const key = nextKey++;
    setItems((l) => [
      ...l,
      { key, text: "", importance: "media" as Importance, stage: null },
    ]);
    setAdded(key);
  };
  const edit = (
    key: number,
    change: Partial<{
      text: string;
      importance: Importance;
      stage: string | null;
    }>,
  ) => setItems((l) => l.map((x) => (x.key === key ? { ...x, ...change } : x)));

  useEffect(() => {
    ref.current?.showModal();
  }, []);

  const close = () => {
    if (!pending) ref.current?.close();
  };

  const save = () =>
    startTransition(async () => {
      setError(null);
      const r = await saveBrainMeeting(draft.id, {
        title,
        metOn: metOn || null,
        insights: {
          learnings: filled,
          importance: kept.map((i) => i.importance),
          stage: kept.map((i) => i.stage),
          position: kept.map(() => null),
          relevance,
          relevanceNote,
        },
      });
      if (!r.ok) return setError(r.error);
      saved.current = true;
      router.refresh();
      ref.current?.close();
    });

  return (
    <dialog
      ref={ref}
      className="modal"
      aria-labelledby="meeting-review-title"
      onClose={() => {
        if (!saved.current) discardBrainMeeting(draft.id);
        onClose(saved.current);
      }}
      onCancel={(e) => {
        if (pending) e.preventDefault();
      }}
    >
      <div className="modal-card metrics-modal brain-review">
        <h2 id="meeting-review-title">Revisá los criterios</h2>
        <p>
          Esto es lo que Claude sacó para el cerebro de {areaName} (
          {draft.words.toLocaleString("es-AR")} palabras leídas). Corregí lo que
          haga falta y sacá lo que no sirva.
        </p>

        <div className={`brain-relevance rel-${relevance}`}>
          <b>{RELEVANCE_LABEL[relevance]}</b>
          {relevanceNote && <span>{relevanceNote}</span>}
        </div>

        <div className="brain-review-head">
          <label>
            <span>{kind.one}</span>
            <input
              className="input"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={200}
            />
          </label>
          <label>
            <span>Fecha</span>
            <input
              className="input"
              type="date"
              value={metOn}
              onChange={(e) => setMetOn(e.target.value)}
            />
          </label>
        </div>
        {draft.participants.length > 0 && (
          <p className="brain-meet-people">{draft.participants.join(", ")}</p>
        )}

        <div className="brain-review-list">
          {/* Agregar va arriba (pedido 2026-12-14): abajo de una lista larga no se veía. */}
          <div className="brain-review-title">
            <h3>
              Criterios y aprendizajes <span>{filled.length}</span>
            </h3>
            <ActionButton icon="plus" onClick={add}>
              Agregar criterio
            </ActionButton>
          </div>
          {items.length ? (
            <ol>
              {items.map((item, i) => (
                <li key={item.key}>
                  <div className="brain-review-item">
                    <textarea
                      className="input"
                      rows={2}
                      value={item.text}
                      placeholder="La regla y por qué"
                      aria-label={`Criterio ${i + 1}`}
                      autoFocus={item.key === added}
                      onChange={(e) => edit(item.key, { text: e.target.value })}
                    />
                    <div className="brain-crit-meta">
                      <ImportancePicker
                        value={item.importance}
                        onChange={(importance) => edit(item.key, { importance })}
                        label={`Importancia del criterio ${i + 1}`}
                      />
                      <StageSelect
                        stages={stages}
                        value={item.stage}
                        onChange={(stage) => edit(item.key, { stage })}
                        label={`Etapa del criterio ${i + 1}`}
                      />
                    </div>
                  </div>
                  <button
                    type="button"
                    className="brain-pending-x"
                    aria-label={`Sacar el criterio ${i + 1}`}
                    onClick={() =>
                      setItems((l) => l.filter((x) => x.key !== item.key))
                    }
                  >
                    <Icon name="close" size={13} />
                  </button>
                </li>
              ))}
            </ol>
          ) : (
            <p className="brain-meet-empty">
              {kind.the.replace(/^l/, "L").replace(/^e/, "E")} no dejó criterios
              de {areaName}. Podés agregar uno a mano o descartar
              {kind.the.startsWith("la") ? "la" : "lo"}.
            </p>
          )}
        </div>

        {error && <p className="form-error">{error}</p>}
        <div className="modal-actions">
          <button
            type="button"
            className="btn-secondary"
            onClick={close}
            disabled={pending}
          >
            Descartar
          </button>
          <button
            type="button"
            className="btn-secondary btn-primary"
            onClick={save}
            disabled={pending || !title.trim() || !filled.length}
          >
            {pending ? <Busy>Guardando</Busy> : "Sumar al cerebro"}
          </button>
        </div>
      </div>
    </dialog>
  );
}
