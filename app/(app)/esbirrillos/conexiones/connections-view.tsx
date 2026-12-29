"use client";

import { useEffect, useOptimistic, useRef, useState, useTransition } from "react";
import type { CSSProperties } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ActionButton, ActionLink, ConfirmDialog } from "@/components/actions";
import { ClientAvatar } from "@/components/client-avatar";
import { Icon } from "@/components/icons";
import { Busy } from "@/components/loader";
import { syncedAt } from "@/lib/format";
import {
  CONNECTION_TOOLS,
  connectionTool,
  connectionUrl,
  connectionWays,
  ESBIRROS,
  esbirroOf,
  intranetSources,
  isConnectionKind,
  matchesTool,
  PENDING_TOOLS,
  type PendingTool,
  TOOL_CATEGORIES,
  WP_MANUAL_STEPS,
  type ConnectionAuth,
  type ConnectionKind,
  type ConnectionTool,
  type ConnectionWay,
  type EsbirroConnection,
} from "@/lib/esbirros-shared";
import { Robot, tint } from "../robot";
import { deleteConnection, detectAuth, saveConnection, setConnectionEsbirros, setToolRule, startLogin, testConnection } from "./actions";
import { ToolLogo } from "./tool-logo";

type Brain = { skill: string | null; library: number };
export type ConnClient = { id: string; slug: string; name: string; initials: string; logoUrl: string | null; internal: boolean };

// Cómo volvió del inicio de sesión (?login=, app/api/esbirrillos/conexiones/callback).
const LOGIN_NOTE: Record<string, string> = {
  revisar: "Entraste bien, pero la herramienta no respondió como esperábamos: el motivo está en su tarjeta, acá abajo.",
  cancelado: "No se conectó: cancelaste el inicio de sesión.",
  vencido: "El inicio de sesión venció o se abrió otro después. Probá de nuevo.",
  fallo: "No se pudo completar el inicio de sesión. Probá de nuevo.",
  "sql-herramientas": "Falta correr docs/sql/2026-12-28-esbirros-mas-herramientas.sql en Supabase.",
  sql: "Falta correr docs/sql/2026-12-28-esbirros-login.sql en Supabase.",
};

// Los robots que la usan, en la esquina de la tarjeta.
function SuggestedRobots({ keys }: { keys: string[] }) {
  if (!keys.length) return null;
  return (
    <span className="esb-tool-for">
      {keys.map((k) => {
        const e = esbirroOf(k);
        return e ? (
          <span key={k} className="esb-mini xs" style={{ background: tint(e.color, 0.16) }} title={e.nick}>
            <Robot esbirro={e} />
          </span>
        ) : null;
      })}
    </span>
  );
}

