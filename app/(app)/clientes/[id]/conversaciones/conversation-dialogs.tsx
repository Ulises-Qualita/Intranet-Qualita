"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Busy } from "@/components/loader";
import { saveConversationCriterion } from "./actions";

// Criterio del cliente para el chat con Claude: cómo trabaja la empresa y qué mirar.
export function CriterionDialog({
  slug,
  initial,
  dialogRef,
}: {
  slug: string;
  initial: string;
  dialogRef: React.RefObject<HTMLDialogElement | null>;
}) {
  const router = useRouter();
  const [text, setText] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const close = () => dialogRef.current?.close();

  return (
    <dialog
      ref={dialogRef}
      className="modal"
      aria-labelledby="conv-crit-title"
      onCancel={(e) => {
        if (pending) e.preventDefault();
      }}
      onClose={() => {
        setText(initial);
        setError(null);
      }}
    >
      <div className="modal-card modal-form crit-dialog">
        <div className="modal-head">
          <h2 id="conv-crit-title">
            Criterio para analizar las conversaciones
          </h2>
          <button
            type="button"
            className="modal-close"
            onClick={close}
            aria-label="Cerrar"
            disabled={pending}
          >
            ×
          </button>
        </div>
        <form
          className="stack-form"
          onSubmit={(e) => {
            e.preventDefault();
            setError(null);
            start(async () => {
              const res = await saveConversationCriterion(slug, text);
              if (!res.ok)
                setError(res.error ?? "No se pudo guardar el criterio.");
              else {
                close();
                router.refresh();
              }
            });
          }}
        >
          <p className="modal-lead">
            Es de este cliente y Claude lo tiene en cuenta en cada respuesta del chat. Contale cómo
            trabaja la empresa y qué te importa encontrar: qué vende, cómo es el
            proceso de venta, qué etapas atiende un bot, qué cuenta como una
            buena atención.
          </p>
          <label>
            Criterio
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={12}
              maxLength={8000}
              disabled={pending}
              placeholder="Ej.: Muebles de cocina a medida. Las primeras etapas las atiende un bot; no evalúes esas respuestas. La venta se cierra en una visita al showroom, así que lo importante es si se consigue agendarla. Fijate en objeciones de precio y de plazos de entrega."
            />
          </label>
          {error && <p className="form-error modal-error">{error}</p>}
          <div className="modal-actions">
            <button
              type="button"
              className="btn-secondary"
              onClick={close}
              disabled={pending}
            >
              Cancelar
            </button>
            <button type="submit" className="connect-btn" disabled={pending}>
              {pending ? <Busy>Guardando</Busy> : "Guardar"}
            </button>
          </div>
        </form>
      </div>
    </dialog>
  );
}
