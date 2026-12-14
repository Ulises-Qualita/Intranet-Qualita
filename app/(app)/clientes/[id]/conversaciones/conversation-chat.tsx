"use client";

// Chat con Claude sobre las conversaciones del cliente ("Analizar con agente").
// Primero prepara (trae de Kommo lo que falte: /api/conversaciones/preparar) y
// después cada pregunta va a /api/conversaciones/chat con toda la charla. La
// charla vive acá: no se guarda, y cerrar la caja la borra.
import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import type { ChatEvent } from "@/app/api/conversaciones/chat/route";
import type { PrepareEvent } from "@/app/api/conversaciones/preparar/route";
import { TOOL_LABELS } from "@/components/agent/agent-store";
import { RichText } from "@/components/agent/rich-text";
import { Icon } from "@/components/icons";
import { Busy, Spinner } from "@/components/loader";
import type { ConversationRef, ConversationStep } from "@/lib/conversation-chat";
import { type ConversationFilters, filtersLabel, hasFilters } from "@/lib/conversation-filters";

const STEPS: { step: ConversationStep; label: string }[] = [
  { step: "lista", label: "Armando la lista de conversaciones" },
  { step: "kommo", label: "Trayendo de Kommo los mensajes que faltan" },
  { step: "texto", label: "Juntando el texto para Claude" },
];

const SUGGESTIONS = [
  "¿Qué objeciones se repiten y en qué canal?",
  "¿Por qué se caen los leads que no avanzan?",
  "Compará cómo llegan los leads de la web y los de Instagram",
  "¿Qué preguntas no estamos respondiendo bien?",
];

type Turn = { role: "user" | "assistant"; content: string };
type Ready = { snapshot: string; conversations: number; messages: number; refs: ConversationRef[] };
type Phase = { state: "preparing"; step: ConversationStep | null; detail?: string } | { state: "error"; message: string } | ({ state: "ready" } & Ready);

// Lee un SSE de `data: {...}` y llama a onEvent con cada uno. Devuelve si llegó
// un evento de cierre (los dos endpoints cierran siempre con uno).
async function readEvents<E extends { type: string }>(res: Response, onEvent: (e: E) => void, closing: E["type"][]) {
  if (!res.ok || !res.body) throw new Error((await res.text().catch(() => "")) || "No se pudo conectar.");
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let closed = false;
  const handle = (chunk: string) => {
    const line = chunk.split("\n").find((l) => l.startsWith("data: "));
    if (!line) return;
    try {
      const event = JSON.parse(line.slice(6)) as E;
      if (closing.includes(event.type)) closed = true;
      onEvent(event);
    } catch {
      // Un evento ilegible se descarta.
    }
  };
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, "\n");
    const chunks = buffer.split("\n\n");
    buffer = chunks.pop() ?? "";
    chunks.forEach(handle);
  }
  buffer += decoder.decode();
  if (buffer.trim()) handle(buffer);
  return closed;
}

