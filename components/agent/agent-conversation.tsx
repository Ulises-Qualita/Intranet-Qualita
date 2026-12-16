"use client";

// La conversación con el agente: historial, log y campo de escritura. La usan las
// dos vistas — la burbuja flotante (`components/agent/agent-chat.tsx`) y la
// pantalla completa (`app/(app)/agente/page.tsx`) — sobre el mismo estado, que
// vive en `agent-store.tsx`; lo único que cambia es el ancho y qué trae la cabecera.
import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Icon } from "../icons";
import { TOOL_LABELS, useAgent, type AgentScope, type Message } from "./agent-store";
import { agentSuggestions, type AgentClient, type AgentOptions } from "@/lib/agent/suggestions";
import { RichText } from "./rich-text";
import { Busy } from "@/components/loader";

type Thread = { id: string; title: string; updated_at: string };

const dateLabel = (iso: string) =>
  new Intl.DateTimeFormat("es-AR", { day: "numeric", month: "short" }).format(new Date(iso)).replace(".", "");

export function AgentConversation({
  userName,
  options,
  variant,
  initialThreadId = null,
  initialMessages = [],
  initialTitle = null,
  onClose,
}: {
  userName: string;
  options: AgentOptions;
  variant: "panel" | "page";
  // Conversación con la que se abre /agente?hilo=…: el server la lee y llega
  // renderizada. Sin hilo, se sigue la que esté abierta en la burbuja.
  initialThreadId?: string | null;
  initialMessages?: Message[];
  initialTitle?: string | null;
  onClose?: () => void;
}) {
  const agent = useAgent();
  const [input, setInput] = useState("");
  const [threads, setThreads] = useState<Thread[] | null>(null);

  // Si el hilo del URL no es el que ya está abierto (p. ej. al recargar), se lo
  // adopta. Hasta que el provider lo tome (sube su epoch) se muestra lo que trajo
  // el server, así no parpadea el estado vacío.
  const [adopting] = useState(() =>
    initialThreadId && initialThreadId !== agent.threadId && !agent.busy ? { from: agent.epoch } : null,
  );
  const pending = adopting !== null && agent.epoch === adopting.from;
  useEffect(() => {
    if (adopting && initialThreadId) agent.adopt(initialThreadId, initialTitle, initialMessages);
    // Solo al montar: después la conversación la maneja el provider.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const messages = pending ? initialMessages : agent.messages;
  const threadId = pending ? initialThreadId : agent.threadId;
  const title = pending ? initialTitle : agent.title;
  const { busy, activity, error, scope } = agent;

  // Antes de la primera pregunta se elige cliente y período. Lo elegido a medias
  // vive acá; con los dos, pasa al provider (y viaja con cada pregunta). Sin el
  // área de clientes no hay lista: el cliente queda en "Todos".
  const askClient = options.clients.length > 0;
  const [pickedClient, setPickedClient] = useState<AgentClient | null | undefined>(askClient ? undefined : null);
  const [pickedMonth, setPickedMonth] = useState<string | null>(null);
  const needsScope = !messages.length && !scope;

  function pick(client: AgentClient | null | undefined, month: string | null) {
    setPickedClient(client);
    setPickedMonth(month);
    const period = options.periods.find((p) => p.month === month);
    if (client === undefined || !period) return;
    agent.setScope({ client: client && { slug: client.slug, name: client.name }, month: period.month, label: period.label });
  }

  // "Cambiar" vuelve a las pills con lo elegido marcado, para tocar solo una.
  function changeScope() {
    if (!scope) return;
    setPickedClient(scope.client ? options.clients.find((c) => c.slug === scope.client!.slug) : null);
    setPickedMonth(scope.month);
    agent.setScope(null);
  }

  const scopeClient = scope?.client ? (options.clients.find((c) => c.slug === scope.client!.slug) ?? null) : null;
  const suggestions = scope ? agentSuggestions(scopeClient, options.access, options.clients.length) : [];

  const scroller = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);

  // Cada respuesta que llega empuja el scroll al final, salvo que el usuario haya
  // subido a leer algo: ahí mandar el scroll abajo sería pelearle. Si estaba abajo
  // se decide antes de que crezca el texto (onScroll), no después: medido después,
  // un bloque largo que llegaba de golpe lo dejaba "lejos" y el final quedaba
  // cortado bajo el campo.
  const stick = useRef(true);
  useEffect(() => {
    const box = scroller.current;
    if (box && stick.current) box.scrollTop = box.scrollHeight;
  }, [messages, activity, error]);

  // Con el contexto elegido se habilita el campo: el foco va ahí para escribir
  // sin otro clic. (Antes de eso el textarea está deshabilitado y no lo toma.)
  useEffect(() => {
    if (scope) field.current?.focus();
  }, [scope]);

  // Al abrir, la conversación retomada arranca desde el último mensaje.
  useEffect(() => {
    const box = scroller.current;
    if (box) box.scrollTop = box.scrollHeight;
    field.current?.focus();
  }, []);

  function send(question: string) {
    if (!question.trim() || busy || needsScope) return;
    setInput("");
    setThreads(null);
    // Al preguntar, se sigue la respuesta aunque antes se haya subido a leer.
    stick.current = true;
    agent.send(question);
  }

  function reset() {
    agent.reset();
    setPickedClient(askClient ? undefined : null);
    setPickedMonth(null);
    setThreads(null);
    field.current?.focus();
  }

  async function loadThread(id: string, threadTitle: string) {
    setThreads(null);
    stick.current = true;
    await agent.loadThread(id, threadTitle);
  }

  async function toggleHistory() {
    if (threads) return setThreads(null);
    const res = await fetch("/api/agente");
    const body = await res.json().catch(() => null);
    setThreads(body?.threads ?? []);
  }

  async function removeThread(id: string) {
    await fetch(`/api/agente?hilo=${id}`, { method: "DELETE" });
    setThreads((prev) => (prev ?? []).filter((t) => t.id !== id));
    if (id === threadId) reset();
  }

  return (
    <div className={`agent-conv ${variant}`}>
      <header className="agent-head">
        {variant === "panel" ? (
          <div className="agent-title">
            <Icon name="sparkles" size={16} />
            <h3>Agente Q</h3>
          </div>
        ) : (
          // En grande el título ya lo da la Topbar, así que acá va de qué se está
          // hablando: sin esto la cabecera queda con los botones flotando solos.
          <p className="agent-crumb">{title ?? "Nueva consulta"}</p>
        )}
        <div className="agent-actions">
          {variant === "panel" && (
            <Link
              href={threadId ? `/agente?hilo=${threadId}` : "/agente"}
              onClick={onClose}
              title="Abrir en pantalla completa"
              aria-label="Abrir en pantalla completa"
            >
              <Icon name="expand" size={16} />
            </Link>
          )}
          <button type="button" onClick={toggleHistory} title="Conversaciones anteriores">
            <Icon name="clock" size={16} />
          </button>
          <button type="button" onClick={reset} title="Nueva consulta" disabled={!messages.length && !threadId}>
            <Icon name="plus" size={16} />
          </button>
          {variant === "panel" && onClose && (
            <button type="button" onClick={onClose} title="Cerrar" aria-label="Cerrar Agente Q">
              <Icon name="close" size={16} />
            </button>
          )}
        </div>
      </header>

      {/* Ya empezada la conversación, de qué se está hablando. Para cambiarlo,
          una consulta nueva. */}
      {scope && messages.length > 0 && (
        <div className="agent-scope-bar">
          <span>{scope.client?.name ?? "Todos los clientes"}</span>
          <span>{scope.label}</span>
        </div>
      )}

      {threads && (
        <div className="agent-threads">
          {threads.length ? (
            threads.map((t) => (
              <div className="agent-thread" key={t.id}>
                <button type="button" onClick={() => loadThread(t.id, t.title)}>
                  <span>{t.title}</span>
                  <small>{dateLabel(t.updated_at)}</small>
                </button>
                <button type="button" className="agent-thread-del" onClick={() => removeThread(t.id)} title="Borrar">
                  <Icon name="close" size={13} />
                </button>
              </div>
            ))
          ) : (
            <p className="muted">Todavía no hay conversaciones guardadas.</p>
          )}
        </div>
      )}

      <div
        className="agent-log"
        ref={scroller}
        onScroll={(e) => {
          const box = e.currentTarget;
          stick.current = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
        }}
      >
        <div className="agent-log-inner">
          {!messages.length ? (
            variant === "page" ? (
              // A pantalla completa el estado vacío es la pantalla entera: sin una
              // portada queda un panel enorme con una línea de texto arriba.
              <div className="agent-hero">
                <Image src="/Agente.png" alt="" width={72} height={72} priority />
                <h2>¿Qué querés saber, {userName.split(" ")[0]}?</h2>
                <p>Leo los clientes, el CRM y Meta del estudio, en vivo. Elegí de qué querés hablar y preguntame con tus palabras.</p>
                {scope ? (
                  <>
                    <ScopeSummary scope={scope} onChange={changeScope} />
                    <div className="agent-cards">
                      {suggestions.map((s) => (
                        <button type="button" key={s} onClick={() => send(s)}>
                          <span>{s}</span>
                          <Icon name="chevron" size={15} strokeWidth={2} />
                        </button>
                      ))}
                    </div>
                  </>
                ) : (
                  <ScopePicker options={options} client={pickedClient} month={pickedMonth} onPick={pick} />
                )}
              </div>
            ) : (
              <div className="agent-empty">
                <p>Hola {userName.split(" ")[0]}. Elegí de qué querés hablar y preguntame lo que necesites.</p>
                {scope ? (
                  <>
                    <ScopeSummary scope={scope} onChange={changeScope} />
                    <div className="agent-chips">
                      {suggestions.map((s) => (
                        <button type="button" key={s} onClick={() => send(s)}>
                          {s}
                        </button>
                      ))}
                    </div>
                  </>
                ) : (
                  <ScopePicker options={options} client={pickedClient} month={pickedMonth} onPick={pick} />
                )}
              </div>
            )
          ) : (
            messages.map((m, i) => (
              <div className={`agent-msg ${m.role}`} key={i}>
                {/* En grande las respuestas son largas: el isotipo a la izquierda
                    les da un ancla y separa un turno del siguiente. */}
                {variant === "page" && m.role === "assistant" && (
                  <Image className="agent-ava" src="/Agente.png" alt="" width={30} height={30} />
                )}
                <div className="agent-body">
                  {m.tools.length > 0 && (
                    <div className="agent-steps">
                      {m.tools.map((t, j) => (
                        <span key={j}>{TOOL_LABELS[t.name] ?? t.name}</span>
                      ))}
                    </div>
                  )}
                  {m.content ? <RichText>{m.content}</RichText> : null}
                </div>
              </div>
            ))
          )}

          {activity && (
            <div className="agent-activity">
              <Busy brand>{activity}</Busy>
            </div>
          )}
          {error && <p className="agent-error">{error}</p>}
        </div>
      </div>

      <form
        className="agent-composer"
        onSubmit={(e) => {
          e.preventDefault();
          send(input);
        }}
      >
        <div className="agent-composer-inner">
          <textarea
            ref={field}
            value={input}
            rows={1}
            placeholder={needsScope ? "Elegí cliente y período para empezar" : "Preguntá algo…"}
            disabled={needsScope}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              // Enter manda, Shift+Enter hace salto de línea.
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                send(input);
              }
            }}
          />
          <button type="submit" disabled={busy || needsScope || !input.trim()} aria-label="Enviar">
            <Icon name="send" size={17} />
          </button>
        </div>
      </form>
    </div>
  );
}

