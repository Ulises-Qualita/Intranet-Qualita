"use client";

import { useCallback, useDeferredValue, useEffect, useRef, useState } from "react";
import type { CSSProperties, Dispatch, SetStateAction } from "react";
import { useSearchParams } from "next/navigation";
import { ActionButton, ConfirmDialog } from "@/components/actions";
import { RichText } from "@/components/agent/rich-text";
import { ClientAvatar } from "@/components/client-avatar";
import { Icon } from "@/components/icons";
import { Busy, Loading } from "@/components/loader";
import { NavLink } from "@/components/nav-link";
import { connectionTool, INTRANET_SOURCES, type EsbirroAction, type EsbirroEvent, type EsbirroMessage, type EsbirroToolbox, type EsbirroWork, type MemoryFile } from "@/lib/esbirros-shared";
import { htmlToText, reviewFields, type ReviewField } from "@/lib/esbirros/review";
import { ToolLogo } from "./conexiones/tool-logo";
import { ESBIRROS, type Esbirro } from "./esbirros";
import { Robot, tint } from "./robot";

export type EsbClient = {
  id: string;
  slug: string;
  name: string;
  initials: string;
  logoUrl: string | null;
};

// Lo que va en el chat: mensajes y, entre ellos, los cambios para aprobar.
type Item =
  | { id: string; kind: "msg"; from: "bot" | "me"; text: string; chips?: string[]; greeting?: boolean }
  | { id: string; kind: "action"; action: EsbirroAction };

// again: el último pedido quedó sin respuesta (retry) o a medias (resume).
// Una charla por esbirro: al cambiar de esbirro y volver, sigue donde estaba.
type Thread = { threadId: string | null; items: Item[]; loading: boolean; busy: boolean; activity: string | null; error: string | null; again: "retry" | "resume" | null };

const fold = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

const placeUrl = (cliente: string, esbirro?: string) => `/esbirrillos?${new URLSearchParams({ cliente, ...(esbirro ? { esbirro } : {}) })}`;

export function EsbirrillosView({ clients }: { clients: EsbClient[] }) {
  // Con quién y sobre qué cliente se trabaja va en la URL (?cliente=&esbirro=): así
  // la solapa Conexiones abre en ese cliente y al volver sigue la misma charla.
  // Con la history API: Next actualiza useSearchParams sin volver a pedir la página.
  const params = useSearchParams();
  const client = clients.find((c) => c.slug === params.get("cliente")) ?? null;
  const active = client ? (ESBIRROS.find((e) => e.key === params.get("esbirro")) ?? null) : null;
  // Arranca en el de WEB (el del ejemplo del pedido), si está.
  const [at, setAt] = useState(() =>
    Math.max(
      0,
      ESBIRROS.findIndex((e) => e.key === (active?.key ?? "web")),
    ),
  );
  const esb = active ?? ESBIRROS[at];

  return (
    <section className="view esb-view">
      <div
        className={`esb${active ? " in-room" : ""}`}
        style={
          {
            "--esb-tint": tint(esb.color, 0.16),
            "--esb-c": esb.color,
          } as CSSProperties
        }
      >
        {active && client ? (
          <Room
            key={client.id}
            esb={esb}
            client={client}
            onSwitch={(key) => window.history.replaceState(null, "", placeUrl(client.slug, key))}
            onBack={() => {
              setAt(ESBIRROS.findIndex((e) => e.key === esb.key));
              window.history.replaceState(null, "", placeUrl(client.slug));
            }}
          />
        ) : (
          <Stage
            at={at}
            setAt={setAt}
            clients={clients}
            clientId={client?.id ?? null}
            setClientId={(id) => {
              const slug = clients.find((c) => c.id === id)?.slug;
              if (slug) window.history.replaceState(null, "", placeUrl(slug));
            }}
            onStart={() => client && window.history.pushState(null, "", placeUrl(client.slug, esb.key))}
          />
        )}
      </div>
    </section>
  );
}

// ---------- Carrusel: elegir esbirro y cliente ----------