export function ConnectionsView({
  clients,
  client,
  connections,
  isAdmin,
  missingTable,
  needsApp,
  brains,
}: {
  clients: ConnClient[];
  client: ConnClient;
  connections: EsbirroConnection[];
  isAdmin: boolean;
  missingTable: boolean;
  // Las que esperan su app propia (ConnectionTool.app).
  needsApp: ConnectionKind[];
  brains: Record<string, Brain>;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const esbirro = params.get("esbirro");
  const loginNote = LOGIN_NOTE[params.get("login") ?? ""];
  const [switching, startSwitch] = useTransition();
  // ?conectar=herramienta (el link de "Pedírselo a otra persona") abre el formulario.
  const asked = params.get("conectar");
  const [editing, setEditing] = useState<{ kind: ConnectionKind; connection: EsbirroConnection | null; via?: PendingTool } | null>(
    isConnectionKind(asked) && !missingTable && !needsApp.includes(asked) ? { kind: asked, connection: null } : null,
  );
  // De qué herramienta volvió.
  const back = params.get("con");
  const retry = isConnectionKind(back) && ["cancelado", "vencido", "fallo"].includes(params.get("login") ?? "") ? back : null;

  return (
    <section className={`view esb-conn-view${switching ? " is-pending" : ""}`}>
      <div className="esb-conn-top">
        <ClientSwitcher
          clients={clients}
          client={client}
          busy={switching}
          onPick={(slug) => startSwitch(() => router.push(`${pathname}?cliente=${encodeURIComponent(slug)}${esbirro ? `&esbirro=${encodeURIComponent(esbirro)}` : ""}`))}
        />
        <p>
          Cada conexión es de un cliente y la usan los esbirros que marques. Leer y consultar corre solo; guardar,
          publicar o borrar se aprueba en el chat.
        </p>
      </div>

      {loginNote && (
        <div className="esb-login-note">
          <p className="form-error" role="alert">{loginNote}</p>
          {retry && (
            <ActionButton icon="refresh" onClick={() => setEditing({ kind: retry, connection: connections.find((c) => c.kind === retry) ?? null })}>
              Probar de nuevo o de otra forma
            </ActionButton>
          )}
        </div>
      )}
      {params.get("login") === "ok" && isConnectionKind(back) && (
        <p className="form-ok" role="status">
          {connectionTool(back).personal
            ? `Listo: ya conectaste tu cuenta de ${connectionTool(back).label}. Los esbirros la usan solo cuando les escribís vos.`
            : `Listo: ya conectaste ${back === "mcp" ? "la herramienta" : connectionTool(back).label} a ${client.name}. Los esbirros ya la pueden usar.`}
        </p>
      )}

      {missingTable && (
        <p className="form-error">Las conexiones todavía no están habilitadas: falta correr docs/sql/2026-12-18-esbirros-conexiones-por-cliente.sql en Supabase.</p>
      )}

      <div className="esb-conn-block">
        <h3>Conectado en {client.name}</h3>
        {connections.length ? (
          <ul className="esb-conn-list">
            {connections.map((c) => (
              <ConnectionCard key={c.id} connection={c} isAdmin={isAdmin} onEdit={() => setEditing({ kind: c.kind, connection: c })} />
            ))}
          </ul>
        ) : (
          <p className="esb-conn-empty">Este cliente todavía no tiene herramientas conectadas. Elegí una abajo.</p>
        )}
      </div>

      <Catalog connections={connections} esbirro={esbirro} needsApp={needsApp} disabled={missingTable} onPick={(kind, via) => setEditing({ kind, connection: connectionTool(kind).personal ? (connections.find((c) => c.kind === kind) ?? null) : null, via })} />

      <details className="esb-conn-block esb-conn-bases">
        <summary>
          <Icon name="chevron" size={14} />
          Lo que cada esbirro ya tiene, sin conectar nada
        </summary>
        <div className="esb-base-grid">
          {ESBIRROS.map((e) => {
            const brain = brains[e.key];
            const sources = intranetSources(e.key);
            const mine = connections.filter((c) => c.esbirros.includes(e.key));
            return (
              <div key={e.key} className="esb-base" style={{ "--esb-c": e.color } as CSSProperties}>
                <header>
                  <span className="esb-mini sm" style={{ background: tint(e.color, 0.16) }}>
                    <Robot esbirro={e} />
                  </span>
                  <div>
                    <b>{e.nick}</b>
                    <small>{e.agent}</small>
                  </div>
                </header>
                <ul>
                  <li>
                    <Icon name="sparkles" size={13} />
                    Cerebro: {brain?.skill ? `skill ${brain.skill}` : "criterios sueltos"}
                  </li>
                  <li>
                    <Icon name="archive" size={13} />
                    Biblioteca: {brain?.library ? `${brain.library} ${brain.library === 1 ? "skill" : "skills"}` : "vacía"}
                  </li>
                  <li>
                    <Icon name="grid" size={13} />
                    {sources.length ? sources.join(", ") : "Sin datos de la intranet"}
                  </li>
                  <li>
                    <Icon name="bolt" size={13} />
                    {mine.length ? mine.map((c) => c.name).join(", ") : `Sin conexiones en ${client.name}`}
                  </li>
                </ul>
              </div>
            );
          })}
        </div>
      </details>

      {editing && (
        <ConnectionDialog kind={editing.kind} connection={editing.connection} via={editing.via} client={client} onClose={() => setEditing(null)} />
      )}
    </section>
  );
}

// ---------- Catálogo ----------

function Catalog({
  connections,
  esbirro,
  needsApp,
  disabled,
  onPick,
}: {
  connections: EsbirroConnection[];
  esbirro: string | null;
  needsApp: ConnectionKind[];
  disabled: boolean;
  onPick: (kind: ConnectionKind, via?: PendingTool) => void;
}) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const filter = { query, category };
  const filtering = !!(query.trim() || category);

  const waits = (kind: ConnectionKind) => needsApp.includes(kind);
  // Sin conexión propia, pero se llega por otra herramienta (LinkedIn por Metricool).
  const linked = PENDING_TOOLS.filter((t) => t.instead && !waits(t.instead));
  const pending = [
    ...CONNECTION_TOOLS.filter((t) => waits(t.kind)).map((t) => ({ ...t, key: t.kind, why: t.app!.why })),
    ...PENDING_TOOLS.filter((t) => !linked.includes(t)),
  ];
  // Otra herramienta va aparte: es la salida cuando no está la que se busca.
  const ready = CONNECTION_TOOLS.filter((t) => t.kind !== "mcp" && !waits(t.kind));
  const listed = [...ready, ...linked, ...pending];
  // Primero las del esbirro con el que se venía trabajando.
  const mine = (t: { suggested: string[] }) => Number(t.suggested.includes(esbirro ?? ""));
  const shown = ready.filter((t) => matchesTool(t, filter)).sort((a, b) => mine(b) - mine(a));
  const shownPending = pending.filter((t) => matchesTool(t, filter));
  const shownLinked = linked.filter((t) => matchesTool(t, filter));
  const total = shown.length + shownLinked.length + shownPending.length;
  // Cuántas hay en cada tema con lo demás que esté elegido.
  const count = (key: string) => listed.filter((t) => matchesTool(t, { ...filter, category: key })).length;
  const other = connectionTool("mcp");

  function clear() {
    setQuery("");
    setCategory("");
  }

  return (
    <div className="esb-conn-block">
      <h3>Conectar una herramienta</h3>
      <div className="esb-cat-bar">
        <label className="dv-search">
          <Icon name="search" size={15} />
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Buscar: mail, reuniones, Notion" aria-label="Buscar una herramienta" />
        </label>
      </div>
      <div className="esb-cats" role="group" aria-label="Filtrar por tema">
        {[{ key: "", label: "Todas" }, ...TOOL_CATEGORIES].map((c) => {
          const n = count(c.key);
          return (
            <button type="button" key={c.key} className={category === c.key ? "on" : undefined} aria-pressed={category === c.key} disabled={!n && category !== c.key} onClick={() => setCategory(c.key)}>
              {c.label}
              <span>{n}</span>
            </button>
          );
        })}
      </div>
      <p className="sr-only" role="status">
        {filtering ? `${total} ${total === 1 ? "herramienta" : "herramientas"}` : ""}
      </p>

      {!total && (
        <div className="esb-conn-empty esb-cat-none">
          <span>No tenemos esa herramienta en la lista. Si tiene conexión MCP, la podés sumar igual con “Otra herramienta”.</span>
          <ActionButton icon="close" onClick={clear}>
            Limpiar filtros
          </ActionButton>
        </div>
      )}

      <div className="esb-tool-grid">
        {shown.map((t) => {
          const has = connections.some((c) => c.kind === t.kind);
          return (
            <button type="button" key={t.kind} className="card esb-tool" disabled={disabled} onClick={() => onPick(t.kind)} style={{ "--tool-c": t.color } as CSSProperties}>
              <ToolLogo kind={t.kind} />
              <span className="esb-tool-txt">
                <b>{t.label}</b>
                <small>{t.tagline}</small>
              </span>
              <SuggestedRobots keys={t.suggested} />
              <span className="esb-tool-go">
                <Icon name="plus" size={14} strokeWidth={2} />
                {!has ? "Conectar" : t.personal ? "Cambiar" : "Conectar otra"}
                {has && <em>Ya conectada</em>}
              </span>
            </button>
          );
        })}
        {shownLinked.map((t) => (
          <button type="button" key={t.key} className="card esb-tool" disabled={disabled} onClick={() => onPick(t.instead!, t)} style={{ "--tool-c": t.color } as CSSProperties}>
            <ToolLogo kind={t.key} />
            <span className="esb-tool-txt">
              <b>{t.label}</b>
              <small>{t.why}</small>
            </span>
            <SuggestedRobots keys={t.suggested} />
            <span className="esb-tool-go">
              <Icon name="plus" size={14} strokeWidth={2} />
              Conectar
              {connections.some((c) => c.kind === t.instead) && <em>{connectionTool(t.instead!).label} ya conectada</em>}
            </span>
          </button>
        ))}
        <button type="button" className="card esb-tool" disabled={disabled} onClick={() => onPick("mcp")} style={{ "--tool-c": other.color } as CSSProperties}>
          <ToolLogo kind="mcp" />
          <span className="esb-tool-txt">
            <b>{other.label}</b>
            <small>{other.tagline}</small>
          </span>
          <span className="esb-tool-go">
            <Icon name="plus" size={14} strokeWidth={2} />
            Conectar
          </span>
        </button>
        {shownPending.map((t) => (
          <div key={t.key} className="card esb-tool pending" style={{ "--tool-c": t.color } as CSSProperties}>
            <ToolLogo kind={t.key} />
            <span className="esb-tool-txt">
              <b>{t.label}</b>
              <small>{t.why}</small>
            </span>
            <SuggestedRobots keys={t.suggested} />
            <span className="esb-tool-go">Pendiente</span>
          </div>
        ))}
      </div>
    </div>
  );
}

