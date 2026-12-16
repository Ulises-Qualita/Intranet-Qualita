import { Icon } from "@/components/icons";
import { SyncStatus } from "@/components/sync-status";
import { Card, ConnectState, EmptyState, Kpi, Pill } from "@/components/ui";
import type { Client } from "@/lib/data";
import { integer, localDate } from "@/lib/format";
import {
  GTM_CONTAINER_KINDS,
  GTM_TAG_TYPES,
  GTM_TRIGGER_TYPES,
  GTM_VARIABLE_TYPES,
  type GtmReport,
  getGtmReport,
  gtmConfigured,
  gtmErrorMessage,
  gtmTypeName,
  gtmUrl,
  listGtmContainers,
} from "@/lib/gtm";
import { GoogleRefresh } from "../google-picker";

const CHANGE_STATUS: Record<string, string> = { added: "Nueva", updated: "Modificada", deleted: "Borrada" };
const CHANGE_KIND: Record<string, string> = {
  tag: "Etiqueta",
  trigger: "Activador",
  variable: "Variable",
  folder: "Carpeta",
  builtInVariable: "Variable integrada",
  client: "Cliente",
  transformation: "Transformación",
  zone: "Zona",
  customTemplate: "Plantilla",
};

// Solapa GTM (Tracking, solo equipo): lo que está publicado hoy en el contenedor
// del cliente y lo que quedó sin publicar. No depende del período.
export async function GtmView({ client }: { client: Client }) {
  if (!gtmConfigured()) {
    return (
      <section className="view">
        <EmptyState label="Pendiente">
          Falta la cuenta de servicio de Google (GOOGLE_SERVICE_ACCOUNT_EMAIL y GOOGLE_SERVICE_ACCOUNT_KEY).
        </EmptyState>
      </section>
    );
  }
  const state = client.integrations.gtm;
  if (!state.connected || !state.accountRef) {
    return (
      <section className="view">
        <ConnectState kind="gtm" client={client} />
      </section>
    );
  }
  const path = state.accountRef;

  let report: GtmReport | null = null;
  let error: string | null = null;
  // Nombre y GTM-… salen de la lista (guardada unas horas); si falla, la ruta.
  const containersP = listGtmContainers().catch(() => []);
  try {
    report = await getGtmReport(path);
  } catch (e) {
    console.error("[gtm] report", e);
    error = gtmErrorMessage(e);
  }
  const container = (await containersP).find((c) => c.path === path);
  const label = container ? `${container.name} · ${container.publicId}` : path;

  const status = (
    <SyncStatus source={`GTM · ${label}`} live error={error} internal>
      <a className="btn-secondary" href={gtmUrl(path)} target="_blank" rel="noreferrer">
        <Icon name="arrow-out" size={15} strokeWidth={2} />
        Abrir en GTM
      </a>
      <GoogleRefresh kind="gtm" />
    </SyncStatus>
  );

  if (!report) return <section className="view">{status}</section>;

  if (!report.live) {
    return (
      <section className="view">
        {status}
        <EmptyState label="Sin publicar">
          Este contenedor nunca se publicó: el sitio no está cargando ninguna etiqueta de GTM.
        </EmptyState>
      </section>
    );
  }

  const active = report.tags.filter((t) => !t.paused);
  const paused = report.tags.length - active.length;
  const orphan = active.filter((t) => t.firing.length === 0);
  const unused = report.triggers.filter((t) => t.tags === 0);
  const changes = report.pending?.reduce((a, w) => a + w.changes.length, 0) ?? 0;
  const conflicts = report.pending?.reduce((a, w) => a + w.conflicts, 0) ?? 0;
  const server = container?.kind === "server";

  return (
    <section className="view">
      {status}

      <h2 className="seo-section">
        Contenedor publicado
        <span>
          {container ? `${GTM_CONTAINER_KINDS[container.kind] ?? container.kind}` : ""}
          {container?.domains.length ? ` · ${container.domains.join(", ")}` : ""}
        </span>
      </h2>
      <div className="grid g4 mb-4">
        <Kpi
          label="Etiquetas activas"
          icon="bolt"
          value={integer(active.length)}
          sub={paused ? `de ${integer(report.tags.length)} · ${integer(paused)} pausadas` : `de ${integer(report.tags.length)}`}
          hero
        />
        <Kpi
          label="Activadores"
          icon="target"
          value={integer(report.triggers.length)}
          sub={unused.length ? `${integer(unused.length)} sin ninguna etiqueta` : "todos disparan alguna etiqueta"}
        />
        <Kpi
          label="Variables"
          icon="list"
          value={integer(report.variables.length)}
          sub={`más ${integer(report.builtIns)} integradas`}
        />
        <Kpi
          label="Versión publicada"
          icon="calendar"
          value={report.live.id ? `v${report.live.id}` : "—"}
          sub={report.live.at ? `creada el ${localDate(report.live.at)}` : (report.live.name ?? "")}
        />
      </div>

      <div className="grid g2 mb-4">
        <Card title="Sin publicar" hint="cambios del espacio de trabajo">
          {report.pending === null ? (
            <p className="muted seo-none">No se pudieron leer los espacios de trabajo.</p>
          ) : changes === 0 && conflicts === 0 ? (
            <EmptyState label="Al día">Lo que está en el espacio de trabajo es lo mismo que está publicado.</EmptyState>
          ) : (
            <div className="usage-people">
              {report.pending.flatMap((w) =>
                w.changes.map((c, i) => (
                  <div key={`${w.workspace}-${i}`}>
                    <div className="usage-who">
                      <b>{c.name || "(sin nombre)"}</b>
                      <span>
                        {CHANGE_KIND[c.kind] ?? c.kind}
                        {report.pending!.length > 1 ? ` · ${w.workspace}` : ""}
                      </span>
                    </div>
                    <Pill variant={c.status === "deleted" ? "atencion" : "warm"}>{CHANGE_STATUS[c.status] ?? c.status}</Pill>
                  </div>
                )),
              )}
              {conflicts > 0 && (
                <p className="seo-note">
                  {integer(conflicts)} {conflicts === 1 ? "conflicto" : "conflictos"} de combinación entre espacios de trabajo.
                </p>
              )}
            </div>
          )}
        </Card>
        <Card title="Versión en vivo" hint={report.live.id ? `v${report.live.id}` : undefined}>
          <div className="gtm-live">
            <p>
              <b>{report.live.name || "Sin nombre"}</b>
              {report.live.at && <span> · creada el {localDate(report.live.at)}</span>}
            </p>
            {report.live.description && <p className="seo-note">{report.live.description}</p>}
            <p className="gtm-ids-t">IDs de medición en etiquetas activas</p>
            {report.measurementIds.length ? (
              <div className="gtm-ids">
                {report.measurementIds.map((id) => (
                  <code key={id}>{id}</code>
                ))}
              </div>
            ) : (
              <p className="muted">Ninguna etiqueta activa tiene un ID de GA4 o Google Ads a la vista.</p>
            )}
            {!server && !active.some((t) => ["googtag", "gaawc", "gaawe"].includes(t.type)) && (
              <p className="seo-note">
                <b>Ojo:</b> no hay ninguna etiqueta de Google (GA4) activa. Si el sitio mide con GA4 por este
                contenedor, no está llegando nada.
              </p>
            )}
          </div>
        </Card>
      </div>

      <Card title="Etiquetas" hint={`${integer(report.tags.length)} en la versión publicada`} className="mb-4">
        {report.tags.length ? (
          <>
            <div className="table-wrap">
              <table className="ctable">
                <thead>
                  <tr>
                    <th>Etiqueta</th>
                    <th>Tipo</th>
                    <th>Se activa con</th>
                    <th>Estado</th>
                  </tr>
                </thead>
                <tbody>
                  {report.tags.map((t) => (
                    <tr key={t.id} className={t.paused ? "gtm-off" : undefined}>
                      <td className="seo-page" title={t.name}>
                        {t.name}
                      </td>
                      <td>{gtmTypeName(GTM_TAG_TYPES, t.type)}</td>
                      <td>
                        {t.firing.length ? t.firing.join(", ") : <span className="muted">Ninguno</span>}
                        {t.blocking.length > 0 && <span className="muted"> · bloquea: {t.blocking.join(", ")}</span>}
                      </td>
                      <td>
                        {t.paused ? (
                          <Pill variant="pendiente">Pausada</Pill>
                        ) : t.firing.length ? (
                          <Pill variant="activo">Activa</Pill>
                        ) : (
                          <Pill variant="atencion">Sin activador</Pill>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {orphan.length > 0 && (
              <p className="seo-note">
                {integer(orphan.length)} {orphan.length === 1 ? "etiqueta activa no tiene" : "etiquetas activas no tienen"}{" "}
                activador: no se disparan nunca.
              </p>
            )}
          </>
        ) : (
          <EmptyState label="Sin datos">La versión publicada no tiene etiquetas.</EmptyState>
        )}
      </Card>

      <div className="grid g2 mb-4">
        <Card title="Activadores" hint={`${integer(report.triggers.length)} propios`}>
          {report.triggers.length ? (
            <div className="table-wrap">
              <table className="ctable">
                <thead>
                  <tr>
                    <th>Activador</th>
                    <th>Tipo</th>
                    <th className="num">Etiquetas</th>
                  </tr>
                </thead>
                <tbody>
                  {report.triggers.map((t) => (
                    <tr key={t.id}>
                      <td className="seo-page" title={t.name}>
                        {t.name}
                      </td>
                      <td>{gtmTypeName(GTM_TRIGGER_TYPES, t.type)}</td>
                      <td className="num">{t.tags ? integer(t.tags) : <span className="muted">0</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState label="Sin datos">Solo usa los activadores integrados.</EmptyState>
          )}
        </Card>
        <Card title="Variables" hint={`${integer(report.variables.length)} propias`}>
          {report.variables.length ? (
            <div className="table-wrap">
              <table className="ctable">
                <thead>
                  <tr>
                    <th>Variable</th>
                    <th>Tipo</th>
                  </tr>
                </thead>
                <tbody>
                  {report.variables.map((v) => (
                    <tr key={v.name}>
                      <td className="seo-page" title={v.name}>
                        {v.name}
                      </td>
                      <td>{gtmTypeName(GTM_VARIABLE_TYPES, v.type)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState label="Sin datos">Solo usa las variables integradas.</EmptyState>
          )}
        </Card>
      </div>

      {report.clients.length > 0 && (
        <Card title="Clientes del contenedor server" hint="qué pedidos recibe">
          <div className="gtm-ids">
            {report.clients.map((c) => (
              <code key={c.name}>{c.name}</code>
            ))}
          </div>
        </Card>
      )}
    </section>
  );
}
