"use client";

import { useEffect, useOptimistic, useRef, useState, useTransition } from "react";
import type { CSSProperties } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ActionButton, ConfirmDialog } from "@/components/actions";
import { ClientAvatar } from "@/components/client-avatar";
import { Icon } from "@/components/icons";
import { Busy } from "@/components/loader";
import { syncedAt } from "@/lib/format";
import {
  CONNECTION_TOOLS,
  connectionTool,
  connectionUrl,
  ESBIRROS,
  esbirroOf,
  intranetSources,
  N8N_MCP_PATH,
  PENDING_TOOLS,
  WP_MCP_PATH,
  type ConnectionAuth,
  type ConnectionKind,
  type EsbirroConnection,
} from "@/lib/esbirros-shared";
import { Robot, tint } from "../robot";
import { deleteConnection, saveConnection, setConnectionEsbirros, setToolRule, startLogin, testConnection } from "./actions";
import { ToolLogo } from "./tool-logo";

type Brain = { skill: string | null; library: number };
export type ConnClient = { id: string; slug: string; name: string; initials: string; logoUrl: string | null };

const authLabel = (kind: ConnectionKind, auth: ConnectionAuth) =>
  ({ none: "Sin autenticación", oauth: "Iniciar sesión", token: "Token", basic: kind === "wordpress" ? "Contraseña de aplicación" : "Usuario y contraseña" })[auth];