// Las dos filas de pills del arranque. Elegir las dos fija el contexto.
function ScopePicker({
  options,
  client,
  month,
  onPick,
}: {
  options: AgentOptions;
  client: AgentClient | null | undefined;
  month: string | null;
  onPick: (client: AgentClient | null | undefined, month: string | null) => void;
}) {
  return (
    <div className="agent-scope">
      {options.clients.length > 0 && (
        <div className="agent-scope-row">
          <p className="agent-scope-q">¿De qué cliente querés hablar?</p>
          <div className="agent-pills q-scroll">
            {options.clients.map((c) => (
              <button
                type="button"
                key={c.slug}
                className={client?.slug === c.slug ? "on" : undefined}
                aria-pressed={client?.slug === c.slug}
                onClick={() => onPick(c, month)}
              >
                {c.name}
              </button>
            ))}
            <button
              type="button"
              className={client === null ? "on" : undefined}
              aria-pressed={client === null}
              onClick={() => onPick(null, month)}
            >
              Todos los clientes
            </button>
          </div>
        </div>
      )}
      <div className="agent-scope-row">
        <p className="agent-scope-q">¿De qué período?</p>
        <div className="agent-pills">
          {options.periods.map((p) => (
            <button
              type="button"
              key={p.month}
              className={month === p.month ? "on" : undefined}
              aria-pressed={month === p.month}
              onClick={() => onPick(client, p.month)}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

function ScopeSummary({ scope, onChange }: { scope: AgentScope; onChange: () => void }) {
  return (
    <p className="agent-scope-sum">
      <b>{scope.client?.name ?? "Todos los clientes"}</b> · <b>{scope.label}</b>
      <button type="button" onClick={onChange}>
        Cambiar
      </button>
    </p>
  );
}
