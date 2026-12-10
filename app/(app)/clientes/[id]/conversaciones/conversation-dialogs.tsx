"use client";

import { useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ConversationAnalysisEvent } from "@/app/api/conversaciones/analisis/route";
import { ConfirmDialog } from "@/components/actions";
import { Icon } from "@/components/icons";
import { Busy, Spinner } from "@/components/loader";
import type { ConversationStep } from "@/lib/conversation-analysis";
import {
  type ConversationFilters,
  filtersLabel,
  hasFilters,
} from "@/lib/conversation-filters";
import type { ConversationAnalysisSummary } from "@/lib/conversation-report";
import {
  deleteConversationAnalysis,
  saveConversationCriterion,
} from "./actions";

const STEPS: { step: ConversationStep; label: string }[] = [
  { step: "lista", label: "Armando la lista de conversaciones" },
  { step: "kommo", label: "Trayendo de Kommo los mensajes que faltan" },
  { step: "lectura", label: "Claude lee las conversaciones" },
  { step: "sintesis", label: "Claude busca los patrones y arma el informe" },
  { step: "guardar", label: "Guardando el análisis" },
];

// Foco con que arranca cada análisis (pedido del usuario, 2026-12-10). Se puede
// cambiar en el modal para esa corrida; al volver a abrirlo, vuelve a este.
export const DEFAULT_FOCUS =
  "Compará los cuatro canales (formulario web, perfil de Instagram, perfil de Facebook y WhatsApp directo): qué tipo de proyecto pide cada uno, qué tan calificados llegan, hasta dónde avanzan y dónde se caen. Quiero saber si el orgánico (Instagram, Facebook y WhatsApp directo) trae leads tan buenos como el formulario web, que es el que más se alimenta con pauta.";

type Run =
  | { state: "form" }
  | { state: "running"; step: ConversationStep | null; detail?: string }
  | { state: "error"; message: string };

