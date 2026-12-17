"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Busy } from "@/components/loader";
import type { ConversationCriterion } from "@/lib/service-confusion";
import { saveConversationCriterion } from "./actions";

// Criterio del cliente para leer sus conversaciones: cómo trabaja la empresa y qué
// mirar (chat con Claude), y qué servicios ofrece y cuáles no (chat y tasa de
// confusión de Social Listening, que abre este mismo modal).
export function CriterionDialog({
  slug,
  initial,
  dialogRef,
}: {
  slug: string;
  initial: ConversationCriterion;
  dialogRef: React.RefObject<HTMLDialogElement | null>;
}) {
  const router = useRouter();
  const [value, setValue] = useState(initial);
  const set =
    (key: keyof ConversationCriterion) =>
    (e: React.ChangeEvent<HTMLTextAreaElement>) =>
      setValue((v) => ({ ...v, [key]: e.target.value }));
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
        setValue(initial);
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
              const res = await saveConversationCriterion(slug, value);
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
              value={value.text}
              onChange={set("text")}
              rows={8}
              maxLength={8000}
              disabled={pending}
              placeholder="Ej.: Muebles de cocina a medida. Las primeras etapas las atiende un bot; no evalúes esas respuestas. La venta se cierra en una visita al showroom, así que lo importante es si se consigue agendarla. Fijate en objeciones de precio y de plazos de entrega."
            />
          </label>
          <label>
            Servicios que ofrece
            <textarea
              value={value.services}
              onChange={set("services")}
              rows={4}
              maxLength={4000}
              disabled={pending}
              placeholder="Ej.: Muebles a medida: cocinas, placares, vestidores y baños, con diseño, fabricación e instalación."
            />
          </label>
          <label>
            Servicios que no ofrece
            <textarea
              value={value.notOffered}
              onChange={set("notOffered")}
              rows={4}
              maxLength={4000}
              disabled={pending}
              placeholder="Ej.: Albañilería, plomería, electricidad, muebles usados, reparación de muebles."
            />
          </label>
          <p className="hint-text">
            Con los servicios se calcula la tasa de confusión de Social Listening.
            Si los cambiás, las consultas se tienen que volver a analizar.
          </p>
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