function Stage({
  at,
  setAt,
  clients,
  clientId,
  setClientId,
  onStart,
}: {
  at: number;
  setAt: Dispatch<SetStateAction<number>>;
  clients: EsbClient[];
  clientId: string | null;
  setClientId: (id: string) => void;
  onStart: () => void;
}) {
  const n = ESBIRROS.length;
  const esb = ESBIRROS[at];
  const go = (i: number) => setAt((i + n) % n);
  const picked = clients.find((c) => c.id === clientId) ?? null;

  // Flechas del teclado, salvo escribiendo en el buscador.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t?.closest("input, textarea, [contenteditable]")) return;
      if (e.key === "ArrowLeft") setAt((i) => (i - 1 + n) % n);
      if (e.key === "ArrowRight") setAt((i) => (i + 1) % n);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [n, setAt]);

  const picker = (
    <ClientPicker
      clients={clients}
      clientId={clientId}
      setClientId={setClientId}
    />
  );
  const start = (
    <button
      type="button"
      className="esb-go"
      disabled={!picked}
      onClick={onStart}
    >
      {picked ? (
        <>
          Empezar con {esb.nick} en {picked.name}{" "}
          <Icon name="chevron" size={16} />
        </>
      ) : (
        "Elegí un cliente para empezar"
      )}
    </button>
  );
  return (
    <div className="esb-stage">
      <div className="esb-track">
        <button
          type="button"
          className="esb-arrow prev"
          aria-label="Anterior"
          onClick={() => go(at - 1)}
        >
          <Icon name="chevron" size={20} />
        </button>
        {ESBIRROS.map((e, i) => {
          let off = i - at;
          if (off > n / 2) off -= n;
          if (off < -n / 2) off += n;
          const abs = Math.abs(off);
          return (
            <button
              type="button"
              key={e.key}
              className={`esb-slot${abs === 0 ? " center" : ""}`}
              aria-label={`${e.agent} (${e.nick})`}
              aria-current={abs === 0 || undefined}
              tabIndex={abs === 0 ? -1 : 0}
              onClick={() => go(i)}
              style={
                {
                  "--slot": tint(e.color, 0.14),
                  "--slot-ring": tint(e.color, 0.28),
                  transform: `translateX(calc(${off} * var(--esb-step))) scale(${1 - abs * 0.3})`,
                  opacity: abs > 2 ? 0 : 1 - abs * 0.42,
                  filter: abs ? "saturate(.45)" : undefined,
                  zIndex: 10 - abs,
                  pointerEvents: abs > 2 ? "none" : undefined,
                  animationDelay: `${i * -0.45}s`,
                } as CSSProperties
              }
            >
              <span className="esb-slot-bot">
                <Robot esbirro={e} />
              </span>
            </button>
          );
        })}
        <button
          type="button"
          className="esb-arrow next"
          aria-label="Siguiente"
          onClick={() => go(at + 1)}
        >
          <Icon name="chevron" size={20} />
        </button>
      </div>

      <div className="esb-dots" aria-hidden="true">
        {ESBIRROS.map((e, i) => (
          <i key={e.key} className={i === at ? "on" : undefined} />
        ))}
      </div>

      {/* Ficha: quién es, a la izquierda, y con qué cliente, a la derecha. */}
      <div className="esb-sheet">
        <div className="esb-sheet-who">
          <span className="esb-kicker">Cerebro de {esb.area}</span>
          <h2>
            {esb.nick} <small>{esb.agent}</small>
          </h2>
          <p>{esb.description}</p>
          <span className="esb-lbl">Puede ayudarte por ejemplo con</span>
          <ul className="esb-can">
            {esb.does.map((d) => (
              <li key={d}>
                <Icon name="check" size={14} />
                {d}
              </li>
            ))}
          </ul>
        </div>
        <div className="esb-sheet-pick">
          <span className="esb-lbl">¿Con qué cliente trabajamos?</span>
          {picker}
          {start}
        </div>
      </div>
    </div>
  );
}

// Clientes en grilla pareja, con buscador si son muchos.
function ClientPicker({
  clients,
  clientId,
  setClientId,
}: {
  clients: EsbClient[];
  clientId: string | null;
  setClientId: (id: string) => void;
}) {
  const [query, setQuery] = useState("");
  const q = fold(useDeferredValue(query).trim());
  const shown = q ? clients.filter((c) => fold(c.name).includes(q)) : clients;
  if (!clients.length)
    return <span className="esb-none">No tenés clientes asignados.</span>;
  return (
    <div className="esb-picker">
      {clients.length > 8 && (
        <label className="esb-search">
          <Icon name="search" size={15} />
          <input
            type="search"
            placeholder="Buscar cliente"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
      )}
      <div className="esb-clients">
        {shown.map((c) => (
          <button
            type="button"
            key={c.id}
            className={`esb-client${c.id === clientId ? " on" : ""}`}
            aria-pressed={c.id === clientId}
            onClick={() => setClientId(c.id)}
          >
            <ClientAvatar client={c} />
            <span>{c.name}</span>
          </button>
        ))}
        {!shown.length && <span className="esb-none">Sin resultados</span>}
      </div>
    </div>
  );
}