// "Analizar con Claude": elige el alcance (todo el período o lo filtrado) y un
// foco opcional, y muestra los pasos mientras corre (SSE de
// /api/conversaciones/analisis). Al terminar abre el informe (?analisis=<id>).
export function AnalyzeButton({
  slug,
  periodQuery,
  periodLabel,
  total,
  filters,
  filtered,
  hasCriterion,
  onEditCriterion,
}: {
  slug: string;
  // Query del período de la solapa (mes=… / desde=…&hasta=…).
  periodQuery: string;
  periodLabel: string;
  total: number;
  filters: ConversationFilters;
  // Conversaciones que deja el filtro actual; null si no hay filtro.
  filtered: number | null;
  hasCriterion: boolean;
  onEditCriterion: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const router = useRouter();
  const [run, setRun] = useState<Run>({ state: "form" });
  const [scope, setScope] = useState<"all" | "filtered">("all");
  const [focus, setFocus] = useState(DEFAULT_FOCUS);
  const running = run.state === "running";

  function open() {
    setRun({ state: "form" });
    setScope(filtered !== null ? "filtered" : "all");
    setFocus(DEFAULT_FOCUS);
    dialog.current?.showModal();
  }

  async function analyze() {
    setRun({ state: "running", step: null });
    try {
      const res = await fetch("/api/conversaciones/analisis", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          client: slug,
          ...Object.fromEntries(new URLSearchParams(periodQuery)),
          filters: scope === "filtered" ? filters : {},
          focus,
        }),
      });
      if (!res.ok || !res.body)
        throw new Error("No se pudo iniciar el análisis.");
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let finished = false;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const chunks = buffer.split("\n\n");
        buffer = chunks.pop() ?? "";
        for (const chunk of chunks) {
          const line = chunk.split("\n").find((l) => l.startsWith("data: "));
          if (!line) continue;
          const e = JSON.parse(line.slice(6)) as ConversationAnalysisEvent;
          if (e.type === "step")
            setRun({ state: "running", step: e.step, detail: e.detail });
          else if (e.type === "error") {
            finished = true;
            setRun({ state: "error", message: e.message });
          } else {
            finished = true;
            dialog.current?.close();
            const query = new URLSearchParams(periodQuery);
            query.set("analisis", e.id);
            router.push(`?${query}`, { scroll: true });
          }
        }
      }
      if (!finished)
        setRun({
          state: "error",
          message: "El análisis se cortó antes de terminar.",
        });
    } catch (e) {
      setRun({
        state: "error",
        message:
          e instanceof Error ? e.message : "No se pudo generar el análisis.",
      });
    }
  }

  const current =
    run.state === "running" ? STEPS.findIndex((s) => s.step === run.step) : -1;
  const count = scope === "filtered" && filtered !== null ? filtered : total;

  return (
    <>
      <button type="button" className="connect-btn analyze-btn" onClick={open}>
        <Icon name="sparkles" size={16} />
        Analizar con Claude
      </button>

      <dialog
        ref={dialog}
        className="modal"
        aria-labelledby="conv-analyze-title"
        onCancel={(e) => {
          if (running) e.preventDefault();
        }}
      >
        {run.state === "form" ? (
          <div className="modal-card modal-form conv-analyze">
            <div className="modal-head">
              <h2 id="conv-analyze-title">Analizar conversaciones</h2>
              <button
                type="button"
                className="modal-close"
                onClick={() => dialog.current?.close()}
                aria-label="Cerrar"
              >
                ×
              </button>
            </div>
            <form
              className="stack-form"
              onSubmit={(e) => {
                e.preventDefault();
                analyze();
              }}
            >
              <fieldset className="conv-scope">
                <legend>Qué conversaciones</legend>
                <label className={scope === "all" ? "on" : ""}>
                  <input
                    type="radio"
                    name="scope"
                    checked={scope === "all"}
                    onChange={() => setScope("all")}
                  />
                  <span>
                    <b>Todo el período</b>
                    <small>
                      {total} conversaciones en {periodLabel}
                    </small>
                  </span>
                </label>
                <label
                  className={scope === "filtered" ? "on" : ""}
                  aria-disabled={filtered === null}
                >
                  <input
                    type="radio"
                    name="scope"
                    checked={scope === "filtered"}
                    onChange={() => setScope("filtered")}
                    disabled={filtered === null}
                  />
                  <span>
                    <b>Lo filtrado</b>
                    <small>
                      {filtered === null
                        ? "Usá el buscador o los filtros de la lista"
                        : `${filtered} conversaciones · ${filtersLabel(filters)}`}
                    </small>
                  </span>
                </label>
              </fieldset>

              <label>
                <span className="conv-focus-label">
                  Foco de esta lectura
                  {focus !== DEFAULT_FOCUS && (
                    <button
                      type="button"
                      onClick={() => setFocus(DEFAULT_FOCUS)}
                    >
                      Volver al foco por defecto
                    </button>
                  )}
                </span>
                <textarea
                  value={focus}
                  onChange={(e) => setFocus(e.target.value)}
                  rows={5}
                  maxLength={2000}
                  placeholder="Ej.: por qué los leads que piden presupuesto no llegan a una reunión"
                />
              </label>

              <p className="conv-crit-note">
                <Icon name={hasCriterion ? "check" : "doc"} size={14} />
                {hasCriterion
                  ? "Usa el criterio del cliente."
                  : "Este cliente todavía no tiene criterio."}
                <button
                  type="button"
                  onClick={() => {
                    dialog.current?.close();
                    onEditCriterion();
                  }}
                >
                  {hasCriterion ? "Ver o editar" : "Definirlo"}
                </button>
              </p>

              <p className="conv-cost-note">
                Claude lee el texto de las {count} conversaciones: puede tardar
                unos minutos, y la primera vez de un período también trae los
                mensajes de Kommo.
              </p>

              <div className="modal-actions">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => dialog.current?.close()}
                >
                  Cancelar
                </button>
                <button type="submit" className="connect-btn" disabled={!count}>
                  <Icon name="sparkles" size={16} />
                  Analizar
                </button>
              </div>
            </form>
          </div>
        ) : (
          <div className="modal-card report-run">
            <div
              className={`modal-ico report-run-ico${run.state === "error" ? " err" : ""}`}
            >
              {running ? <Spinner size={28} /> : <Icon name="close" />}
            </div>
            <h2 id="conv-analyze-title">
              {run.state === "error"
                ? "No se pudo analizar"
                : "Analizando las conversaciones"}
            </h2>
            <p className="analysis-run-period">Período: {periodLabel}</p>
            <ol className="report-steps">
              {STEPS.map((s, i) => {
                const state =
                  i < current ? "ok" : i === current && running ? "now" : "";
                return (
                  <li key={s.step} className={state}>
                    <span className="report-step-dot">
                      {state === "ok" ? (
                        <Icon name="check" size={12} strokeWidth={2.6} />
                      ) : null}
                    </span>
                    <span>
                      {s.label}
                      {state === "now" &&
                      run.state === "running" &&
                      run.detail ? (
                        <small className="conv-step-detail">{run.detail}</small>
                      ) : null}
                    </span>
                  </li>
                );
              })}
            </ol>
            {run.state === "error" && (
              <p className="form-error">{run.message}</p>
            )}
            {!running && (
              <button
                type="button"
                className="report-close"
                onClick={() => dialog.current?.close()}
              >
                Cerrar
              </button>
            )}
          </div>
        )}
      </dialog>
    </>
  );
}

