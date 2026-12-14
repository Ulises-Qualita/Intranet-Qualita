"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ActionLink } from "@/components/actions";
import { Icon } from "@/components/icons";
import { Loading } from "@/components/loader";
import { EmptyState } from "@/components/ui";
import {
  type ConversationFilters,
  filterConversations,
  hasFilters,
} from "@/lib/conversation-filters";
import type {
  ConversationAnalysis,
  ConversationAnalysisSummary,
} from "@/lib/conversation-report";
import type { Conversation } from "@/lib/crm-conversations";
import type { KommoMessage } from "@/lib/kommo";
import {
  AnalysesButton,
  AnalyzeButton,
  CriterionDialog,
} from "./conversation-dialogs";
import { ConversationReportView } from "./conversation-report-view";

const TZ = "America/Argentina/Buenos_Aires";
const dayKey = new Intl.DateTimeFormat("en-CA", { timeZone: TZ });
const hourFmt = new Intl.DateTimeFormat("es-AR", {
  timeZone: TZ,
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});
const shortDay = new Intl.DateTimeFormat("es-AR", {
  timeZone: TZ,
  day: "2-digit",
  month: "2-digit",
});
const longDay = new Intl.DateTimeFormat("es-AR", {
  timeZone: TZ,
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
});

// En la lista: la hora si fue hoy, si no el día.
const when = (iso: string) =>
  dayKey.format(new Date(iso)) === dayKey.format(new Date())
    ? hourFmt.format(new Date(iso))
    : shortDay.format(new Date(iso));