// Cómo volvió del inicio de sesión (?login=, app/api/esbirrillos/conexiones/callback).
const LOGIN_NOTE: Record<string, string> = {
  cancelado: "No se conectó: cancelaste el inicio de sesión.",
  vencido: "El inicio de sesión venció o se abrió otro después. Probá de nuevo.",
  fallo: "No se pudo completar el inicio de sesión. Probá de nuevo.",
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
  brains,
}: {
  clients: ConnClient[];
  client: ConnClient;
  connections: EsbirroConnection[];
  isAdmin: boolean;
  missingTable: boolean;
  brains: Record<string, Brain>;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const esbirro = params.get("esbirro");
  const loginNote = LOGIN_NOTE[params.get("login") ?? ""];
  const [switching, startSwitch] = useTransition();
  const [editing, setEditing] = useState<{ kind: ConnectionKind; connection: EsbirroConnection | null } | null>(null);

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

      {loginNote && <p className="form-error" role="alert">{loginNote}</p>}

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

      <div className="esb-conn-block">
        <h3>Conectar una herramienta</h3>
        <div className="esb-tool-grid">
          {CONNECTION_TOOLS.map((t) => (
            <button
              type="button"
              key={t.kind}
              className="card esb-tool"
              disabled={missingTable}
              onClick={() => setEditing({ kind: t.kind, connection: null })}
              style={{ "--tool-c": t.color } as CSSProperties}
            >
              <ToolLogo kind={t.kind} />
              <span className="esb-tool-txt">
                <b>{t.label}</b>
                <small>{t.tagline}</small>
              </span>
              <SuggestedRobots keys={t.suggested} />
              <span className="esb-tool-go">
                <Icon name="plus" size={14} strokeWidth={2} />
                Conectar
              </span>
            </button>
          ))}
          {PENDING_TOOLS.map((t) => (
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
        <ConnectionDialog kind={editing.kind} connection={editing.connection} client={client} onClose={() => setEditing(null)} />
      )}
    </section>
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
          <small>{c.url.replace(/^https:\/\//, "")}</small>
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

function ConnectionDialog({
  kind,
  connection,
  client,
  onClose,
}: {
  kind: ConnectionKind;
  connection: EsbirroConnection | null;
  client: ConnClient;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const router = useRouter();
  const tool = connectionTool(kind);
  const wp = kind === "wordpress";
  // Se carga la dirección del sitio y la del servidor MCP se arma sola.
  const bySite = wp || kind === "n8n";
  const [auth, setAuth] = useState<ConnectionAuth>(connection?.auth && tool.auths.includes(connection.auth) ? connection.auth : tool.auths[0]);
  const [esbirros, setEsbirros] = useState<string[]>(connection?.esbirros ?? tool.suggested);
  const [url, setUrl] = useState(connection?.url ?? tool.endpoint ?? "");
  const [error, setError] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  // Una nueva que se guardó pero no conectó: el reintento la edita, no crea otra.
  const [savedId, setSavedId] = useState<string | null>(connection?.id ?? null);
  const [pending, start] = useTransition();
  // Se puede dejar la credencial guardada si no cambia cómo se autentica.
  const keeps = !!connection?.hasSecret && connection.auth === auth;
  const from = useSearchParams().get("esbirro");
  // Se va a la página de la herramienta: el botón queda ocupado hasta salir.
  const [leaving, setLeaving] = useState(false);
  const steps = auth === "oauth" ? tool.loginSteps : tool.steps;

  function login(name: string) {
    setError(null);
    setWarning(null);
    start(async () => {
      const r = await startLogin({ id: savedId, clientId: client.id, kind, name, esbirros, from });
      if (!r.ok) return setError(r.error);
      setLeaving(true);
      window.location.assign(r.url);
    });
  }

  useEffect(() => {
    ref.current?.showModal();
  }, []);

  const close = () => {
    if (!pending) ref.current?.close();
  };

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    if (auth === "oauth" && !keeps) return login(String(f.get("name") ?? ""));
    setError(null);
    setWarning(null);
    start(async () => {
      const r = await saveConnection({
        id: savedId,
        clientId: client.id,
        kind,
        name: String(f.get("name") ?? ""),
        url,
        auth,
        username: String(f.get("username") ?? ""),
        secret: String(f.get("secret") ?? ""),
        esbirros,
      });
      if (!r.ok) return setError(r.error);
      setSavedId(r.id);
      router.refresh();
      // Se guardó; si la prueba falló, queda abierto para corregir.
      if (r.checkError) return setWarning(`Se guardó, pero no se pudo conectar: ${r.checkError}`);
      ref.current?.close();
    });
  }

  const endpoint = bySite ? connectionUrl(kind, url) : "";

  return (
    <dialog
      ref={ref}
      className="modal"
      aria-labelledby="esb-conn-title"
      onClose={onClose}
      onCancel={(e) => {
        if (pending) e.preventDefault();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <form className="modal-card modal-form esb-conn-modal" onSubmit={submit} noValidate>
        <div className="modal-head">
          <div className="esb-conn-modal-title">
            <ToolLogo kind={kind} size={40} />
            <div>
              <h2 id="esb-conn-title">
                {connection ? "Editar" : "Conectar"} {tool.label}
              </h2>
              <small>
                <ClientAvatar client={client} />
                {client.name}
              </small>
            </div>
          </div>
          <button type="button" className="modal-close" onClick={close} disabled={pending} aria-label="Cerrar">
            ×
          </button>
        </div>

        {wp && !connection && (
          <ol className="esb-conn-steps">
            <li>
              En el WordPress del cliente, instalá y activá el plugin <b>MCP Adapter</b>.
            </li>
            <li>
              En <b>Usuarios → Perfil → Contraseñas de aplicación</b> creá una para la intranet (mejor con un usuario Editor propio).
            </li>
            <li>Pegá acá la dirección del sitio, el usuario y esa contraseña.</li>
          </ol>
        )}

        {steps && (!connection || !keeps) && (
          <ol className="esb-conn-steps">
            {steps.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ol>
        )}

        <div className="stack-form">
          {!tool.endpoint && <label>
            <span>{wp ? "Dirección del sitio *" : bySite ? `Dirección de ${tool.label} *` : "URL del servidor MCP *"}</span>
            <input
              name="url"
              required
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder={wp ? "https://www.cliente.com" : bySite ? "https://n8n.cliente.com" : "https://mcp.servicio.com/mcp"}
              autoComplete="off"
              inputMode="url"
            />
            {bySite && endpoint && endpoint !== url.trim().replace(/\/+$/, "") && <small className="esb-conn-hint">Se conecta a {endpoint.replace(/^https:\/\//, "")}</small>}
            {bySite && !endpoint && <small className="esb-conn-hint">Si el MCP está en otra ruta, pegá la dirección completa (por defecto, {wp ? WP_MCP_PATH : N8N_MCP_PATH}).</small>}
          </label>}
          <label>
            <span>Nombre</span>
            <input
              name="name"
              maxLength={60}
              defaultValue={connection?.name ?? ""}
              placeholder={wp ? "Sitio principal" : kind === "mcp" ? "Ej.: Shopify del cliente" : tool.label}
              autoComplete="off"
            />
          </label>

          {tool.auths.length > 1 && <div className="esb-conn-field">
            <span>Autenticación</span>
            <div className="esb-seg" role="radiogroup" aria-label="Autenticación">
              {tool.auths.map((a) => (
                <button type="button" key={a} role="radio" aria-checked={auth === a} className={auth === a ? "on" : undefined} onClick={() => setAuth(a)}>
                  {authLabel(kind, a)}
                </button>
              ))}
            </div>
          </div>}
          {auth === "basic" && (
            <div className="form-row">
              <label>
                <span>Usuario *</span>
                <input name="username" defaultValue={connection?.username ?? ""} autoComplete="off" />
              </label>
              <label>
                <span>
                  {wp ? "Contraseña de aplicación" : "Contraseña"} {keeps ? "" : "*"}
                </span>
                <input name="secret" type="password" autoComplete="new-password" placeholder={keeps ? "Sin cambios" : wp ? "xxxx xxxx xxxx xxxx" : ""} />
              </label>
            </div>
          )}
          {auth === "token" && (
            <label>
              <span>{tool.header ? "Clave de API" : "Token"} {keeps ? "" : "*"}</span>
              <input name="secret" type="password" autoComplete="new-password" placeholder={keeps ? "Sin cambios" : kind === "mcp" ? "Se manda como Bearer" : ""} />
            </label>
          )}

          {auth === "oauth" && keeps && (
            <div className="esb-conn-field">
              <span>Cuenta</span>
              <div>
                <ActionButton icon="key" disabled={pending || leaving} onClick={() => login(connection?.name ?? "")}>
                  Entrar con otra cuenta
                </ActionButton>
              </div>
            </div>
          )}

          <div className="esb-conn-field">
            <span>Qué esbirros la usan *</span>
            <EsbirroPicker value={esbirros} onToggle={(k) => setEsbirros((v) => (v.includes(k) ? v.filter((x) => x !== k) : [...v, k]))} disabled={pending} />
          </div>

          <p className="esb-conn-help">
            {auth === "oauth" ? "El acceso" : "La credencial"} se guarda {auth === "oauth" ? "cifrado" : "cifrada"} y no vuelve a mostrarse. Los esbirros leen y consultan sin pedir permiso; lo que guarda,
            publica o borra se aprueba en el chat.
          </p>
        </div>

        {error && <p className="form-error modal-error">{error}</p>}
        {warning && <p className="form-error modal-error">{warning}</p>}

        <div className="modal-actions">
          <button type="button" className="btn-secondary" onClick={close} disabled={pending}>
            {warning ? "Cerrar" : "Cancelar"}
          </button>
          <button type="submit" className="btn-primary" disabled={pending || leaving}>
            {pending || leaving ? <Busy>{auth === "oauth" && !keeps ? `Yendo a ${tool.label}` : "Conectando"}</Busy> : auth === "oauth" && !keeps ? `Iniciar sesión en ${tool.label}` : warning ? "Reintentar" : connection ? "Guardar y probar" : "Conectar"}
          </button>
        </div>
      </form>
    </dialog>
  );
}