// Criterio del cliente para el análisis: cómo trabaja la empresa y qué mirar.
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
            Es de este cliente y Claude lo recibe en cada análisis. Contale cómo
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

// Fecha absoluta: relativeTime cambia entre el render del server y el del navegador.
const savedAt = new Intl.DateTimeFormat("es-AR", {
  timeZone: "America/Argentina/Buenos_Aires",
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

// "Análisis anteriores": la lista de los guardados, como el historial de
// Reportes, con Ver (abre el informe en la solapa) y Borrar (ConfirmDialog).
export function AnalysesButton({
  slug,
  analyses,
  openId,
  hrefFor,
  closeHref,
}: {
  slug: string;
  analyses: ConversationAnalysisSummary[];
  openId: string | null;
  hrefFor: (id: string) => string;
  closeHref: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const router = useRouter();
  const [removing, setRemoving] = useState<ConversationAnalysisSummary | null>(
    null,
  );

  return (
    <>
      <button
        type="button"
        className="act-btn"
        onClick={() => dialog.current?.showModal()}
      >
        <Icon name="list" size={14} />
        Análisis anteriores
        <span className="conv-badge">{analyses.length}</span>
      </button>
      <dialog
        ref={dialog}
        className="modal"
        aria-labelledby="conv-history-title"
      >
        <div className="modal-card conv-history-card">
          <div className="modal-head">
            <h2 id="conv-history-title">Análisis anteriores</h2>
            <button
              type="button"
              className="modal-close"
              onClick={() => dialog.current?.close()}
              aria-label="Cerrar"
            >
              ×
            </button>
          </div>
          {analyses.length === 0 ? (
            <p className="modal-lead">
              Todavía no se guardó ningún análisis de este cliente.
            </p>
          ) : (
            <ul className="report-list conv-history-list">
              {analyses.map((a) => (
                <li key={a.id} className={a.id === openId ? "on" : undefined}>
                  <span className="report-list-ico">
                    <Icon name="sparkles" size={20} />
                  </span>
                  <div className="report-list-info">
                    <b>
                      {a.periodLabel.charAt(0).toUpperCase() +
                        a.periodLabel.slice(1)}
                      {hasFilters(a.filters) && (
                        <em className="conv-history-tag">
                          {filtersLabel(a.filters)}
                        </em>
                      )}
                      {a.id === openId && (
                        <em className="conv-history-tag on">Abierto</em>
                      )}
                    </b>
                    <span>
                      <Icon name="clock" size={13} />{" "}
                      {savedAt.format(new Date(a.createdAt))}
                      {a.author ? ` · ${a.author}` : ""} ·{" "}
                      {a.analyzed.toLocaleString("es-AR")} conversaciones
                    </span>
                    {a.focus && (
                      <small className="conv-history-focus" title={a.focus}>
                        Foco: {a.focus}
                      </small>
                    )}
                  </div>
                  <div className="report-list-actions">
                    <Link
                      className="report-act"
                      href={hrefFor(a.id)}
                      scroll={false}
                      onClick={() => dialog.current?.close()}
                      title="Ver análisis"
                    >
                      <Icon name="eye" size={16} />
                      <span>Ver</span>
                    </Link>
                    <button
                      type="button"
                      className="report-act danger"
                      onClick={() => setRemoving(a)}
                      title="Borrar análisis"
                    >
                      <Icon name="trash" size={16} />
                      <span>Borrar</span>
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </dialog>
      {removing && (
        <ConfirmDialog
          title="Borrar análisis"
          confirmLabel="Borrar"
          onClose={() => setRemoving(null)}
          onConfirm={async () => {
            const result = await deleteConversationAnalysis(slug, removing.id);
            if (result.ok && removing.id === openId)
              router.push(closeHref, { scroll: false });
            return result;
          }}
        >
          Se borra el análisis de {removing.periodLabel} guardado el{" "}
          {savedAt.format(new Date(removing.createdAt))}. No se puede recuperar;
          las conversaciones no se tocan.
        </ConfirmDialog>
      )}
    </>
  );
}
