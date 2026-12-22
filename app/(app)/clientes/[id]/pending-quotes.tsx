"use client";

import { useRef, useState } from "react";
import { ActionButton, ActionLink } from "@/components/actions";
import { Loading } from "@/components/loader";
import { EmptyState } from "@/components/ui";
import { dollars, integer, money, relativeTime, shortDate, todayISO } from "@/lib/format";
import { NO_NUMBER, noteTone, type PendingQuote } from "@/lib/quotes";

const daysSince = (day: string) => Math.round((Date.parse(todayISO()) - Date.parse(day)) / 86_400_000);

// "Ver pendientes": las cotizaciones del período sin confirmar ni
// rechazar, con el lead del CRM y su chat. Se piden al abrir.
export function PendingQuotes({
  endpoint,
  periodQuery,
  periodLabel,
  kommoUrl,
}: {
  // Ruta que las devuelve, sin el período: la del equipo o la de la cuenta del cliente.
  endpoint: string;
  periodQuery: string;
  periodLabel: string;
  // Cuenta de Kommo del cliente; null con otro CRM.
  kommoUrl: string | null;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [result, setResult] = useState<{ quotes: PendingQuote[] } | { error: string } | null>(null);

  async function open() {
    dialogRef.current?.showModal();
    setResult(null);
    const failed = { error: "No se pudieron leer las cotizaciones pendientes." };
    try {
      const res = await fetch(`${endpoint}${endpoint.includes("?") ? "&" : "?"}${periodQuery}`);
      setResult((await res.json().catch(() => null)) ?? failed);
    } catch {
      setResult(failed);
    }
  }

  const quotes = result && "quotes" in result ? result.quotes : null;
  const found = quotes?.filter((q) => q.lead).length ?? 0;
  const todo = quotes?.filter((q) => q.todo).length ?? 0;

  return (
    <>
      <ActionButton icon="search" onClick={open}>
        Ver pendientes
      </ActionButton>
      <dialog
        ref={dialogRef}
        className="modal"
        aria-labelledby="pending-quotes-title"
        onClick={(e) => {
          if (e.target === e.currentTarget) dialogRef.current?.close();
        }}
      >
        <div className="modal-card pq">
          <div className="modal-head">
            <h2 id="pending-quotes-title">Cotizaciones pendientes, {periodLabel}</h2>
            <button type="button" className="modal-close" onClick={() => dialogRef.current?.close()} aria-label="Cerrar">
              ×
            </button>
          </div>
          {!result ? (
            <Loading rows={6}>Buscando las cotizaciones y sus leads</Loading>
          ) : "error" in result ? (
            <p className="form-error">{result.error}</p>
          ) : !quotes?.length ? (
            <EmptyState label="Sin pendientes">No hay cotizaciones sin definir en el período.</EmptyState>
          ) : (
            <>
              <p className="modal-lead">
                {integer(quotes.length - todo)} sin confirmar ni rechazar, de mayor a menor monto
                {todo > 0 && `, y al final ${integer(todo)} ${todo === 1 ? "presupuesto" : "presupuestos"} por hacer`}.{" "}
                {integer(found)} con su lead encontrado en el CRM.
              </p>
              <div className="pq-head" aria-hidden>
                <span>Cliente</span>
                <span>Nota del vendedor</span>
                <span>Monto</span>
                <span>En el CRM</span>
              </div>
              <ul className="pq-list">
                {quotes.map((q) => (
                  <PendingRow key={q.quote} q={q} kommoUrl={kommoUrl} />
                ))}
              </ul>
            </>
          )}
        </div>
      </dialog>
    </>
  );
}

// Más larga que esto no entra en una pill: va como texto.
const PILL_MAX = 40;

function PendingRow({ q, kommoUrl }: { q: PendingQuote; kommoUrl: string | null }) {
  const days = daysSince(q.quoted_on);
  const chat = q.lead?.chat;
  return (
    <li>
      <div className="pq-who">
        <b>{q.customer ?? "Sin nombre"}</b>
        <small>
          {[
            q.quote.startsWith(NO_NUMBER) ? null : `N.º ${q.quote}`,
            `${shortDate(q.quoted_on)} (${days <= 0 ? "hoy" : days === 1 ? "ayer" : `hace ${days} días`})`,
          ]
            .filter(Boolean)
            .join(" · ")}
        </small>
        <small>{[q.kind, q.seller].filter(Boolean).join(" · ")}</small>
      </div>
      <div className="pq-note">
        {q.note && (q.note.length <= PILL_MAX ? <span className={`pq-pill ${noteTone(q.note)}`}>{q.note}</span> : <p>{q.note}</p>)}
      </div>
      <div className="pq-amount">
        {q.amount_ars ? <b>{money(q.amount_ars)}</b> : null}
        {q.amount_usd ? q.amount_ars ? <small>+ {dollars(q.amount_usd)}</small> : <b>{dollars(q.amount_usd)}</b> : null}
        {!q.amount_ars && !q.amount_usd && <span className="pq-pill empty">{q.todo ? "Presupuesto por hacer" : "Sin precio"}</span>}
        {q.usd_suspicious && <small>los dólares parecen pesos</small>}
      </div>
      <div className="pq-lead">
        {!q.lead ? (
          <span className="pq-pill empty">Sin lead encontrado</span>
        ) : (
          <>
            {q.lead.stage && <span className="pq-pill plain">{q.lead.stage}</span>}
            <small className={chat?.waiting ? "waiting" : undefined}>
              {chat ? `${chat.waiting ? "Último mensaje del cliente" : "Último mensaje nuestro"}, ${relativeTime(chat.at)}` : "Sin chat"}
            </small>
            {kommoUrl && (
              <ActionLink icon="chat" href={`${kommoUrl}/leads/detail/${q.lead.id}`} external>
                Abrir conversación en Kommo
              </ActionLink>
            )}
          </>
        )}
      </div>
    </li>
  );
}