export function ConversationChat({
  slug,
  clientName,
  periodQuery,
  periodLabel,
  filters,
  onOpen,
  onClose,
}: {
  slug: string;
  clientName: string;
  // Query del período de la solapa (mes=… / desde=…&hasta=…).
  periodQuery: string;
  periodLabel: string;
  // El filtro de la lista al tocar el botón: queda fijo para toda la charla.
  filters: ConversationFilters;
  onOpen: (key: string, name: string) => void;
  onClose: () => void;
}) {
  const [phase, setPhase] = useState<Phase>({ state: "preparing", step: null });
  const [turns, setTurns] = useState<Turn[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  // Qué está consultando mientras responde (herramientas del agente).
  const [activity, setActivity] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const sending = useRef(false);
  const logRef = useRef<HTMLDivElement>(null);
  const fieldRef = useRef<HTMLTextAreaElement>(null);
  const scope = { client: slug, ...Object.fromEntries(new URLSearchParams(periodQuery)), filters };

  // Preparar al abrir. El efecto corre una vez por caja: el padre la vuelve a
  // montar (key) para otra preparación.
  useEffect(() => {
    const controller = new AbortController();
    (async () => {
      try {
        const res = await fetch("/api/conversaciones/preparar", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(scope),
          signal: controller.signal,
        });
        const closed = await readEvents<PrepareEvent>(
          res,
          (e) => {
            if (e.type === "step") setPhase({ state: "preparing", step: e.step, detail: e.detail });
            else if (e.type === "error") setPhase({ state: "error", message: e.message });
            else setPhase({ state: "ready", snapshot: e.snapshot, conversations: e.conversations, messages: e.messages, refs: e.refs });
          },
          ["ready", "error"],
        );
        if (!closed) setPhase({ state: "error", message: "Se cortó la conexión mientras se preparaban las conversaciones." });
      } catch (e) {
        if ((e as Error).name !== "AbortError") setPhase({ state: "error", message: (e as Error).message || "No se pudo preparar." });
      }
    })();
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const ready = phase.state === "ready" ? phase : null;
  const refById = new Map((ready?.refs ?? []).map((r) => [r.id, r]));

  // Al llegar texto, al final, salvo que se haya subido a leer.
  useEffect(() => {
    const box = logRef.current;
    if (box && box.scrollHeight - box.scrollTop - box.clientHeight < 120) box.scrollTop = box.scrollHeight;
  }, [turns, busy]);
  useEffect(() => {
    if (ready) fieldRef.current?.focus();
  }, [ready?.snapshot]); // eslint-disable-line react-hooks/exhaustive-deps

  async function ask(question: string) {
    const text = question.trim();
    if (!text || !ready || sending.current) return;
    sending.current = true;
    const history: Turn[] = [...turns, { role: "user", content: text }];
    setTurns([...history, { role: "assistant", content: "" }]);
    setInput("");
    setError(null);
    setBusy(true);
    let answered = false;
    const append = (piece: string) => {
      answered = true;
      setTurns((prev) => prev.map((t, i) => (i === prev.length - 1 ? { ...t, content: t.content + piece } : t)));
    };
    try {
      const res = await fetch("/api/conversaciones/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...scope, snapshot: ready.snapshot, messages: history }),
      });
      const closed = await readEvents<ChatEvent>(
        res,
        (e) => {
          if (e.type === "text") {
            setActivity(null);
            append(e.text);
          } else if (e.type === "tool") setActivity(TOOL_LABELS[e.name] ?? "Consultando la intranet");
          else if (e.type === "error") setError(e.message);
        },
        ["done", "error"],
      );
      if (!closed) setError("La respuesta se cortó antes de terminar. Probá de nuevo.");
    } catch (e) {
      setError((e as Error).message || "No se pudo responder la pregunta.");
    } finally {
      sending.current = false;
      setBusy(false);
      setActivity(null);
      // Una pregunta sin respuesta se saca, así la charla sigue alternando y se
      // puede volver a preguntar (queda en el campo para no reescribirla).
      if (!answered) {
        setTurns((prev) => prev.slice(0, -2));
        setInput((current) => current || text);
      }
    }
  }

  const current = phase.state === "preparing" ? STEPS.findIndex((s) => s.step === phase.step) : -1;
  const scopeLine = [periodLabel, hasFilters(filters) ? filtersLabel(filters) : null].filter(Boolean).join(" · ");

  return (
    <section className="card cchat" aria-label="Chat con Claude sobre las conversaciones">
      <header className="cchat-head">
        <Image src="/Agente.png" alt="" width={30} height={30} className="cchat-ava" />
        <div>
          <h3>Conversaciones de {clientName}</h3>
          <p>
            {ready
              ? `${ready.conversations} conversaciones · ${ready.messages.toLocaleString("es-AR")} mensajes · ${scopeLine}`
              : scopeLine}
          </p>
        </div>
        {turns.length > 0 && (
          <button type="button" className="act-btn" onClick={() => setTurns([])} disabled={busy} title="Empezar una charla nueva">
            <Icon name="plus" size={14} />
            Nueva charla
          </button>
        )}
        <button type="button" className="cchat-close" onClick={onClose} aria-label="Cerrar el chat">
          <Icon name="close" size={16} />
        </button>
      </header>

      {phase.state === "preparing" ? (
        <div className="cchat-prep">
          <ol className="report-steps">
            {STEPS.map((s, i) => {
              const state = i < current ? "ok" : i === current ? "now" : "";
              return (
                <li key={s.step} className={state}>
                  <span className="report-step-dot">{state === "ok" ? <Icon name="check" size={12} strokeWidth={2.6} /> : null}</span>
                  <span>
                    {s.label}
                    {state === "now" && phase.detail ? <small className="conv-step-detail">{phase.detail}</small> : null}
                  </span>
                </li>
              );
            })}
          </ol>
        </div>
      ) : phase.state === "error" ? (
        <p className="form-error cchat-prep">{phase.message}</p>
      ) : (
        <>
          <div className="cchat-log q-scroll" ref={logRef}>
            {!turns.length ? (
              <div className="cchat-empty">
                <p>Ya leí las conversaciones. Preguntame lo que quieras sobre ellas: qué se repite, por qué se caen los leads, cómo se los atiende.</p>
                <div className="agent-chips">
                  {SUGGESTIONS.map((s) => (
                    <button type="button" key={s} onClick={() => ask(s)}>
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              turns.map((t, i) => (
                <div key={i} className={`agent-msg ${t.role}`}>
                  <div className="agent-body">
                    {t.role === "user" ? (
                      t.content
                    ) : t.content ? (
                      <RichText
                        refs={(id, key) => {
                          const ref = refById.get(id);
                          return ref ? (
                            <button type="button" key={key} className="cchat-ref" onClick={() => onOpen(ref.key, ref.name)} title={`Abrir la conversación con ${ref.name}`}>
                              {ref.name}
                            </button>
                          ) : null;
                        }}
                      >
                        {t.content}
                      </RichText>
                    ) : null}
                  </div>
                </div>
              ))
            )}
            {busy && (activity || !turns.at(-1)?.content) && (
              <div className="agent-activity">
                <Busy brand>{activity ?? "Leyendo las conversaciones"}</Busy>
              </div>
            )}
            {error && <p className="agent-error">{error}</p>}
          </div>

          <form
            className="cchat-composer"
            onSubmit={(e) => {
              e.preventDefault();
              ask(input);
            }}
          >
            <textarea
              ref={fieldRef}
              value={input}
              rows={1}
              maxLength={4000}
              placeholder="Preguntá sobre las conversaciones…"
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  ask(input);
                }
              }}
            />
            <button type="submit" disabled={busy || !input.trim()} aria-label="Enviar">
              {busy ? <Spinner size={16} /> : <Icon name="send" size={17} />}
            </button>
          </form>
        </>
      )}
    </section>
  );
}
