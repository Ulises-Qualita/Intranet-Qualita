"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { ListeningEvent } from "@/app/api/listening/route";
import { Icon } from "@/components/icons";
import { Busy } from "@/components/loader";
import type { ConversationCriterion } from "@/lib/service-confusion";
import { readEvents } from "@/lib/sse";
import { CriterionDialog } from "../conversaciones/conversation-dialogs";

const STEP_LABEL = {
  kommo: "Trayendo de Kommo los mensajes que faltan",
  analisis: "Leyendo las consultas",
} as const;

// Analizar las consultas del período que falten y editar los servicios del cliente.
export function ListeningBar({
  slug,
  criterion,
  periodQuery,
  pending,
  hasLeads,
}: {
  slug: string;
  criterion: ConversationCriterion;
  // mes=… / desde=…&hasta=…: el período de la solapa.
  periodQuery: string;
  pending: number;
  hasLeads: boolean;
}) {
  const router = useRouter();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const running = useRef<AbortController | null>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const hasServices = !!criterion.services.trim();

  // Al salir de la solapa o cambiar el período se deja de escuchar; lo ya
  // analizado queda guardado.
  useEffect(() => () => running.current?.abort(), []);

  async function analyze() {
    const controller = new AbortController();
    running.current = controller;
    setError(null);
    setNote(null);
    setProgress("Empezando");
    try {
      const res = await fetch("/api/listening", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ client: slug, ...Object.fromEntries(new URLSearchParams(periodQuery)) }),
        signal: controller.signal,
      });
      const closed = await readEvents<ListeningEvent>(
        res,
        (e) => {
          if (e.type === "step") setProgress(e.detail ? `${STEP_LABEL[e.step]}: ${e.detail}` : STEP_LABEL[e.step]);
          else if (e.type === "error") setError(e.message);
          else if (e.pending) setNote("Volvé a tocar el botón para seguir con las que quedaron.");
          else setNote(e.analyzed ? "Análisis al día." : "No había consultas nuevas para analizar.");
        },
        ["done", "error"],
      );
      if (!closed) setError("Se cortó la conexión. Volvé a tocar el botón para seguir: lo ya analizado quedó guardado.");
    } catch (e) {
      if (controller.signal.aborted) return;
      setError((e as Error).message || "No se pudieron analizar las consultas.");
    }
    setProgress(null);
    router.refresh();
  }

  return (
    <>
      <div className="conv-bar">
        {hasServices && hasLeads && (
          <button type="button" className="connect-btn analyze-btn" onClick={analyze} disabled={!!progress}>
            {progress ? (
              <Busy>{progress}</Busy>
            ) : (
              <>
                <Icon name="sparkles" size={16} />
                {pending ? "Analizar consultas" : "Buscar consultas nuevas"}
              </>
            )}
          </button>
        )}
        <button type="button" className="act-btn" onClick={() => dialogRef.current?.showModal()} disabled={!!progress}>
          <Icon name={hasServices ? "pencil" : "plus"} size={14} />
          {hasServices ? "Servicios del cliente" : "Cargar servicios"}
        </button>
        {!progress && hasServices && pending > 0 && (
          <span className="hint-text">
            {pending === 1 ? "Falta analizar 1 consulta" : `Faltan analizar ${pending} consultas`} del período.
          </span>
        )}
        {note && !progress && <span className="hint-text">{note}</span>}
      </div>
      {error && <p className="form-error">{error}</p>}
      <CriterionDialog key={JSON.stringify(criterion)} slug={slug} initial={criterion} dialogRef={dialogRef} />
    </>
  );
}