// Solo links http(s) en href/src: el adjunto viene de Kommo.
const safeLink = (link: string) => (/^https:\/\//i.test(link) ? link : null);

const KIND_LABEL: Record<string, string> = {
  picture: "Imagen",
  video: "Video",
  voice: "Audio",
  audio: "Audio",
  file: "Archivo",
  sticker: "Sticker",
  location: "Ubicación",
  contact: "Contacto",
};

const PAGE = 150;

// Las respuestas desde la app de WhatsApp llegan con autor "WhatsApp Business"
// (tipo bot): es el canal, no una persona, y no se muestra. Un usuario de Kommo o
// un bot con nombre propio (el de Arteplac) sí.
const authorOf = (m: KommoMessage) =>
  m.author && !(m.authorType === "bot" && /whatsapp/i.test(m.author))
    ? m.author
    : null;

type Thread =
  { messages: KommoMessage[]; truncated: boolean } | { error: string };

// Conversaciones de los leads (Chats API de Kommo). La lista viene armada del
// server (lib/crm-conversations.ts); el hilo se pide al abrirlo
// (app/api/conversaciones) y queda guardado mientras la pantalla siga abierta.
// Arriba, "Analizar con Claude", el criterio del cliente y los análisis
// guardados; el abierto (?analisis=) se muestra sobre el chat.
export function ConversationsView({
  conversations,
  slug,
  kommoUrl,
  periodPhrase,
  periodLabel,
  periodQuery,
  criterion,
  analyses,
  analysis,
  messagesUrl,
  readOnly = false,
}: {
  conversations: Conversation[];
  slug: string;
  kommoUrl: string;
  periodPhrase: string;
  periodLabel: string;
  // mes=… / desde=…&hasta=…: el período de la solapa, para los links.
  periodQuery: string;
  criterion: string;
  analyses: ConversationAnalysisSummary[];
  analysis: ConversationAnalysis | null;
  // Dónde se leen los mensajes de una conversación (?c=…): /api/conversaciones
  // para el equipo, /mi-empresa/conversaciones/mensajes para la cuenta del cliente.
  messagesUrl: string;
  // La cuenta del cliente: solo lee los chats, sin "Analizar con Claude",
  // criterio ni análisis guardados (pedido 2026-12-14).
  readOnly?: boolean;
}) {
  const [query, setQuery] = useState("");
  const [owner, setOwner] = useState("");
  const [waitingOnly, setWaitingOnly] = useState(false);
  // "Ver las N conversaciones" de un patrón del informe.
  const [pattern, setPattern] = useState<{
    title: string;
    keys: Set<string>;
  } | null>(null);
  const [shown, setShown] = useState(PAGE);
  const [selected, setSelected] = useState<string | null>(null);
  // Nombre de las conversaciones abiertas desde el informe que no están en la lista (otro período).
  const [outside, setOutside] = useState<Record<string, string>>({});
  const [threads, setThreads] = useState<Record<string, Thread>>({});
  const criterionRef = useRef<HTMLDialogElement>(null);
  const chatRef = useRef<HTMLDivElement>(null);

  const owners = useMemo(
    () =>
      [
        ...new Set(
          conversations.map((c) => c.owner).filter((o): o is string => !!o),
        ),
      ].sort((a, b) => a.localeCompare(b, "es")),
    [conversations],
  );
  const filters: ConversationFilters = useMemo(
    () => ({
      owner: owner || undefined,
      query: query || undefined,
      waiting: waitingOnly || undefined,
    }),
    [owner, query, waitingOnly],
  );
  const byFilters = useMemo(
    () => filterConversations(conversations, filters),
    [conversations, filters],
  );
  const filtered = useMemo(
    () =>
      pattern ? byFilters.filter((c) => pattern.keys.has(c.key)) : byFilters,
    [byFilters, pattern],
  );
  const waitingCount = useMemo(
    () => conversations.filter((c) => c.waiting).length,
    [conversations],
  );

  const current: Conversation | null =
    conversations.find((c) => c.key === selected) ??
    (selected && outside[selected] !== undefined
      ? {
          key: selected,
          leadId: /^\d+$/.test(selected) ? selected : null,
          name: outside[selected],
          owner: null,
          stage: null,
          talks: [],
          incoming: 0,
          outgoing: 0,
          last: "",
          waiting: false,
          origin: null,
        }
      : null);
  const thread = selected ? threads[selected] : undefined;

  useEffect(() => {
    if (!selected || threads[selected]) return;
    const controller = new AbortController();
    fetch(
      `${messagesUrl}${messagesUrl.includes("?") ? "&" : "?"}c=${encodeURIComponent(selected)}`,
      { signal: controller.signal },
    )
      .then(async (res) => {
        const body = (await res.json().catch(() => null)) as Thread | null;
        const value: Thread =
          res.ok && body && "messages" in body
            ? body
            : {
                error:
                  (body && "error" in body && body.error) ||
                  "No se pudo leer la conversación.",
              };
        setThreads((t) => ({ ...t, [selected]: value }));
      })
      .catch((e) => {
        if ((e as Error).name !== "AbortError")
          setThreads((t) => ({
            ...t,
            [selected]: { error: "No se pudo leer la conversación." },
          }));
      });
    return () => controller.abort();
  }, [selected, messagesUrl, threads]);

  // Al abrir un hilo, ir al último mensaje (solo dentro del hilo, no la página), y
  // seguir ahí mientras cargan las fotos, salvo que se haya subido a leer.
  const bodyRef = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const toBottom = () => {
    if (bodyRef.current && stick.current)
      bodyRef.current.scrollTop = bodyRef.current.scrollHeight;
  };
  useEffect(() => {
    stick.current = true;
    toBottom();
  }, [thread]);
  const onScroll = () => {
    const el = bodyRef.current;
    if (el)
      stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  };

  // Muchos leads se llaman "Lead #123": el contacto manda su nombre de WhatsApp.
  const contactName =
    thread && "messages" in thread
      ? (thread.messages.find((m) => m.incoming && m.author)?.author ?? null)
      : null;
  const unnamed = !!current && /^Lead #\d+$/.test(current.name);

  const withPeriod = (extra?: Record<string, string>) => {
    const q = new URLSearchParams(periodQuery);
    for (const [k, v] of Object.entries(extra ?? {})) q.set(k, v);
    return `?${q}`;
  };

  // Desde el informe: abrir una conversación en el chat de abajo.
  const openFromReport = (key: string, name: string) => {
    if (!conversations.some((c) => c.key === key))
      setOutside((o) => ({ ...o, [key]: name }));
    setSelected(key);
    chatRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  const showPattern = (p: { title: string; keys: string[] }) => {
    setPattern({ title: p.title, keys: new Set(p.keys) });
    setShown(PAGE);
    chatRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const bar = readOnly ? null : (
    <div className="conv-bar">
      <AnalyzeButton
        slug={slug}
        periodQuery={periodQuery}
        periodLabel={periodLabel}
        total={conversations.length}
        filters={filters}
        filtered={hasFilters(filters) ? byFilters.length : null}
        hasCriterion={!!criterion.trim()}
        onEditCriterion={() => criterionRef.current?.showModal()}
      />
      <button
        type="button"
        className="act-btn"
        onClick={() => criterionRef.current?.showModal()}
      >
        <Icon name={criterion.trim() ? "pencil" : "plus"} size={14} />
        {criterion.trim() ? "Criterio del cliente" : "Definir criterio"}
      </button>
      <AnalysesButton
        slug={slug}
        analyses={analyses}
        openId={analysis?.id ?? null}
        hrefFor={(id) => withPeriod({ analisis: id })}
        closeHref={withPeriod()}
      />
      <CriterionDialog
        key={criterion}
        slug={slug}
        initial={criterion}
        dialogRef={criterionRef}
      />
    </div>
  );

  const report = !readOnly && analysis && (
    <ConversationReportView
      analysis={analysis}
      closeHref={withPeriod()}
      onOpen={openFromReport}
      onPattern={showPattern}
    />
  );

  if (!conversations.length && !selected) {
    return (
      <>
        {bar}
        {report}
        <h2 className="conv-inbox-title">Inbox</h2>
        <div className="card pad-lg">
          <EmptyState label="Sin datos">
            No hubo conversaciones de chat {periodPhrase}.
          </EmptyState>
        </div>
      </>
    );
  }

  return (
    <>
      {bar}
      {report}
      <h2 className="conv-inbox-title">Inbox</h2>
      <div
        ref={chatRef}
        className={`card conv${selected ? " has-thread" : ""}`}
      >
        <aside className="conv-side">
          <div className="conv-tools">
            <label className="dv-search">
              <Icon name="search" size={15} />
              <input
                type="search"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setShown(PAGE);
                }}
                placeholder="Buscar lead o etapa"
                aria-label="Buscar lead o etapa"
              />
            </label>
            <div className="conv-filters">
              <select
                className="conv-select"
                value={owner}
                onChange={(e) => {
                  setOwner(e.target.value);
                  setShown(PAGE);
                }}
                aria-label="Responsable"
              >
                <option value="">Todos los responsables</option>
                {owners.map((o) => (
                  <option key={o} value={o}>
                    {o}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className={`chip${waitingOnly ? " on" : ""}`}
                aria-pressed={waitingOnly}
                onClick={() => {
                  setWaitingOnly((v) => !v);
                  setShown(PAGE);
                }}
                title="El último mensaje es del cliente"
              >
                Esperando
                <span>{waitingCount}</span>
              </button>
            </div>
            {pattern && (
              <p className="conv-pattern-filter">
                <span>
                  Patrón: <b>{pattern.title}</b>
                </span>
                <button
                  type="button"
                  onClick={() => setPattern(null)}
                  aria-label="Quitar el filtro del patrón"
                >
                  <Icon name="close" size={13} />
                </button>
              </p>
            )}
            <p className="conv-count">
              {filtered.length === conversations.length
                ? `${conversations.length} conversaciones ${periodPhrase}`
                : `${filtered.length} de ${conversations.length} conversaciones`}
            </p>
          </div>

          <ul className="conv-list q-scroll">
            {filtered.slice(0, shown).map((c) => (
              <li key={c.key}>
                <button
                  type="button"
                  className={`conv-item${c.key === selected ? " on" : ""}`}
                  onClick={() => setSelected(c.key)}
                >
                  <span className="conv-item-top">
                    <b>{c.name}</b>
                    <time dateTime={c.last}>{when(c.last)}</time>
                  </span>
                  <span className="conv-item-sub">
                    <span>
                      {[c.owner, c.stage].filter(Boolean).join(" · ") ||
                        "Sin responsable"}
                    </span>
                    {c.waiting && (
                      <i
                        className="conv-dot"
                        title="Esperando respuesta"
                        aria-label="Esperando respuesta"
                      />
                    )}
                  </span>
                </button>
              </li>
            ))}
            {!filtered.length && (
              <li className="conv-none">
                No hay conversaciones con ese filtro.
              </li>
            )}
            {filtered.length > shown && (
              <li>
                <button
                  type="button"
                  className="conv-more"
                  onClick={() => setShown((n) => n + PAGE)}
                >
                  Ver más ({filtered.length - shown})
                </button>
              </li>
            )}
          </ul>
        </aside>

        <section className="conv-thread" aria-label="Conversación">
          {!current ? (
            <div className="conv-empty">
              <Icon name="chat" size={28} />
              <span>Elegí una conversación para ver los mensajes.</span>
            </div>
          ) : (
            <>
              <header className="conv-head">
                <button
                  type="button"
                  className="conv-back"
                  onClick={() => setSelected(null)}
                  aria-label="Volver a la lista"
                >
                  <Icon name="chevron" size={16} />
                </button>
                <div>
                  <h3>{unnamed && contactName ? contactName : current.name}</h3>
                  <p>
                    {[
                      unnamed && contactName ? current.name : null,
                      current.owner,
                      current.stage,
                      `${current.incoming} recibidos, ${current.outgoing} enviados ${periodPhrase}`,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                </div>
                {current.leadId && (
                  <ActionLink
                    icon="expand"
                    href={`${kommoUrl}/leads/detail/${current.leadId}`}
                    external
                  >
                    Abrir en Kommo
                  </ActionLink>
                )}
              </header>

              <div
                className="conv-body q-scroll"
                ref={bodyRef}
                onScroll={onScroll}
              >
                {!thread ? (
                  <Loading rows={4}>Leyendo la conversación en Kommo</Loading>
                ) : "error" in thread ? (
                  <p className="form-error">{thread.error}</p>
                ) : (
                  <>
                    {thread.truncated && (
                      <p className="conv-note">
                        Se muestran los últimos 1000 mensajes de la
                        conversación.
                      </p>
                    )}
                    {!thread.messages.length && (
                      <p className="conv-note">
                        La conversación no tiene mensajes.
                      </p>
                    )}
                    {thread.messages.map((m, i) => {
                      const day = dayKey.format(new Date(m.at));
                      const newDay =
                        i === 0 ||
                        dayKey.format(new Date(thread.messages[i - 1].at)) !==
                          day;
                      return (
                        <div key={m.id} className="conv-row-wrap">
                          {newDay && (
                            <div className="conv-day">
                              {longDay.format(new Date(m.at))}
                            </div>
                          )}
                          <MessageBubble m={m} onMedia={toBottom} />
                        </div>
                      );
                    })}
                  </>
                )}
              </div>
            </>
          )}
        </section>
      </div>
    </>
  );
}

function MessageBubble({
  m,
  onMedia,
}: {
  m: KommoMessage;
  onMedia: () => void;
}) {
  const link = m.attachment ? safeLink(m.attachment.link) : null;
  const kind = m.attachment?.type ?? m.kind;
  return (
    <div className={`conv-msg ${m.incoming ? "in" : "out"}`}>
      {link && (kind === "picture" || kind === "sticker") && (
        <a
          href={link}
          target="_blank"
          rel="noopener noreferrer"
          className="conv-media"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={link}
            alt={m.attachment?.name ?? "Imagen"}
            loading="lazy"
            onLoad={onMedia}
          />
        </a>
      )}
      {link && kind === "video" && (
        <video className="conv-media" src={link} controls preload="none" />
      )}
      {link && (kind === "voice" || kind === "audio") && (
        <audio src={link} controls preload="none" />
      )}
      {link &&
        !["picture", "sticker", "video", "voice", "audio"].includes(kind) && (
          <a
            href={link}
            target="_blank"
            rel="noopener noreferrer"
            className="conv-file"
          >
            <Icon name="file" size={15} />
            {m.attachment?.name || KIND_LABEL[kind] || "Archivo"}
          </a>
        )}
      {m.text ? (
        <p>{m.text}</p>
      ) : (
        !link && (
          <p className="conv-kind">
            {KIND_LABEL[m.kind] ?? `Mensaje (${m.kind})`}
          </p>
        )
      )}
      <span className="conv-meta">
        {!m.incoming && authorOf(m) && <span>{authorOf(m)} · </span>}
        {hourFmt.format(new Date(m.at))}
      </span>
    </div>
  );
}