// ---------- Cliente de la pantalla ----------

const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

// El cliente como tarjeta; al tocarla, un panel con buscador y los clientes con
// su logo. Se maneja con el teclado (flechas, Enter, Escape).
function ClientSwitcher({
  clients,
  client,
  busy,
  onPick,
}: {
  clients: ConnClient[];
  client: ConnClient;
  busy: boolean;
  onPick: (slug: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const q = fold(query.trim());
  const shown = q ? clients.filter((c) => fold(c.name).includes(q)) : clients;
  const many = clients.length > 1;

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);

  useEffect(() => {
    if (open) list.current?.querySelector<HTMLElement>(`[data-i="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active, open]);

  function show() {
    setQuery("");
    setActive(Math.max(0, clients.findIndex((c) => c.id === client.id)));
    setOpen(true);
  }

  function pick(c: ConnClient) {
    setOpen(false);
    if (c.id !== client.id) onPick(c.slug);
  }

  function onKey(e: React.KeyboardEvent) {
    if (e.key === "Escape") {
      e.preventDefault();
      setOpen(false);
      root.current?.querySelector<HTMLButtonElement>(".esb-sw-btn")?.focus();
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!shown.length) return;
      setActive((i) => (i + (e.key === "ArrowDown" ? 1 : shown.length - 1)) % shown.length);
    } else if (e.key === "Enter" && shown[active]) {
      e.preventDefault();
      pick(shown[active]);
    }
  }

  return (
    <div className={`esb-sw${open ? " open" : ""}`} ref={root}>
      <button
        type="button"
        className="esb-sw-btn"
        disabled={!many}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => (open ? setOpen(false) : show())}
      >
        <ClientAvatar client={client} />
        <span className="esb-sw-txt">
          <small>Conexiones de</small>
          <b>{client.name}</b>
        </span>
        {busy ? <Busy>Cargando</Busy> : many && <Icon name="chevron" size={16} strokeWidth={2} className="esb-sw-caret" />}
      </button>

      {open && (
        <div className="esb-sw-panel" onKeyDown={onKey}>
          {clients.length > 6 && (
            <label className="esb-sw-search">
              <Icon name="search" size={15} />
              <input
                autoFocus
                type="search"
                placeholder="Buscar cliente"
                value={query}
                aria-label="Buscar cliente"
                aria-controls="esb-sw-list"
                aria-activedescendant={shown[active] ? `esb-sw-${shown[active].id}` : undefined}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setActive(0);
                }}
              />
            </label>
          )}
          <ul id="esb-sw-list" className="esb-sw-list q-scroll" role="listbox" aria-label="Clientes" ref={list} tabIndex={clients.length > 6 ? -1 : 0} autoFocus={clients.length <= 6}>
            {shown.map((c, i) => {
              const on = c.id === client.id;
              return (
                <li
                  key={c.id}
                  id={`esb-sw-${c.id}`}
                  data-i={i}
                  role="option"
                  aria-selected={on}
                  className={`${on ? "on" : ""}${i === active ? " hover" : ""}`}
                  onPointerEnter={() => setActive(i)}
                  onClick={() => pick(c)}
                >
                  <ClientAvatar client={c} />
                  <span>{c.name}</span>
                  {on && <Icon name="check" size={15} strokeWidth={2.2} />}
                </li>
              );
            })}
            {!shown.length && <li className="esb-sw-none">Sin resultados</li>}
          </ul>
        </div>
      )}
    </div>
  );
}

// ---------- Una conexión del cliente ----------

function ConnectionCard({ connection: c, isAdmin, onEdit }: { connection: EsbirroConnection; isAdmin: boolean; onEdit: () => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [deleting, setDeleting] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  // Se marca al toque; si no se pudo guardar, vuelve solo a lo de la base.
  const [using, setUsing] = useOptimistic(c.esbirros);
  const from = useSearchParams().get("esbirro");
  const tool = connectionTool(c.kind);
  const writes = c.tools.filter((t) => !t.readOnly && !t.executor).length;
  const state = !c.checkedAt ? "idle" : c.checkError ? "down" : "up";

  function toggle(key: string) {
    const next = using.includes(key) ? using.filter((k) => k !== key) : [...using, key];
    if (!next.length) return setNote("La tiene que usar al menos un esbirro: si no, borrala.");
    setNote(null);
    start(async () => {
      setUsing(next);
      const r = await setConnectionEsbirros(c.id, next);
      if (!r.ok) setNote(r.error);
      else router.refresh();
    });
  }

  return (
    <li className="card esb-conn-card" style={{ "--tool-c": tool.color } as CSSProperties}>
      <div className="esb-conn-main">
        <ToolLogo kind={c.kind} size={42} />
        <div className="esb-conn-txt">
          <b>
            {c.name}
            <span className="esb-conn-kind">{tool.label}</span>
          </b>
          <small>{tool.personal ? "Tu cuenta: solo la usás vos, con cualquier cliente" : c.url.replace(/^https:\/\//, "")}</small>
          <small className={`esb-conn-state ${state}`}>
            <i />
            {state === "idle"
              ? "Sin probar"
              : state === "down"
                ? c.checkError
                : [c.account, `${c.tools.length} ${c.tools.length === 1 ? "herramienta" : "herramientas"}${writes ? ` (${writes} con aprobación)` : ""}`, syncedAt(c.checkedAt!)]
                    .filter(Boolean)
                    .join(" · ")}
          </small>
        </div>
        <div className="esb-conn-acts">
          {c.auth === "oauth" && state !== "up" && (
            <ActionButton
              icon="key"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  const r = await startLogin({ id: c.id, clientId: c.clientId, kind: c.kind, name: c.name, esbirros: c.esbirros, from });
                  if (r.ok) window.location.assign(r.url);
                  else setNote(r.error);
                })
              }
            >
              Volver a iniciar sesión
            </ActionButton>
          )}
          <ActionButton
            icon="refresh"
            disabled={pending}
            onClick={() =>
              start(async () => {
                const r = await testConnection(c.id);
                setNote(r.ok ? null : r.error);
                router.refresh();
              })
            }
          >
            Probar
          </ActionButton>
          <ActionButton icon="pencil" onClick={onEdit} disabled={pending}>
            Editar
          </ActionButton>
          <ActionButton icon="trash" danger onClick={() => setDeleting(true)} disabled={pending}>
            Borrar
          </ActionButton>
        </div>
      </div>

      <div className="esb-conn-who">
        <span>La usan</span>
        <EsbirroPicker value={using} onToggle={toggle} disabled={pending} />
        {pending && <Busy>Guardando</Busy>}
      </div>

      {c.tools.length > 0 && state === "up" && (
        <details className="esb-conn-tools">
          <summary>
            <Icon name="chevron" size={13} />
            Ver herramientas
          </summary>
          <ToolPermissions connection={c} isAdmin={isAdmin} />
        </details>
      )}

      {note && <p className="form-error">{note}</p>}

      {deleting && (
        <ConfirmDialog
          title="Borrar conexión"
          confirmLabel="Borrar"
          onClose={() => setDeleting(false)}
          onConfirm={async () => {
            const r = await deleteConnection(c.id);
            if (r.ok) router.refresh();
            return r;
          }}
        >
          Los esbirros dejan de tener acceso a <b>{c.name}</b>. Lo guardado en su memoria no se borra.
        </ConfirmDialog>
      )}
    </li>
  );
}

// Qué corre solo y qué pide aprobación. Lo cambia un admin; el resto lo ve.
function ToolPermissions({ connection: c, isAdmin }: { connection: EsbirroConnection; isAdmin: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);

  function ask(name: string) {
    setError(null);
    start(async () => {
      const r = await setToolRule(c.id, name, false);
      if (!r.ok) setError(r.error);
      router.refresh();
    });
  }

  return (
    <>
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
            {isAdmin && !t.executor && (
              <ActionButton icon={t.readOnly ? "shield" : "check"} disabled={pending} onClick={() => (t.readOnly ? ask(t.name) : setConfirming(t.name))}>
                {t.readOnly ? "Pedir aprobación" : "Dejar que corra sola"}
              </ActionButton>
            )}
          </li>
        ))}
      </ul>
      {error && <p className="form-error">{error}</p>}
      {confirming && (
        <ConfirmDialog
          title="Correr sin aprobación"
          confirmLabel="Dejar que corra sola"
          pendingLabel="Guardando"
          icon="shield"
          danger={false}
          onClose={() => setConfirming(null)}
          onConfirm={async () => {
            const r = await setToolRule(c.id, confirming, true);
            if (r.ok) router.refresh();
            return r;
          }}
        >
          Los esbirros van a poder usar <b>{confirming}</b> sin que nadie lo revise. Hacelo solo si estás seguro de que no cambia nada afuera.
        </ConfirmDialog>
      )}
    </>
  );
}

// Los robots como interruptores: cuáles usan la conexión.
function EsbirroPicker({ value, onToggle, disabled }: { value: string[]; onToggle: (key: string) => void; disabled?: boolean }) {
  return (
    <div className="esb-pick" role="group" aria-label="Esbirros que la usan">
      {ESBIRROS.map((e) => {
        const on = value.includes(e.key);
        return (
          <button
            type="button"
            key={e.key}
            className={on ? "on" : undefined}
            aria-pressed={on}
            disabled={disabled}
            onClick={() => onToggle(e.key)}
            style={{ "--esb-c": e.color, "--esb-bg": tint(e.color, 0.16) } as CSSProperties}
          >
            <span className="esb-mini xs">
              <Robot esbirro={e} />
            </span>
            {e.nick}
          </button>
        );
      })}
    </div>
  );
}

// ---------- Conectar / editar ----------

// Lo que se le manda a otra persona para que resuelva la conexión. Sin claves: al cliente
// se le pide un acceso, no que las pase por mensaje.
function askMessage(tool: ConnectionTool, client: ConnClient, who: "team" | "client") {
  if (who === "client") {
    return `¡Hola! Para trabajar con ${tool.label} necesitamos tu ayuda con esto:\n\n${(tool.invite ?? []).map((s, i) => `${i + 1}. ${s}`).join("\n")}\n\nNo hace falta que nos pases ninguna contraseña. ¡Gracias!`;
  }
  const link = `${window.location.origin}/esbirrillos/conexiones?cliente=${encodeURIComponent(client.slug)}&conectar=${tool.kind}`;
  return `¡Hola! ¿Me ayudás a conectar ${tool.label} de ${client.name} en la intranet?\n\n1. Entrá a este link: ${link}\n2. Elegí la primera opción y seguí los pasos.\n\nTiene que hacerlo alguien que pueda entrar a ${tool.kind === "mcp" ? "la herramienta" : `${tool.label} de ${client.name}`}. ¡Gracias!`;
}

function AskSomeone({ tool, client }: { tool: ConnectionTool; client: ConnClient }) {
  const [who, setWho] = useState<"team" | "client">("team");
  const [copied, setCopied] = useState<"ok" | "no" | null>(null);
  const text = askMessage(tool, client, who);
  return (
    <div className="esb-ask">
      {tool.invite && !client.internal && (
        <div className="esb-seg" role="radiogroup" aria-label="A quién se lo pedís">
          {(["team", "client"] as const).map((w) => (
            <button
              type="button"
              key={w}
              role="radio"
              aria-checked={who === w}
              className={who === w ? "on" : undefined}
              onClick={() => {
                setWho(w);
                setCopied(null);
              }}
            >
              {w === "team" ? "A alguien del equipo" : "Al cliente"}
            </button>
          ))}
        </div>
      )}
      <p className="esb-ask-text">{text}</p>
      <div className="esb-ask-acts">
        <ActionButton
          icon={copied === "ok" ? "check" : "copy"}
          onClick={() =>
            navigator.clipboard.writeText(text).then(
              () => setCopied("ok"),
              () => setCopied("no"),
            )
          }
        >
          {copied === "ok" ? "Copiado" : "Copiar mensaje"}
        </ActionButton>
        <ActionLink icon="send" external href={`https://wa.me/?text=${encodeURIComponent(text)}`}>
          Mandar por WhatsApp
        </ActionLink>
      </div>
      {copied === "no" && <p className="form-error">No se pudo copiar: seleccioná el texto y copialo a mano.</p>}
      {who === "client" && <p className="esb-conn-help">Si el mensaje pide invitar a “nuestro mail”, agregale cuál antes de mandarlo. Cuando te dé el acceso, volvé acá y elegí la primera opción.</p>}
    </div>
  );
}

function ConnectionDialog({
  kind,
  connection,
  via,
  client,
  onClose,
}: {
  kind: ConnectionKind;
  connection: EsbirroConnection | null;
  // La que se tocó, si se conecta a través de esta (LinkedIn por Metricool).
  via?: PendingTool;
  client: ConnClient;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const router = useRouter();
  const tool = connectionTool(kind);
  const wp = kind === "wordpress";
  // Se carga la dirección del sitio y la del servidor MCP se arma sola.
  const bySite = wp || kind === "n8n";
  const from = useSearchParams().get("esbirro");
  const options = connectionWays(tool, connection?.auth ?? null);
  const [way, setWay] = useState<ConnectionWay>(connection ? (options.find((o) => o.way === connection.auth)?.way ?? options[0]!.way) : options[0]!.way);
  // Los sugeridos y el esbirro con el que se venía trabajando.
  const [esbirros, setEsbirros] = useState<string[]>(connection?.esbirros ?? [...new Set([...tool.suggested, ...(from && esbirroOf(from) ? [from] : [])])]);
  const [name, setName] = useState(connection?.name ?? "");
  const [url, setUrl] = useState(connection?.url ?? tool.endpoint ?? "");
  const [error, setError] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  // A ese WordPress le falta el plugin: la dirección para instalarlo.
  const [plugin, setPlugin] = useState<string | null>(null);
  // Una nueva que se guardó pero no conectó: el reintento la edita, no crea otra.
  const [savedId, setSavedId] = useState<string | null>(connection?.id ?? null);
  const [pending, start] = useTransition();
  // Se va a la página de la herramienta: el botón queda ocupado hasta salir.
  const [leaving, setLeaving] = useState(false);
  const busy = pending || leaving;
  // Se puede dejar la credencial guardada si no cambia cómo se entra.
  const keeps = !!connection?.hasSecret && connection.auth === way;
  const signedIn = way === "oauth" && keeps;
  const leaves = way === "login";
  // Si ya hay a quién dársela, no hace falta mirar esto para conectar.
  const [more, setMore] = useState(!!connection || !esbirros.length);

  useEffect(() => {
    ref.current?.showModal();
  }, []);

  const close = () => {
    if (!busy) ref.current?.close();
  };

  function pick(next: ConnectionWay) {
    setWay(next);
    setError(null);
    setWarning(null);
    setPlugin(null);
  }

  async function login() {
    const r = await startLogin({ id: savedId, clientId: client.id, kind, name, esbirros, from, url, skipPlugin: !!plugin });
    if (!r.ok) {
      setError(r.plugin ? null : r.error);
      setPlugin(r.plugin ?? null);
      return;
    }
    setLeaving(true);
    window.location.assign(r.url);
  }

  async function save(auth: ConnectionAuth, username: string, secret: string) {
    const r = await saveConnection({ id: savedId, clientId: client.id, kind, name, url, auth, username, secret, esbirros });
    if (!r.ok) return setError(r.error);
    setSavedId(r.id);
    router.refresh();
    // Se guardó; si la prueba falló, queda abierto para corregir.
    if (r.checkError) return setWarning(`Se guardó, pero no se pudo conectar: ${r.checkError}`);
    ref.current?.close();
  }

  // Otra herramienta: la intranet se fija cómo se entra y sigue por ahí.
  async function auto() {
    const r = await detectAuth(client.id, url);
    if (!r.ok) return setError(r.error);
    if (r.auth === "none") return save("none", "", "");
    if (r.auth === "oauth") return login();
    pick("token");
    setWarning("Esta herramienta pide una clave: pegala en el campo “Clave” y tocá Conectar.");
  }

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy || way === "ask") return;
    const f = new FormData(e.currentTarget);
    setError(null);
    setWarning(null);
    if (!tool.endpoint && !url.trim()) return setError(wp ? "Escribí la dirección del sitio." : "Escribí la dirección.");
    if (!esbirros.length) {
      setMore(true);
      return setError("Elegí al menos un esbirro que la use.");
    }
    start(async () => {
      try {
        if (way === "login") await login();
        else if (way === "auto") await auto();
        else await save(way, String(f.get("username") ?? ""), String(f.get("secret") ?? ""));
      } catch {
        setError("Se cortó la conexión con la intranet. Probá de nuevo.");
      }
    });
  }

  const endpoint = bySite ? connectionUrl(kind, url) : "";
  const steps = way === "token" ? tool.steps : way === "basic" && wp ? WP_MANUAL_STEPS : undefined;
  const names = esbirros.map((k) => esbirroOf(k)?.nick).filter(Boolean).join(", ");

  return (
    <dialog
      ref={ref}
      className="modal"
      aria-labelledby="esb-conn-title"
      onClose={onClose}
      onCancel={(e) => {
        if (busy) e.preventDefault();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <form className="modal-card modal-form esb-conn-modal" onSubmit={submit} noValidate>
        <div className="modal-head">
          <div className="esb-conn-modal-title">
            <ToolLogo kind={via?.key ?? kind} size={40} />
            <div>
              <h2 id="esb-conn-title">
                {connection ? "Editar" : "Conectar"} {kind === "mcp" ? "otra herramienta" : (via?.label ?? tool.label)}
              </h2>
              <small>
                <ClientAvatar client={client} />
                {client.name}
              </small>
            </div>
          </div>
          <button type="button" className="modal-close" onClick={close} disabled={busy} aria-label="Cerrar">
            ×
          </button>
        </div>

        {via && (
          <p className="esb-via">
            {via.label} no permite conectarse directo, así que se hace con {tool.label}. Entrá con la cuenta de {tool.label} que tiene cargada la página de {via.label} de {client.name}.
          </p>
        )}

        <div className="esb-ways" role="radiogroup" aria-label="Cómo la querés conectar">
          {options.map((o, i) => (
            <label key={o.way} className={`esb-way${way === o.way ? " on" : ""}`}>
              <input type="radio" name="way" checked={way === o.way} disabled={busy} onChange={() => pick(o.way)} />
              <span>
                <b>
                  {o.label}
                  {i === 0 && !connection && options.length > 2 && <em>La más fácil</em>}
                </b>
                <small>{o.note}</small>
              </span>
            </label>
          ))}
        </div>

        {way === "ask" ? (
          <AskSomeone tool={tool} client={client} />
        ) : (
          <div className="stack-form">
            {steps && !keeps && (
              <ol className="esb-conn-steps">
                {steps.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ol>
            )}

            {!tool.endpoint && (
              <label>
                <span>{wp ? "Dirección del sitio" : bySite ? `Dirección de ${tool.label}` : "Dirección que te dio la herramienta"}</span>
                <input
                  name="url"
                  value={url}
                  onChange={(e) => {
                    setUrl(e.target.value);
                    setPlugin(null);
                  }}
                  placeholder={wp ? "www.cliente.com" : bySite ? "n8n.cliente.com" : "https://mcp.servicio.com/mcp"}
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  inputMode="url"
                />
                {bySite && !leaves && endpoint && endpoint !== url.trim().replace(/\/+$/, "") && (
                  <small className="esb-conn-hint">Se conecta a {endpoint.replace(/^https:\/\//, "")}</small>
                )}
                {kind === "n8n" && !endpoint && <small className="esb-conn-hint">La que ves arriba en el navegador cuando entrás a ese n8n.</small>}
                {kind === "mcp" && <small className="esb-conn-hint">Buscala en la ayuda de la herramienta como “MCP” o “servidor MCP remoto”.</small>}
              </label>
            )}

            {leaves && !!tool.loginSteps && (
              <ul className="esb-conn-steps plain">
                {tool.loginSteps.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ul>
            )}

            {way === "basic" && (
              <div className="form-row">
                <label>
                  <span>Usuario</span>
                  <input name="username" defaultValue={connection?.username ?? ""} autoComplete="off" />
                </label>
                <label>
                  <span>{wp ? "Contraseña de aplicación" : "Contraseña"}</span>
                  <input name="secret" type="password" autoComplete="new-password" placeholder={keeps ? "Sin cambios" : wp ? "xxxx xxxx xxxx xxxx" : ""} />
                </label>
              </div>
            )}
            {way === "token" && (
              <label>
                <span>Clave</span>
                <input name="secret" type="password" autoComplete="new-password" placeholder={keeps ? "Sin cambios" : "Pegala acá"} />
              </label>
            )}

            {plugin && (
              <div className="esb-plugin" role="alert">
                <p>
                  <b>Falta un paso en el sitio:</b> instalar el plugin gratuito <b>MCP Adapter</b>. Tocá el botón, y en la página que se abre elegí
                  “Instalar ahora” y después “Activar”. Necesita WordPress 6.9 o más nuevo y un usuario administrador.
                </p>
                <ActionLink icon="download" external href={plugin}>
                  Instalar el plugin
                </ActionLink>
              </div>
            )}

            <details className="esb-more" open={more} onToggle={(e) => setMore(e.currentTarget.open)}>
              <summary>
                <Icon name="chevron" size={13} />
                {names ? `La van a usar: ${names}` : "Quién la va a usar"}
              </summary>
              <div className="stack-form">
                <div className="esb-conn-field">
                  <span>Qué esbirros la usan</span>
                  <EsbirroPicker value={esbirros} onToggle={(k) => setEsbirros((v) => (v.includes(k) ? v.filter((x) => x !== k) : [...v, k]))} disabled={busy} />
                </div>
                <label>
                  <span>Nombre (opcional)</span>
                  <input
                    name="name"
                    maxLength={60}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder={wp ? "Sitio principal" : kind === "mcp" ? "Ej.: Shopify del cliente" : tool.label}
                    autoComplete="off"
                  />
                </label>
              </div>
            </details>

            <p className="esb-conn-help">Los esbirros leen y consultan solos. Lo que guarda, publica o borra te lo piden aprobar en el chat.</p>
          </div>
        )}

        {error && <p className="form-error modal-error" role="alert">{error}</p>}
        {warning && <p className="form-error modal-error" role="alert">{warning}</p>}

        <div className="modal-actions">
          <button type="button" className="btn-secondary" onClick={close} disabled={busy}>
            {warning || way === "ask" ? "Cerrar" : "Cancelar"}
          </button>
          {way !== "ask" && (
            <button type="submit" className="btn-primary" disabled={busy}>
              {busy ? (
                <Busy>{leaves || leaving ? `Yendo a ${kind === "mcp" ? "la herramienta" : tool.label}` : "Conectando"}</Busy>
              ) : leaves ? (
                plugin ? "Ya lo instalé, seguir" : `Ir a ${tool.label}`
              ) : signedIn || keeps ? (
                "Guardar y probar"
              ) : (
                "Conectar"
              )}
            </button>
          )}
        </div>
      </form>
    </dialog>
  );
}
