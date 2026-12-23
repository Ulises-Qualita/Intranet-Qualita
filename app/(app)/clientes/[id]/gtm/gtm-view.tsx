import { Checks } from "@/components/checks";
import { Icon } from "@/components/icons";
import { SyncStatus } from "@/components/sync-status";
import { Card, ConnectState, EmptyState, Kpi, Pill } from "@/components/ui";
import type { Client } from "@/lib/data";
import { integer, localDate, relativeTime, shortDate } from "@/lib/format";
import { findGa4Property, getGa4MeasurementIds, getGa4WeekEvents, listGa4Properties } from "@/lib/ga4";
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
import { CONVERSION_PLATFORMS, conversionMatrix, type Ga4Side, gtmChecks, installed, outsideContacts, PLATFORM_LABEL } from "@/lib/measurement";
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

// Lo que sabe GA4 de la propiedad vinculada a este cliente, para cruzarlo con el
// contenedor. null si no está vinculada o no se pudo leer: la revisión sigue sin eso.
async function ga4Side(client: Client, report: GtmReport): Promise<Ga4Side | null> {
  const { connected, accountRef } = client.integrations.ga4;
  if (!connected || !accountRef) return null;
  try {
    const [measurementIds, events, all] = await Promise.all([
      getGa4MeasurementIds(accountRef),
      getGa4WeekEvents(accountRef),
      listGa4Properties().catch(() => []),
    ]);
    const sends = installed(report.tags).ga4;
    const wrong = sends?.length && !sends.some((id) => measurementIds.includes(id));
    const actual = wrong ? await findGa4Property(sends).catch(() => null) : null;
    return {
      property: all.find((p) => p.property === accountRef)?.name ?? accountRef,
      measurementIds,
      events,
      actual: actual ? `${actual.name} · ${actual.property.replace("properties/", "")}` : null,
    };
  } catch (e) {
    console.error("[gtm] ga4", e);
    return null;
  }
}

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
  const unused = report.triggers.filter((t) => t.tags === 0);
  const changes = report.pending?.reduce((a, w) => a + w.changes.length, 0) ?? 0;
  const conflicts = report.pending?.reduce((a, w) => a + w.conflicts, 0) ?? 0;
  const server = container?.kind === "server";
  // Un contenedor server recibe del web: la revisión de etiquetas no aplica.
  const ga4 = server ? null : await ga4Side(client, report);
  const checks = server ? [] : gtmChecks(report.tags, ga4);
  const outside = outsideContacts(report.tags, ga4);
  const platforms = installed(report.tags);
  const conversions = conversionMatrix(report.tags);
  const problems = checks.filter((c) => c.tone !== "ok").length;
  const conditions = new Map(report.triggers.map((t) => [t.name, t.condition]));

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
          sub={paused ? `de ${integer(report.tags.length)} · ${integer(paused)} pausadas` : "ninguna pausada"}
          hero
        />
        <Kpi
          label="Conversiones que mide"
          icon="target"
          value={integer(conversions.length)}
          sub={conversions.length ? "que llegan a alguna plataforma" : "ninguna etiqueta manda conversiones"}
        />
        <Kpi
          label="Sin publicar"
          icon="pencil"
          value={report.pending === null ? "—" : integer(changes)}
          sub={changes ? "cambios en el espacio de trabajo" : "todo está publicado"}
        />
        <Kpi
          label="Versión publicada"
          icon="calendar"
          value={report.live.id ? `v${report.live.id}` : "—"}
          sub={report.live.at ? `creada ${relativeTime(report.live.at)}` : (report.live.name ?? "")}
        />
      </div>

      {!server && (
        <>
          <Card
            title="Revisión"
            hint={problems ? `${integer(problems)} para revisar` : "sin problemas"}
            className="mb-4"
          >
            <Checks checks={checks} />
          </Card>

          <Card title="Qué mide y a dónde llega" hint="etiquetas activas" className="mb-4">
            <div className="table-wrap">
              <table className="ctable stacked gtm-matrix">
                <thead>
                  <tr>
                    <th>Acción</th>
                    {CONVERSION_PLATFORMS.map((p) => (
                      <th key={p}>{PLATFORM_LABEL[p]}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>
                      <b>Visitas al sitio</b>
                      <small>la etiqueta base de cada plataforma</small>
                    </td>
                    {CONVERSION_PLATFORMS.map((p) => (
                      <td data-label={PLATFORM_LABEL[p]} key={p}>
                        {platforms[p] ? (
                          <>
                            <Pill variant="activo">Instalado</Pill>
                            <small>{platforms[p].join(", ")}</small>
                          </>
                        ) : (
                          <span className="muted">No está</span>
                        )}
                      </td>
                    ))}
                  </tr>
                  {conversions.map((c) => (
                    <tr key={c.trigger}>
                      <td>
                        <b>{c.trigger}</b>
                        {conditions.get(c.trigger) && <small>{conditions.get(c.trigger)}</small>}
                      </td>
                      {CONVERSION_PLATFORMS.map((p) => (
                        <td data-label={PLATFORM_LABEL[p]} key={p}>
                          {c[p].length ? (
                            <>
                              <Pill variant="activo">Llega</Pill>
                              <small>{c[p].join(", ")}</small>
                            </>
                          ) : p === "ga4" && outside.length ? (
                            <>
                              <Pill variant="activo">Por fuera de GTM</Pill>
                              <small>{outside.join(", ")}</small>
                            </>
                          ) : (
                            <span className="muted">No llega</span>
                          )}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {platforms.google && (
              <p className="seo-note">
                Además carga la etiqueta de Google <b>{platforms.google.join(", ")}</b>, que puede mandar a GA4 o Google Ads según
                cómo esté configurada: desde GTM no se ve a cuál.
              </p>
            )}
          </Card>
        </>
      )}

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
              {report.live.at && <span> · creada el {shortDate(localDate(report.live.at))}</span>}
            </p>
            {report.live.description && <p className="seo-note">{report.live.description}</p>}
            <p>
              {integer(report.triggers.length)} {report.triggers.length === 1 ? "activador" : "activadores"}
              {unused.length > 0 && <span> · sin usar: {unused.map((u) => u.name).join(", ")}</span>}
            </p>
            <p>
              {integer(report.variables.length)} {report.variables.length === 1 ? "variable propia" : "variables propias"}
              <span> · {integer(report.builtIns)} integradas</span>
            </p>
          </div>
        </Card>
      </div>

      <Card title="Etiquetas" hint={`${integer(report.tags.length)} en la versión publicada`} className="mb-4">
        {report.tags.length ? (
          <>
            <div className="table-wrap">
              <table className="ctable stacked">
                <thead>
                  <tr>
                    <th>Etiqueta</th>
                    <th>Plataforma</th>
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
                      <td data-label="Plataforma">{t.platform === "otra" ? <span className="muted">—</span> : PLATFORM_LABEL[t.platform]}</td>
                      <td data-label="Tipo">{gtmTypeName(GTM_TAG_TYPES, t.type)}</td>
                      <td data-label="Se activa con">
                        {t.firing.length ? t.firing.join(", ") : <span className="muted">Ninguno</span>}
                        {t.blocking.length > 0 && <span className="muted"> · bloquea: {t.blocking.join(", ")}</span>}
                      </td>
                      <td data-label="Estado">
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
          </>
        ) : (
          <EmptyState label="Sin datos">La versión publicada no tiene etiquetas.</EmptyState>
        )}
      </Card>

      <div className="grid g2 mb-4">
        <Card title="Activadores" hint={`${integer(report.triggers.length)} ${report.triggers.length === 1 ? "propio" : "propios"}`}>
          {report.triggers.length ? (
            <div className="table-wrap">
              <table className="ctable stacked">
                <thead>
                  <tr>
                    <th>Activador</th>
                    <th>Condición</th>
                    <th className="num">Etiquetas</th>
                  </tr>
                </thead>
                <tbody>
                  {report.triggers.map((t) => (
                    <tr key={t.id}>
                      <td className="seo-page" title={t.name}>
                        {t.name}
                      </td>
                      <td data-label="Condición">{t.condition || gtmTypeName(GTM_TRIGGER_TYPES, t.type)}</td>
                      <td data-label="Etiquetas" className="num">{t.tags ? integer(t.tags) : <span className="muted">0</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState label="Sin datos">Solo usa los activadores integrados.</EmptyState>
          )}
        </Card>
        <Card title="Variables" hint={`${integer(report.variables.length)} ${report.variables.length === 1 ? "propia" : "propias"}`}>
          {report.variables.length ? (
            <div className="table-wrap">
              <table className="ctable stacked">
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
                      <td data-label="Tipo">{gtmTypeName(GTM_VARIABLE_TYPES, v.type)}</td>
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
