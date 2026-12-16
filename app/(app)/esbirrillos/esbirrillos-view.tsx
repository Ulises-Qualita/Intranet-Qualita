"use client";

import { useDeferredValue, useEffect, useRef, useState } from "react";
import type { CSSProperties, Dispatch, SetStateAction } from "react";
import { ClientAvatar } from "@/components/client-avatar";
import { Icon } from "@/components/icons";
import { ESBIRROS, type Esbirro } from "./esbirros";
import { Robot, tint } from "./robot";

// Cartel "en desarrollo" con el contenido oscurecido debajo y sin interacción.
// Sacarlo (false) cuando los esbirros tengan lógica.
const IN_DEVELOPMENT = true;

export type EsbClient = {
  id: string;
  name: string;
  initials: string;
  logoUrl: string | null;
};

type Msg = { id: number; from: "bot" | "me"; text: string; chips?: string[] };
// Una conversación por esbirro: al cambiar de esbirro y volver, sigue donde estaba.
type Thread = { msgs: Msg[]; typing: boolean };

const fold = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export function EsbirrillosView({ clients }: { clients: EsbClient[] }) {
  // Arranca en el de WEB (el del ejemplo del pedido), si está.
  const [at, setAt] = useState(() =>
    Math.max(
      0,
      ESBIRROS.findIndex((e) => e.key === "web"),
    ),
  );
  const [clientId, setClientId] = useState<string | null>(null);
  const [room, setRoom] = useState<{ key: string; clientId: string } | null>(
    null,
  );

  const client =
    clients.find((c) => c.id === (room?.clientId ?? clientId)) ?? null;
  const esb = room
    ? (ESBIRROS.find((e) => e.key === room.key) ?? ESBIRROS[at])
    : ESBIRROS[at];

  return (
    <section className="view esb-view">
      <div
        className={`esb${room ? " in-room" : ""}${IN_DEVELOPMENT ? " wip" : ""}`}
        inert={IN_DEVELOPMENT}
        aria-hidden={IN_DEVELOPMENT || undefined}
        style={
          {
            "--esb-tint": tint(esb.color, 0.16),
            "--esb-c": esb.color,
          } as CSSProperties
        }
      >
        {room && client ? (
          <Room
            key={client.id}
            esb={esb}
            client={client}
            onSwitch={(key) => setRoom({ key, clientId: client.id })}
            onBack={() => {
              setAt(ESBIRROS.findIndex((e) => e.key === esb.key));
              setRoom(null);
            }}
          />
        ) : (
          <Stage
            at={at}
            setAt={setAt}
            clients={clients}
            clientId={clientId}
            setClientId={setClientId}
            onStart={() => clientId && setRoom({ key: esb.key, clientId })}
          />
        )}
      </div>

      {IN_DEVELOPMENT && (
        <div
          className="esb-wip"
          role="dialog"
          aria-modal="false"
          aria-labelledby="esb-wip-title"
        >
          <div className="esb-wip-card">
            <span className="esb-wip-ico">
              <Icon name="robot" size={28} />
            </span>
            <h2 id="esb-wip-title">Los esbirrillos todavía están en desarrollo</h2>
            <p>
              Pronto vas a poder pedirle tareas a un especialista de cada área,
              con el criterio de su cerebro.
            </p>
          </div>
        </div>
      )}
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
    if (IN_DEVELOPMENT) return; // con el cartel, el carrusel no se mueve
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

const TYPING_MS = 750;
const TALK_MS = 1100;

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
  // Al entrar, el esbirro ya está escribiendo el saludo (lo manda el efecto de abajo).
  const [threads, setThreads] = useState<Record<string, Thread>>(() => ({
    [esb.key]: { msgs: [], typing: true },
  }));
  const [talking, setTalking] = useState<number | null>(null);
  const [draft, setDraft] = useState("");
  const nextId = useRef(1);
  const timers = useRef<number[]>([]);
  const log = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const thread = threads[esb.key];

  const later = (fn: () => void, ms: number) => {
    timers.current.push(window.setTimeout(fn, ms));
  };

  const patch = (key: string, fn: (t: Thread) => Thread) =>
    setThreads((all) => ({
      ...all,
      [key]: fn(all[key] ?? { msgs: [], typing: false }),
    }));

  // El esbirro "escribe" un momento y responde, moviendo la boca al hablar.
  const reply = (key: string, text: string, chips?: string[]) =>
    later(() => {
      const id = nextId.current++;
      patch(key, (t) => ({
        typing: false,
        msgs: [...t.msgs, { id, from: "bot", text, chips }],
      }));
      setTalking(id);
      later(() => setTalking((x) => (x === id ? null : x)), TALK_MS);
    }, TYPING_MS);
  const say = (key: string, text: string, chips?: string[]) => {
    patch(key, (t) => ({ ...t, typing: true }));
    reply(key, text, chips);
  };
  const greeting = (e: Esbirro) =>
    `¡Hola! Soy **${e.nick}**, el ${e.agent}. Ya tengo el contexto de **${client.name}** y trabajo con el criterio del Cerebro de ${e.area}. ¿Qué hacemos?`;

  // Saluda el esbirro con el que se entró; los demás, al cambiar a ellos (pick).
  useEffect(() => {
    const pending = timers.current;
    reply(esb.key, greeting(esb), esb.does);
    return () => pending.forEach(clearTimeout);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- solo al entrar
  }, []);

  const pick = (key: string) => {
    const e = ESBIRROS.find((x) => x.key === key);
    if (e && !threads[key]) say(key, greeting(e), e.does);
    onSwitch(key);
  };

  useEffect(() => {
    const box = log.current;
    if (box) box.scrollTop = box.scrollHeight;
  }, [thread]);

  useEffect(() => {
    input.current?.focus();
  }, [esb.key]);

  const send = (text: string) => {
    const t = text.trim();
    if (!t || thread?.typing) return;
    const id = nextId.current++;
    // Las sugerencias se usan una vez: se sacan del mensaje que las ofrecía.
    patch(esb.key, (th) => ({
      ...th,
      msgs: [
        ...th.msgs.map((m) => (m.chips ? { ...m, chips: undefined } : m)),
        { id, from: "me", text: t },
      ],
    }));
    setDraft("");
    say(
      esb.key,
      `Todavía no puedo hacerlo: los esbirrillos están en desarrollo. Pronto voy a trabajar con el Cerebro de ${esb.area} y las herramientas de ${client.name}.`,
    );
  };

  return (
    <div className="esb-room">
      <div className="esb-chat">
        <header className="esb-head">
          <span
            className="esb-mini"
            style={{ background: tint(esb.color, 0.16) }}
          >
            <Robot esbirro={esb} talk={!!thread?.typing || talking !== null} />
          </span>
          <div className="esb-head-txt">
            <h2>
              {esb.nick} <span>· {esb.agent}</span>
            </h2>
            <small>
              <i className="esb-live" /> Cerebro de {esb.area} · {client.name}
            </small>
          </div>
          <button type="button" className="esb-back" onClick={onBack}>
            <Icon name="chevron" size={15} />
            Volver
          </button>
        </header>

        <div className="esb-log q-scroll" ref={log} aria-live="polite">
          {thread?.msgs.map((m) =>
            m.from === "me" ? (
              <div key={m.id} className="esb-msg me">
                <div className="esb-bubble">{m.text}</div>
              </div>
            ) : (
              <div key={m.id} className="esb-msg">
                <span
                  className="esb-mini sm"
                  style={{ background: tint(esb.color, 0.16) }}
                >
                  <Robot esbirro={esb} talk={talking === m.id} />
                </span>
                <div className="esb-msg-body">
                  <div className="esb-bubble">
                    <Bold text={m.text} />
                  </div>
                  {m.chips && (
                    <div className="esb-chips">
                      {m.chips.map((c) => (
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
          {thread?.typing && (
            <div className="esb-msg">
              <span
                className="esb-mini sm"
                style={{ background: tint(esb.color, 0.16) }}
              >
                <Robot esbirro={esb} />
              </span>
              <div
                className="esb-bubble esb-typing"
                aria-label={`${esb.nick} está escribiendo`}
              >
                <i />
                <i />
                <i />
              </div>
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
          <button
            type="submit"
            aria-label="Enviar"
            disabled={!draft.trim() || !!thread?.typing}
          >
            <Icon name="send" size={17} />
          </button>
        </form>
      </div>

      <aside className="esb-team" aria-label="Cambiar de esbirro">
        <span className="esb-lbl">Cambiar de esbirro</span>
        <div className="esb-tiles">
          {ESBIRROS.filter((e) => e.key !== esb.key).map((e) => (
            <button
              type="button"
              key={e.key}
              className="esb-tile"
              style={{ "--tile": tint(e.color, 0.14) } as CSSProperties}
              onClick={() => pick(e.key)}
            >
              <span className="esb-tile-bot">
                <Robot esbirro={e} />
              </span>
              <span className="esb-tile-txt">
                <b>{e.nick}</b>
                <small>{e.agent}</small>
              </span>
              {threads[e.key] && (
                <i className="esb-tile-dot" title="Ya charlaron" />
              )}
            </button>
          ))}
        </div>
      </aside>
    </div>
  );
}

// Solo **negrita**: los mensajes los arma la interfaz, no un modelo.
function Bold({ text }: { text: string }) {
  return text
    .split(/\*\*(.+?)\*\*/g)
    .map((part, i) => (i % 2 ? <b key={i}>{part}</b> : part));
}