// ---------- Chat con el esbirro, con el resto del equipo al costado ----------

const TALK_MS = 1100;

const emptyThread = (): Thread => ({ threadId: null, items: [], loading: true, busy: false, activity: null, error: null, again: null });

// La respuesta en curso, al volver a entrar mientras trabaja.
const WORK_ID = "b-work";
const STILL = "Sigue trabajando";
const POLL_MS = 5000;

// Las aprobaciones se guardan como turno del usuario para que el esbirro se entere;
// en el chat ya las cuenta su tarjeta.
const isNote = (m: EsbirroMessage) => m.role === "user" && /^\[(Aprobé|Rechacé) el cambio/.test(m.content);

// Qué está haciendo, en palabras de la intranet (nunca el nombre de la tool).
function activityOf(name: string) {
  if (name === "memory") return "Revisando su memoria";
  if (name === "leer_skill") return "Leyendo la biblioteca";
  if (name.startsWith("wp_")) return "Mirando el WordPress";
  if (name.startsWith("mcp_")) return "Usando una conexión";
  return INTRANET_SOURCES[name] ? `Consultando ${INTRANET_SOURCES[name]}` : "Consultando la intranet";
}

const greetingOf = (e: Esbirro, client: EsbClient): Item => ({
  id: `hola-${e.key}`,
  kind: "msg",
  from: "bot",
  greeting: true,
  text: `¡Hola! Soy **${e.nick}**, el ${e.agent}. Trabajo sobre **${client.name}** con el criterio del Cerebro de ${e.area}, la biblioteca de mi área y lo que recuerdo de este cliente. ¿Qué hacemos?`,
  chips: e.does,
});

// Mensajes y acciones guardados, en el orden en que pasaron.
function itemsFrom(messages: EsbirroMessage[], actions: EsbirroAction[]): Item[] {
  const rows = [
    ...messages.filter((m) => !isNote(m)).map((m, i) => ({ at: m.createdAt, item: { id: `m${i}`, kind: "msg" as const, from: m.role === "user" ? ("me" as const) : ("bot" as const), text: m.content } })),
    ...actions.map((a) => ({ at: a.createdAt, item: { id: a.id, kind: "action" as const, action: a } })),
  ];
  return rows.sort((a, b) => a.at.localeCompare(b.at)).map((r) => r.item);
}

function Room({
  esb,
  client,
  onSwitch,
  onBack,
}: {
  esb: Esbirro;
  client: EsbClient;
  onSwitch: (key: string) => void;
  onBack: () => void;
}) {
  const [threads, setThreads] = useState<Record<string, Thread>>({});
  const [talking, setTalking] = useState(false);
  const [draft, setDraft] = useState("");
  const [memoryOpen, setMemoryOpen] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);
  const log = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const sending = useRef<Record<string, boolean>>({});
  const nextId = useRef(1);
  // El trabajo sigue en el server aunque se salga del chat; acá se deja de mirar.
  const alive = useRef(true);
  const loadRef = useRef<(key: string, quiet?: boolean) => Promise<void>>(async () => {});
  const runRef = useRef<(key: string, botId: string, threadId: string | null, first: Record<string, unknown>) => Promise<void>>(async () => {});
  // Si se subió a leer, un texto nuevo no baja la charla.
  const stick = useRef(true);
  const thread = threads[esb.key];

  const patch = useCallback(
    (key: string, fn: (t: Thread) => Thread) => setThreads((all) => ({ ...all, [key]: fn(all[key] ?? emptyThread()) })),
    [],
  );

  // Al entrar a un esbirro por primera vez, se trae su última charla con este cliente.
  // Si hay un pedido en curso, muestra lo que lleva y vuelve a mirar hasta que termina;
  // si quedó en pausa, lo sigue. quiet: sin pasar por "Abriendo la charla".
  const load = useCallback(
    async (key: string, quiet = false) => {
      const e = ESBIRROS.find((x) => x.key === key)!;
      if (!quiet) patch(key, () => emptyThread());
      try {
        const res = await fetch(`/api/esbirrillos?esbirro=${key}&cliente=${client.id}`);
        const body = await res.json();
        if (!res.ok) throw new Error(body?.error ?? "No se pudo abrir la charla.");
        if (!alive.current || sending.current[key]) return;
        const items = itemsFrom(body.messages ?? [], body.actions ?? []);
        const work = (body.work ?? null) as EsbirroWork | null;
        const last = items[items.length - 1];
        const unanswered = !work && last?.kind === "msg" && last.from === "me";
        if (work?.answer.trim()) items.push({ id: WORK_ID, kind: "msg", from: "bot", text: work.answer });
        const threadId: string | null = body.thread?.id ?? null;
        const active = !!work && work.status !== "old";
        patch(key, (t) => ({
          ...t,
          loading: false,
          threadId,
          items: items.length ? items : [greetingOf(e, client)],
          busy: active,
          activity: active ? STILL : null,
          error: null,
          again: unanswered ? "retry" : work?.status === "old" ? "resume" : null,
        }));
        if (work?.status === "running") window.setTimeout(() => alive.current && loadRef.current(key, true), POLL_MS);
        if (work?.status === "paused") runRef.current(key, WORK_ID, threadId, { resume: true });
      } catch (err) {
        if (!alive.current || sending.current[key]) return;
        // Un corte de red mientras se espera no borra la charla: se vuelve a mirar.
        if (quiet) {
          window.setTimeout(() => alive.current && loadRef.current(key, true), POLL_MS * 2);
          return;
        }
        patch(key, (t) => ({ ...t, loading: false, items: [greetingOf(e, client)], error: err instanceof Error ? err.message : "No se pudo abrir la charla." }));
      }
    },
    [client, patch],
  );

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  useEffect(() => {
    if (!threads[esb.key]) load(esb.key);
    input.current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- solo al cambiar de esbirro
  }, [esb.key]);

  useEffect(() => {
    const box = log.current;
    if (box && stick.current) box.scrollTop = box.scrollHeight;
  }, [thread]);

  const pick = (key: string) => {
    stick.current = true;
    if (!threads[key]) load(key);
    onSwitch(key);
  };

  const fresh = () => {
    if (thread?.busy) return;
    patch(esb.key, () => ({ ...emptyThread(), loading: false, items: [greetingOf(esb, client)] }));
  };

  async function send(text: string) {
    const t = text.trim();
    const key = esb.key;
    if (!t || sending.current[key] || !thread || thread.loading || thread.busy) return;
    stick.current = true;
    patch(key, (th) => ({
      ...th,
      again: null,
      // Las sugerencias se usan una vez: se sacan del mensaje que las ofrecía.
      items: [
        ...th.items.map((i) => (i.kind === "msg" && i.chips ? { ...i, chips: undefined } : i)),
        { id: `u${nextId.current++}`, kind: "msg", from: "me", text: t },
      ],
    }));
    setDraft("");
    await run(key, `b${nextId.current++}`, thread.threadId, { message: t });
  }

  // El último pedido otra vez, o seguir el que quedó a medias.
  function again(kind: "retry" | "resume") {
    if (sending.current[esb.key] || !thread) return;
    stick.current = true;
    run(esb.key, kind === "resume" ? WORK_ID : `b${nextId.current++}`, thread.threadId, { [kind]: true });
  }

  async function run(key: string, botId: string, initialThread: string | null, first: Record<string, unknown>) {
    if (sending.current[key]) return;
    sending.current[key] = true;
    patch(key, (th) => ({ ...th, busy: true, error: null, again: null, activity: first.resume ? STILL : null }));

    // Reemplaza la respuesta por lo que quedó firme al pasar a otra pasada.
    const setText = (text: string) =>
      patch(key, (th) => ({
        ...th,
        activity: STILL,
        items: text.trim() ? th.items.map((i) => (i.id === botId && i.kind === "msg" ? { ...i, text } : i)) : th.items.filter((i) => i.id !== botId),
      }));

    const addText = (chunk: string) =>
      patch(key, (th) => {
        const has = th.items.some((i) => i.id === botId);
        return {
          ...th,
          activity: null,
          items: has
            ? th.items.map((i) => (i.id === botId && i.kind === "msg" ? { ...i, text: i.text + chunk } : i))
            : [...th.items, { id: botId, kind: "msg", from: "bot", text: chunk }],
        };
      });

    let finished = false;
    let more = false;
    // Otra llamada ya lo está haciendo: se mira cómo viene en vez de dar error.
    let watch = false;
    let threadId = initialThread;
    try {
      // Un pedido largo sigue en varias pasadas: cada "continue" pide la próxima.
      do {
        const res = await fetch("/api/esbirrillos", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ esbirro: key, clientId: client.id, threadId, ...(more ? { resume: true } : first) }),
        });
        more = false;
        if (!res.ok || !res.body) {
          const body = await res.json().catch(() => null);
          if (body?.busy && !first.message) {
            watch = true;
            return;
          }
          throw new Error(body?.error ?? "No se pudo hablar con el esbirro.");
        }
        setTalking(true);
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        const handle = (chunk: string) => {
          const line = chunk.split("\n").find((l) => l.startsWith("data: "));
          if (!line) return;
          let event: EsbirroEvent;
          try {
            event = JSON.parse(line.slice(6));
          } catch {
            return;
          }
          if (event.type === "done" || event.type === "error") finished = true;
          if (event.type === "continue") {
            more = true;
            setText(event.text);
          }
          if (event.type === "thread") {
            threadId = event.id;
            patch(key, (th) => ({ ...th, threadId: event.id }));
          }
          if (event.type === "tool") patch(key, (th) => ({ ...th, activity: activityOf(event.name) }));
          if (event.type === "text") addText(event.text);
          if (event.type === "action") patch(key, (th) => ({ ...th, items: [...th.items, { id: event.action.id, kind: "action", action: event.action }] }));
          if (event.type === "error") patch(key, (th) => ({ ...th, error: event.message }));
        };
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, "\n");
          const chunks = buffer.split("\n\n");
          buffer = chunks.pop() ?? "";
          chunks.forEach(handle);
        }
        buffer += decoder.decode();
        if (buffer.trim()) handle(buffer);
      } while (more);
      // Se cortó la conexión, no necesariamente el trabajo: se mira cómo quedó.
      if (!finished) watch = true;
    } catch (err) {
      patch(key, (th) => ({ ...th, error: err instanceof Error ? err.message : "No se pudo completar el pedido." }));
    } finally {
      sending.current[key] = false;
      patch(key, (th) => ({ ...th, busy: watch, activity: watch ? STILL : null }));
      if (watch && alive.current) loadRef.current(key, true);
      window.setTimeout(() => setTalking(false), TALK_MS);
    }
  }

  useEffect(() => {
    loadRef.current = load;
    runRef.current = run;
  });

  const decided = (a: EsbirroAction) =>
    patch(esb.key, (th) => ({ ...th, items: th.items.map((i) => (i.kind === "action" && i.action.id === a.id ? { ...i, action: a } : i)) }));

  // "Escribiendo" mientras no llegó texto de esta respuesta; si ya llegó y está usando una herramienta, qué hace.
  const lastItem = thread?.items[thread.items.length - 1];
  const streaming = lastItem?.kind === "msg" && lastItem.from === "bot" && lastItem.id.startsWith("b");
  const typing = !!thread?.busy && (!streaming || !!thread.activity);

  return (
    <div className="esb-room">
      <div className="esb-chat">
        <header className="esb-head">
          <span className="esb-mini" style={{ background: tint(esb.color, 0.16) }}>
            <Robot esbirro={esb} talk={!!thread?.busy || talking} />
          </span>
          <div className="esb-head-txt">
            <h2>
              {esb.nick} <span>· {esb.agent}</span>
            </h2>
            <small>
              <i className="esb-live" /> Cerebro de {esb.area} · {client.name}
            </small>
          </div>
          <div className="esb-head-acts">
            <ActionButton icon="bolt" onClick={() => setToolsOpen(true)}>
              Herramientas
            </ActionButton>
            <ActionButton icon="archive" onClick={() => setMemoryOpen(true)}>
              Memoria
            </ActionButton>
            <ActionButton icon="plus" onClick={fresh} disabled={!!thread?.busy}>
              Nueva charla
            </ActionButton>
            <button type="button" className="esb-back" onClick={onBack}>
              <Icon name="chevron" size={15} />
              Volver
            </button>
          </div>
        </header>

        <div
          className="esb-log q-scroll"
          ref={log}
          aria-live="polite"
          onScroll={(e) => {
            const box = e.currentTarget;
            stick.current = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
          }}
        >
          {thread?.loading && <Loading rows={3}>Abriendo la charla</Loading>}
          {thread?.items.map((item) =>
            item.kind === "action" ? (
              <ActionCard key={item.id} action={item.action} esb={esb} onDecided={decided} />
            ) : item.from === "me" ? (
              <div key={item.id} className="esb-msg me">
                <div className="esb-bubble">{item.text}</div>
              </div>
            ) : (
              <div key={item.id} className="esb-msg">
                <span className="esb-mini sm" style={{ background: tint(esb.color, 0.16) }}>
                  <Robot esbirro={esb} />
                </span>
                <div className="esb-msg-body">
                  <div className="esb-bubble esb-rich">
                    <RichText>{item.text}</RichText>
                  </div>
                  {item.chips && (
                    <div className="esb-chips">
                      {item.chips.map((c) => (
                        <button type="button" key={c} onClick={() => send(c)}>
                          {c}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ),
          )}
          {typing && (
            <div className="esb-msg">
              <span className="esb-mini sm" style={{ background: tint(esb.color, 0.16) }}>
                <Robot esbirro={esb} talk />
              </span>
              {thread?.activity ? (
                <div className="esb-bubble esb-activity">
                  <Busy>{thread.activity}</Busy>
                </div>
              ) : (
                <div className="esb-bubble esb-typing" aria-label={`${esb.nick} está escribiendo`}>
                  <i />
                  <i />
                  <i />
                </div>
              )}
            </div>
          )}
          {thread?.error && <p className="form-error esb-error">{thread.error}</p>}
          {thread?.again && !thread.busy && (
            <div className="esb-again">
              <span>{thread.again === "retry" ? "Este pedido quedó sin respuesta." : "Este pedido quedó a medias."}</span>
              <ActionButton icon="refresh" onClick={() => again(thread.again!)}>
                {thread.again === "retry" ? "Volver a intentar" : "Seguir"}
              </ActionButton>
            </div>
          )}
        </div>

        <form
          className="esb-composer"
          onSubmit={(e) => {
            e.preventDefault();
            send(draft);
          }}
        >
          <textarea
            className="q-scroll"
            ref={input}
            rows={1}
            value={draft}
            placeholder={`Pedile algo a ${esb.nick}`}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                send(draft);
              }
            }}
          />
          <button type="submit" aria-label="Enviar" disabled={!draft.trim() || !!thread?.busy || !!thread?.loading}>
            <Icon name="send" size={17} />
          </button>
        </form>
      </div>

      <aside className="esb-team" aria-label="Cambiar de esbirro">
        <span className="esb-lbl">Cambiar de esbirro</span>
        <div className="esb-tiles q-scroll">
          {ESBIRROS.filter((e) => e.key !== esb.key).map((e) => (
            <button
              type="button"
              key={e.key}
              className="esb-tile"
              style={{ "--tile": tint(e.color, 0.14) } as CSSProperties}
              onClick={() => pick(e.key)}
            >
              <span className="esb-tile-bot">
                <Robot esbirro={e} talk={!!threads[e.key]?.busy} />
              </span>
              <span className="esb-tile-txt">
                <b>{e.nick}</b>
                <small>{e.agent}</small>
              </span>
              {threads[e.key] && <i className="esb-tile-dot" title="Ya charlaron" />}
            </button>
          ))}
        </div>
      </aside>

      {toolsOpen && <ToolsDialog esb={esb} client={client} onClose={() => setToolsOpen(false)} />}
      {memoryOpen && <MemoryDialog esb={esb} client={client} onClose={() => setMemoryOpen(false)} />}
    </div>
  );
}

// Un campo de lo que se va a mandar, entero. El HTML se lee como texto y se puede
// ver el código, que es lo que sale.
function ReviewValue({ field }: { field: ReviewField }) {
  const [code, setCode] = useState(false);
  return (
    <div className="esb-review-field">
      <dt>
        {field.label}
        {field.html && (
          <button type="button" aria-pressed={code} onClick={() => setCode(!code)}>
            {code ? "Ver texto" : "Ver código"}
          </button>
        )}
      </dt>
      <dd className={`q-scroll${code ? " code" : ""}`} tabIndex={0}>
        {field.html && !code ? htmlToText(field.value) || "(sin texto: mirá el código)" : field.value}
      </dd>
    </div>
  );
}

// Un cambio que el esbirro quiere hacer afuera: no pasa nada hasta que alguien lo aprueba.
function ActionCard({ action, esb, onDecided }: { action: EsbirroAction; esb: Esbirro; onDecided: (a: EsbirroAction) => void }) {
  const [pending, setPending] = useState<"si" | "no" | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function decide(approve: boolean) {
    setPending(approve ? "si" : "no");
    setError(null);
    try {
      const res = await fetch("/api/esbirrillos/acciones", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: action.id, approve }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw new Error(body?.error ?? "No se pudo resolver.");
      onDecided(body.action);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo resolver.");
    } finally {
      setPending(null);
    }
  }

  const label = { pendiente: "Para aprobar", hecha: "Aplicado", rechazada: "Rechazado", fallida: "Falló" }[action.status];
  const fields = reviewFields(action.input);
  const review = (
    <dl className="esb-review">
      {fields.map((f, i) => (
        <ReviewValue key={i} field={f} />
      ))}
    </dl>
  );
  return (
    <div className={`esb-action ${action.status}`} style={{ "--esb-c": esb.color } as CSSProperties}>
      <div className="esb-action-head">
        <Icon name={action.status === "hecha" ? "check" : action.status === "pendiente" ? "shield" : "close"} size={15} />
        <b>{label}</b>
      </div>
      <p>{action.summary}</p>
      {fields.length > 0 &&
        (action.status === "pendiente" ? (
          review
        ) : (
          <details className="esb-review-more">
            <summary>Ver lo que se {action.status === "rechazada" ? "propuso" : "mandó"}</summary>
            {review}
          </details>
        ))}
      {action.status !== "pendiente" && action.result && action.status !== "rechazada" && <small className="esb-action-result">{action.result.slice(0, 400)}</small>}
      {error && <small className="form-error">{error}</small>}
      {action.status === "pendiente" && (
        <div className="esb-action-acts">
          <ActionButton icon="check" onClick={() => decide(true)} disabled={!!pending}>
            {pending === "si" ? <Busy>Aplicando</Busy> : "Aprobar"}
          </ActionButton>
          <ActionButton icon="close" danger onClick={() => decide(false)} disabled={!!pending}>
            {pending === "no" ? <Busy>Rechazando</Busy> : "Rechazar"}
          </ActionButton>
        </div>
      )}
    </div>
  );
}

// Con qué cuenta el esbirro en este cliente: conexiones, datos de la intranet y
// biblioteca. Se mira sin salir de la charla.
function ToolsDialog({ esb, client, onClose }: { esb: Esbirro; client: EsbClient; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [box, setBox] = useState<EsbirroToolbox | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    ref.current?.showModal();
    fetch(`/api/esbirrillos/herramientas?esbirro=${esb.key}&cliente=${client.id}`)
      .then(async (res) => {
        const body = await res.json();
        if (!res.ok) throw new Error(body?.error ?? "No se pudieron leer las herramientas.");
        setBox(body);
      })
      .catch((e) => setError(e instanceof Error ? e.message : "No se pudieron leer las herramientas."));
  }, [esb.key, client.id]);

  return (
    <dialog
      ref={ref}
      className="modal"
      aria-labelledby="esb-tools-title"
      onClose={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) ref.current?.close();
      }}
    >
      <div className="modal-card modal-form esb-mem esb-box">
        <div className="modal-head">
          <h2 id="esb-tools-title">
            Herramientas de {esb.nick} en {client.name}
          </h2>
          <button type="button" className="modal-close" onClick={() => ref.current?.close()} aria-label="Cerrar">
            ×
          </button>
        </div>
        {error && <p className="form-error">{error}</p>}
        {!box && !error && <Loading rows={3}>Buscando sus herramientas</Loading>}
        {box && (
          <>
            <h3>Conexiones del cliente</h3>
            {box.connections.length ? (
              <ul className="esb-mem-list">
                {box.connections.map((c) => {
                  const ready = !!c.checkedAt && !c.checkError;
                  return (
                    <li key={c.id}>
                      <div className="esb-mem-row">
                        <ToolLogo kind={c.kind} size={34} />
                        <div className="esb-box-txt">
                          <b>{c.name}</b>
                          <small className={`esb-conn-state ${ready ? "up" : c.checkError ? "down" : "idle"}`}>
                            <i />
                            {ready ? `${connectionTool(c.kind).label} · ${c.tools.length} ${c.tools.length === 1 ? "herramienta" : "herramientas"}` : (c.checkError ?? "Sin probar: todavía no la puede usar")}
                          </small>
                        </div>
                      </div>
                      {ready && c.tools.length > 0 && (
                        <details className="esb-conn-tools">
                          <summary>
                            <Icon name="chevron" size={13} />
                            Ver qué puede hacer
                          </summary>
                          <ul className="esb-perm">
                            {c.tools.map((t) => (
                              <li key={t.name}>
                                <div>
                                  <code>{t.name}</code>
                                  {t.description && <small>{t.description}</small>}
                                </div>
                                <span className={`esb-perm-state${t.readOnly ? "" : " asks"}`}>
                                  {t.executor ? "Pide aprobación si cambia algo" : t.readOnly ? "Corre sola" : "Pide aprobación"}
                                </span>
                              </li>
                            ))}
                          </ul>
                        </details>
                      )}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="esb-conn-empty">
                {esb.nick} no tiene ninguna conexión en {client.name}.
              </p>
            )}
            {box.others.length > 0 && (
              <p className="esb-box-note">
                También hay conectado en {client.name}: {box.others.join(", ")}. Para que {esb.nick} lo use, marcalo en Conexiones.
              </p>
            )}
            <h3>Datos de la intranet</h3>
            <p className="esb-box-note">{box.sources.length ? `${box.sources.join(", ")} (si el cliente los tiene conectados).` : "Ninguno para esta área."}</p>
            <h3>Biblioteca de {esb.area}</h3>
            <p className="esb-box-note">{box.skills.length ? box.skills.join(", ") : "Todavía no tiene skills."}</p>
          </>
        )}
        <div className="modal-actions">
          <NavLink className="btn-secondary" href={`/esbirrillos/conexiones?${new URLSearchParams({ cliente: client.slug, esbirro: esb.key })}`}>
            Ir a Conexiones de {client.name}
          </NavLink>
        </div>
      </div>
    </dialog>
  );
}

// Lo que el esbirro guardó de este cliente: se ve entero y se puede borrar.
function MemoryDialog({ esb, client, onClose }: { esb: Esbirro; client: EsbClient; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [files, setFiles] = useState<MemoryFile[] | null>(null);
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const url = `/api/esbirrillos/memoria?esbirro=${esb.key}&cliente=${client.id}`;

  useEffect(() => {
    ref.current?.showModal();
    fetch(url)
      .then(async (res) => {
        const body = await res.json();
        if (!res.ok) throw new Error(body?.error ?? "No se pudo leer la memoria.");
        setFiles(body.files);
        setMissing(!!body.missing);
      })
      .catch((e) => setError(e instanceof Error ? e.message : "No se pudo leer la memoria."));
  }, [url]);

  return (
    <dialog
      ref={ref}
      className="modal"
      aria-labelledby="esb-mem-title"
      onClose={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) ref.current?.close();
      }}
    >
      <div className="modal-card modal-form esb-mem">
        <div className="modal-head">
          <h2 id="esb-mem-title">
            Lo que recuerda {esb.nick} de {client.name}
          </h2>
          <button type="button" className="modal-close" onClick={() => ref.current?.close()} aria-label="Cerrar">
            ×
          </button>
        </div>
        <p>La comparte todo el equipo que trabaja con {esb.nick} en este cliente. La escribe él solo mientras trabaja.</p>
        {error && <p className="form-error">{error}</p>}
        {missing && <p className="form-error">La memoria todavía no está habilitada: falta correr docs/sql/2026-12-18-esbirrillos.sql.</p>}
        {!files && !error && <Loading rows={3}>Leyendo la memoria</Loading>}
        {files && !files.length && !missing && <p className="esb-conn-empty">Todavía no guardó nada de este cliente.</p>}
        {files && files.length > 0 && (
          <ul className="esb-mem-list">
            {files.map((f) => (
              <li key={f.path}>
                <div className="esb-mem-row">
                  <button type="button" className="esb-mem-name" onClick={() => setOpen(open === f.path ? null : f.path)} aria-expanded={open === f.path}>
                    <Icon name="doc" size={14} />
                    {f.path.replace(/^\/memories\//, "")}
                  </button>
                  <ActionButton icon="trash" danger onClick={() => setDeleting(f.path)}>
                    Borrar
                  </ActionButton>
                </div>
                {open === f.path && <pre className="esb-mem-text q-scroll">{f.content}</pre>}
              </li>
            ))}
          </ul>
        )}
      </div>
      {deleting && (
        <ConfirmDialog
          title="Borrar de la memoria"
          confirmLabel="Borrar"
          onClose={() => setDeleting(null)}
          onConfirm={async () => {
            const res = await fetch(`${url}&ruta=${encodeURIComponent(deleting)}`, { method: "DELETE" });
            if (!res.ok) return { ok: false, error: "No se pudo borrar." };
            setFiles((prev) => prev?.filter((f) => f.path !== deleting) ?? null);
            return { ok: true, error: null };
          }}
        >
          {esb.nick} deja de recordar <b>{deleting.replace(/^\/memories\//, "")}</b> para {client.name}.
        </ConfirmDialog>
      )}
    </dialog>
  );
}
