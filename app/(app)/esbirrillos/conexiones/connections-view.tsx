"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import type { CSSProperties } from "react";
import { useRouter } from "next/navigation";
import { ActionButton, ConfirmDialog } from "@/components/actions";
import { ClientAvatar } from "@/components/client-avatar";
import { Icon } from "@/components/icons";
import { Busy } from "@/components/loader";
import { syncedAt } from "@/lib/format";
import { CONNECTION_KINDS, ESBIRROS, intranetSources, type ConnectionKind, type Esbirro, type EsbirroConnection } from "@/lib/esbirros-shared";
import { Robot, tint } from "../robot";
import type { EsbClient } from "../esbirrillos-view";
import { deleteConnection, saveConnection, testConnection } from "./actions";

type Brain = { skill: string | null; library: number };

export function ConnectionsView({
  clients,
  connections,
  missingTable,
  brains,
}: {
  clients: EsbClient[];
  connections: EsbirroConnection[];
  missingTable: boolean;
  brains: Record<string, Brain>;
}) {
  const [clientId, setClientId] = useState<string>("");
  const [editing, setEditing] = useState<{ esbirro: string; connection: EsbirroConnection | null } | null>(null);
  const shown = clientId ? connections.filter((c) => c.clientId === clientId) : connections;
  const clientOf = (id: string) => clients.find((c) => c.id === id);

  return (
    <section className="view esb-conn-view">
      <div className="esb-conn-top">
        <p>
          Cada esbirro trabaja con su cerebro, la biblioteca de su área y los datos de la intranet. Acá le conectás, por cliente, los sistemas en los que
          puede leer o proponer cambios. Lo que escribe afuera siempre se aprueba en el chat.
        </p>
        {clients.length > 1 && (
          <label className="esb-conn-filter">
            <span>Cliente</span>
            <select value={clientId} onChange={(e) => setClientId(e.target.value)}>
              <option value="">Todos los clientes</option>
              {clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      {missingTable && (
        <p className="form-error">Las conexiones todavía no están habilitadas: falta correr docs/sql/2026-12-18-esbirrillos.sql en Supabase.</p>
      )}

      <div className="esb-conn-grid">
        {ESBIRROS.map((e) => {
          const mine = shown.filter((c) => c.esbirro === e.key);
          const brain = brains[e.key];
          const sources = intranetSources(e.key);
          return (
            <article key={e.key} className="card esb-conn-card" style={{ "--esb-c": e.color } as CSSProperties}>
              <header className="esb-conn-head">
                <span className="esb-mini" style={{ background: tint(e.color, 0.16) }}>
                  <Robot esbirro={e} />
                </span>
                <div>
                  <h3>{e.nick}</h3>
                  <small>{e.agent}</small>
                </div>
                <button
                  type="button"
                  className="act-btn"
                  disabled={missingTable || !clients.length}
                  onClick={() => setEditing({ esbirro: e.key, connection: null })}
                >
                  <Icon name="plus" size={14} strokeWidth={2} />
                  <span>Conectar</span>
                </button>
              </header>

              <ul className="esb-conn-base">
                <li>
                  <Icon name="sparkles" size={14} />
                  <span>
                    Cerebro de {e.area}: {brain?.skill ? `skill ${brain.skill}` : "sin skill generada (usa los criterios sueltos)"}
                  </span>
                </li>
                <li>
                  <Icon name="archive" size={14} />
                  <span>Biblioteca: {brain?.library ? `${brain.library} ${brain.library === 1 ? "skill" : "skills"}` : "vacía"}</span>
                </li>
                <li>
                  <Icon name="grid" size={14} />
                  <span>De la intranet: {sources.length ? sources.join(", ") : "ninguna herramienta para esta área"}</span>
                </li>
              </ul>

              {mine.length ? (
                <ul className="esb-conn-list">
                  {mine.map((c) => (
                    <ConnectionRow key={c.id} connection={c} client={clientOf(c.clientId)} onEdit={() => setEditing({ esbirro: e.key, connection: c })} />
                  ))}
                </ul>
              ) : (
                <p className="esb-conn-empty">{clientId ? "Sin conexiones en este cliente." : "Sin conexiones todavía."}</p>
              )}
            </article>
          );
        })}
      </div>

      {editing && (
        <ConnectionDialog
          esbirro={ESBIRROS.find((x) => x.key === editing.esbirro)!}
          connection={editing.connection}
          clients={clients}
          defaultClient={clientId || clients[0]?.id || ""}
          onClose={() => setEditing(null)}
        />
      )}
    </section>
  );
}

function ConnectionRow({ connection: c, client, onEdit }: { connection: EsbirroConnection; client?: EsbClient; onEdit: () => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [deleting, setDeleting] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const writes = c.tools.filter((t) => !t.readOnly).length;
  const state = !c.checkedAt ? "idle" : c.checkError ? "down" : "up";

  return (
    <li className="esb-conn-row">
      {client && <ClientAvatar client={client} />}
      <div className="esb-conn-txt">
        <b>
          {c.name} <span className="esb-conn-kind">{c.kind === "wordpress" ? "WordPress" : "MCP"}</span>
        </b>
        <small>
          {client?.name} · {c.url.replace(/^https:\/\//, "")}
        </small>
        <small className={`esb-conn-state ${state}`}>
          <i />
          {state === "idle"
            ? "Sin probar"
            : state === "down"
              ? c.checkError
              : [
                  c.account,
                  c.kind === "mcp" ? `${c.tools.length} herramientas${writes ? ` (${writes} escriben, con aprobación)` : ""}` : "Lee y propone cambios",
                  syncedAt(c.checkedAt!),
                ]
                  .filter(Boolean)
                  .join(" · ")}
        </small>
        {note && <small className="form-error">{note}</small>}
      </div>
      <div className="esb-conn-acts">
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
          {pending ? <Busy>Probando</Busy> : "Probar"}
        </ActionButton>
        <ActionButton icon="pencil" onClick={onEdit} disabled={pending}>
          Editar
        </ActionButton>
        <ActionButton icon="trash" danger onClick={() => setDeleting(true)} disabled={pending}>
          Borrar
        </ActionButton>
      </div>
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
          El esbirro deja de tener acceso a <b>{c.name}</b> en {client?.name ?? "este cliente"}. Lo guardado en su memoria no se borra.
        </ConfirmDialog>
      )}
    </li>
  );
}

function ConnectionDialog({
  esbirro,
  connection,
  clients,
  defaultClient,
  onClose,
}: {
  esbirro: Esbirro;
  connection: EsbirroConnection | null;
  clients: EsbClient[];
  defaultClient: string;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const router = useRouter();
  const [kind, setKind] = useState<ConnectionKind>(connection?.kind ?? (esbirro.key === "web" ? "wordpress" : "mcp"));
  const [error, setError] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  // Una nueva que se guardó pero no conectó: el reintento la edita, no crea otra.
  const [savedId, setSavedId] = useState<string | null>(connection?.id ?? null);
  const [pending, start] = useTransition();

  useEffect(() => {
    ref.current?.showModal();
  }, []);

  const close = () => {
    if (!pending) ref.current?.close();
  };

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setError(null);
    setWarning(null);
    start(async () => {
      const r = await saveConnection({
        id: savedId,
        esbirro: esbirro.key,
        clientId: String(f.get("client") ?? ""),
        kind,
        name: String(f.get("name") ?? ""),
        url: String(f.get("url") ?? ""),
        username: String(f.get("username") ?? ""),
        secret: String(f.get("secret") ?? ""),
      });
      if (!r.ok) return setError(r.error);
      setSavedId(r.id);
      router.refresh();
      // Se guardó; si la prueba falló, queda abierto para corregir.
      if (r.checkError) return setWarning(`Se guardó, pero no se pudo conectar: ${r.checkError}`);
      ref.current?.close();
    });
  }

  const wp = kind === "wordpress";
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
      <form className="modal-card modal-form" onSubmit={submit} noValidate>
        <div className="modal-head">
          <h2 id="esb-conn-title">
            {connection ? "Editar conexión" : "Conectar"} · {esbirro.nick}
          </h2>
          <button type="button" className="modal-close" onClick={close} disabled={pending} aria-label="Cerrar">
            ×
          </button>
        </div>

        {!connection && (
          <div className="esb-conn-kinds" role="radiogroup" aria-label="Tipo de conexión">
            {CONNECTION_KINDS.map((k) => (
              <button
                type="button"
                key={k.kind}
                role="radio"
                aria-checked={kind === k.kind}
                className={kind === k.kind ? "on" : undefined}
                onClick={() => setKind(k.kind)}
              >
                <b>{k.label}</b>
                <small>{k.detail}</small>
              </button>
            ))}
          </div>
        )}

        <div className="stack-form">
          <label>
            <span>Cliente</span>
            <select name="client" defaultValue={connection?.clientId ?? defaultClient} disabled={!!connection}>
              {clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            {connection && <input type="hidden" name="client" value={connection.clientId} />}
          </label>
          <label>
            <span>Nombre</span>
            <input name="name" maxLength={60} defaultValue={connection?.name ?? ""} placeholder={wp ? "WordPress del sitio" : "Ej.: Notion del cliente"} autoComplete="off" />
          </label>
          <label>
            <span>{wp ? "Sitio *" : "URL del servidor MCP *"}</span>
            <input
              name="url"
              required
              defaultValue={connection?.url ?? ""}
              placeholder={wp ? "https://www.cliente.com" : "https://mcp.servicio.com/mcp"}
              autoComplete="off"
              inputMode="url"
            />
          </label>
          {wp ? (
            <div className="form-row">
              <label>
                <span>Usuario *</span>
                <input name="username" defaultValue={connection?.username ?? ""} autoComplete="off" />
              </label>
              <label>
                <span>Contraseña de aplicación {connection ? "" : "*"}</span>
                <input name="secret" type="password" autoComplete="new-password" placeholder={connection?.hasSecret ? "Sin cambios" : "xxxx xxxx xxxx xxxx"} />
              </label>
            </div>
          ) : (
            <label>
              <span>Token</span>
              <input name="secret" type="password" autoComplete="new-password" placeholder={connection?.hasSecret ? "Sin cambios" : "Opcional, si el servidor lo pide"} />
            </label>
          )}
          <p className="esb-conn-help">
            {wp
              ? "En el WordPress: Usuarios → Perfil → Contraseñas de aplicación. Conviene un usuario Editor propio para la intranet. Se guarda cifrada."
              : "Servidores con transporte HTTP (Streamable HTTP). Las herramientas que el servidor no marca como de solo lectura piden aprobación. El token se guarda cifrado."}
          </p>
        </div>

        {error && <p className="form-error modal-error">{error}</p>}
        {warning && <p className="form-error modal-error">{warning}</p>}

        <div className="modal-actions">
          <button type="button" className="btn-secondary" onClick={close} disabled={pending}>
            {warning ? "Cerrar" : "Cancelar"}
          </button>
          <button type="submit" className="btn-primary" disabled={pending}>
            {pending ? <Busy>Conectando</Busy> : warning ? "Reintentar" : connection ? "Guardar y probar" : "Conectar"}
          </button>
        </div>
      </form>
    </dialog>
  );
}
