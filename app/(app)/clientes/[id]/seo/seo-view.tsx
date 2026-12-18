import { LineChart, StageBars } from "@/components/charts";
import { Icon } from "@/components/icons";
import { SyncStatus } from "@/components/sync-status";
import { Card, ConnectState, EmptyState, Kpi, Pill } from "@/components/ui";
import { type Better, compare } from "@/lib/compare";
import type { Client } from "@/lib/data";
import { compact, integer, localDate, orDash, percent, shortDate } from "@/lib/format";
import { type Period, periodPhrase } from "@/lib/period";
import {
  countryName,
  DEVICES,
  type GscMetrics,
  type GscReport,
  type GscRow,
  getSearchConsoleReport,
  GSC_AI_START,
  searchConsoleConfigured,
  searchConsoleErrorMessage,
  searchConsoleUrl,
  siteLabel,
} from "@/lib/search-console";
import { GscTable, type GscTableRow } from "./gsc-tables";
import { RefreshSearchConsole } from "./refresh-button";

// El camino de una URL, para la tabla de páginas.
function pagePath(url: string) {
  try {
    const parsed = new URL(url);
    return parsed.pathname + parsed.search || "/";
  } catch {
    return url;
  }
}

const INCOMPLETE_NOTE = "sin los días que Google todavía procesa";
const decimal = (n: number) => n.toLocaleString("es-AR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const range = (since: string, until: string) => (since === until ? shortDate(since) : `${shortDate(since)} – ${shortDate(until)}`);

const toRow = (r: GscRow, label = r.key, url?: string): GscTableRow => ({
  key: r.key,
  label,
  url,
  clicks: r.clicks,
  impressions: r.impressions,
  ctr: r.ctr,
  position: r.position,
  change: r.prevPosition !== null && r.position !== null ? r.prevPosition - r.position : null,
});

// Barras horizontales con el reparto de clics (dispositivos, países).
function Share({ rows, name }: { rows: GscRow[]; name: (key: string) => string }) {
  const total = rows.reduce((a, r) => a + r.clicks, 0);
  const top = Math.max(1, ...rows.map((r) => r.clicks));
  return (
    <div className="seo-big">
      <div className="seo-big-row head" aria-hidden>
        <span className="lbl" />
        <span />
        <span className="vol">Clics</span>
        <span className="pos">Parte</span>
      </div>
      {rows.map((r) => (
        <div
          key={r.key}
          className="seo-big-row"
          title={`${name(r.key)}: ${integer(r.clicks)} clics, ${integer(r.impressions)} impresiones`}
        >
          <span className="lbl">{name(r.key)}</span>
          <div className="track">
            <div className="bar" style={{ width: `${Math.max(2, (r.clicks / top) * 100)}%` }} />
          </div>
          <b className="vol">{integer(r.clicks)}</b>
          <span className="pos">{total ? percent((r.clicks / total) * 100, 0) : "—"}</span>
        </div>
      ))}
    </div>
  );
}

// Clics e impresiones en las funciones de IA de Google (AI Overviews y AI Mode,
// juntas: Search Console no las separa). Sin posición: la API no la da para IA.
function AiSection({ report, period, versus }: { report: GscReport; period: Period; versus: string }) {
  const ai = report.ai;
  const title = (hint?: string) => (
    <h2 className="seo-section">
      En las respuestas con IA de Google
      <span>{hint ?? "AI Overviews y AI Mode"}</span>
    </h2>
  );
  if (!ai) {
    return (
      <>
        {title()}
        <p className="muted seo-none mb-4">No se pudieron leer los datos de IA de Search Console.</p>
      </>
    );
  }
  if (!ai.available) {
    return (
      <>
        {title()}
        <EmptyState label="Sin datos">
          Search Console tiene los datos de IA desde el {shortDate(GSC_AI_START)} de {GSC_AI_START.slice(0, 4)}: este período es anterior.
        </EmptyState>
      </>
    );
  }

  const { totals, previousTotals: before } = ai;
  const shown = range(ai.since, report.current.until);
  const aiDays = ai.daily.filter((d) => d.date < report.incompleteFrom);
  const change = (key: keyof GscMetrics, format: (v: number) => string) =>
    before ? compare(totals[key], before[key], { better: "up", format, versus: `Antes (${report.previous.label})` }) : null;
  // Qué parte de las impresiones del sitio en Google fueron en las funciones de IA.
  const share = report.totals.impressions ? (totals.impressions / report.totals.impressions) * 100 : null;

  if (totals.impressions === 0) {
    return (
      <>
        {title(shown)}
        <EmptyState label="Sin datos">
          El sitio no apareció en AI Overviews ni en AI Mode {periodPhrase(period)}.
        </EmptyState>
      </>
    );
  }

  return (
    <>
      {title(`AI Overviews y AI Mode · ${shown}`)}
      <div className="grid g4 mb-4">
        <Kpi
          label="Clics desde IA"
          icon="sparkles"
          value={compact(totals.clicks)}
          sub="visitas desde AI Overviews y AI Mode"
          change={change("clicks", integer)}
          versus={versus}
        />
        <Kpi
          label="Impresiones en IA"
          icon="eye"
          value={compact(totals.impressions)}
          sub="veces que apareció en una respuesta con IA"
          change={change("impressions", integer)}
          versus={versus}
        />
        <Kpi
          label="CTR en IA"
          icon="target"
          value={orDash(totals.ctr, (v) => percent(v))}
          sub="clics sobre impresiones"
          change={change("ctr", (v) => percent(v))}
          versus={versus}
        />
        <Kpi
          label="Parte en IA"
          icon="search"
          value={orDash(share, (v) => percent(v))}
          sub="de las impresiones del sitio en Google"
        />
      </div>

      {aiDays.length > 1 && (
        <Card title="IA por día" hint={aiDays.length < ai.daily.length ? `${shown} · ${INCOMPLETE_NOTE}` : shown} className="mb-4">
          <LineChart
            id="gsc-ai"
            labels={aiDays.map((d) => shortDate(d.date))}
            series={[
              { label: "Impresiones", data: aiDays.map((d) => d.impressions), color: "#FE6F61", fillOpacity: 0.2 },
              { label: "Clics", data: aiDays.map((d) => d.clicks), color: "#B50CC5", fillOpacity: 0.18 },
            ]}
          />
        </Card>
      )}

      <div className="grid g2 mb-4">
        <Card title="Búsquedas con IA" hint={`${integer(ai.queries.length)} con impresiones`}>
          {ai.queries.length ? (
            <GscTable kind="query" ai rows={ai.queries.map((q) => toRow(q))} />
          ) : (
            <EmptyState label="Sin datos">Search Console no informa búsquedas con IA en este período.</EmptyState>
          )}
        </Card>
        <Card title="Páginas citadas por la IA" hint={`${integer(ai.pages.length)} con impresiones`}>
          {ai.pages.length ? (
            <GscTable kind="page" ai rows={ai.pages.map((p) => toRow(p, pagePath(p.key), p.key))} />
          ) : (
            <EmptyState label="Sin datos">Search Console no informa páginas en respuestas con IA en este período.</EmptyState>
          )}
        </Card>
      </div>
    </>
  );
}

// Solapa SEO: el rendimiento del sitio en la búsqueda de Google según Search
// Console, en el período del encabezado. Compartida con la cuenta del cliente
// (/mi-empresa/seo; pedido 2026-12-14), sin los botones del equipo. Sin
// loading.tsx, como las demás solapas con período.
export async function SeoView({ client, period, internal }: { client: Client; period: Period; internal: boolean }) {
  if (!searchConsoleConfigured()) {
    return (
      <section className="view">
        <EmptyState label="Pendiente">
          {internal
            ? "Falta la cuenta de servicio de Google (GOOGLE_SERVICE_ACCOUNT_EMAIL y GOOGLE_SERVICE_ACCOUNT_KEY)."
            : "Todavía no está disponible."}
        </EmptyState>
      </section>
    );
  }
  const state = client.integrations.search_console;
  if (!state.connected || !state.accountRef) {
    return (
      <section className="view">
        {internal ? (
          <ConnectState kind="search_console" client={client} />
        ) : (
          <EmptyState label="No conectado">Todavía no está conectado Search Console.</EmptyState>
        )}
      </section>
    );
  }
  const siteUrl = state.accountRef;

  let report: GscReport | null = null;
  let error: string | null = null;
  try {
    report = await getSearchConsoleReport(siteUrl, period);
  } catch (e) {
    console.error("[search-console] report", e);
    error = searchConsoleErrorMessage(e);
  }

  const status = (
    <SyncStatus source={`Search Console · ${siteLabel(siteUrl)}`} live error={error} internal={internal}>
      {internal && (
        <>
          <a className="btn-secondary" href={searchConsoleUrl(siteUrl)} target="_blank" rel="noreferrer">
            <Icon name="arrow-out" size={15} strokeWidth={2} />
            Abrir en Search Console
          </a>
          <RefreshSearchConsole />
        </>
      )}
    </SyncStatus>
  );

  if (!report) return <section className="view">{status}</section>;

  if (!report.lastDate) {
    return (
      <section className="view">
        {status}
        <EmptyState label="Sin datos">
          Search Console no registra búsquedas de este sitio {periodPhrase(period)}. Guarda los últimos 16 meses y los
          últimos dos o tres días todavía no están cerrados.
        </EmptyState>
      </section>
    );
  }

  const { totals, previousTotals: before } = report;
  const shown = range(report.current.since, report.current.until);
  const cut = report.current.until < period.until;
  // Los gráficos terminan antes del primer día que Google sigue procesando: esos
  // días vienen a medias y se veían como una caída. Los totales sí los cuentan.
  const chartDays = report.daily.filter((d) => d.date < report.incompleteFrom);
  const chartHint = chartDays.length < report.daily.length ? `${shown} · ${INCOMPLETE_NOTE}` : shown;
  const versus = `vs. ${report.previous.label}`;
  const change = (key: keyof GscMetrics, better: Better, format: (v: number) => string) =>
    before ? compare(totals[key], before[key], { better, format, versus: `Antes (${report.previous.label})` }) : null;

  const queries = report.queries;
  const at = (min: number, max: number) => queries.filter((q) => q.position !== null && q.position > min && q.position <= max).length;
  const buckets = [
    { name: "Top 3", value: at(0, 3.5) },
    { name: "4–10", value: at(3.5, 10.5) },
    { name: "11–20", value: at(10.5, 20.5) },
    { name: "21–50", value: at(20.5, 50.5) },
    { name: "+50", value: at(50.5, Infinity) },
  ];
  // Oportunidades: búsquedas donde ya aparece, pero de la cuarta posición para abajo
  // (hasta la segunda página). Subir unos lugares es donde más clics se ganan.
  const chances = queries
    .filter((q) => q.position !== null && q.position > 3.5 && q.position <= 20.5)
    .sort((a, b) => b.impressions - a.impressions)
    .slice(0, 8);
  const topImpressions = chances[0]?.impressions ?? 1;
  const chanceImpressions = queries
    .filter((q) => q.position !== null && q.position > 10.5 && q.position <= 20.5)
    .reduce((a, q) => a + q.impressions, 0);
  // Las búsquedas anónimas no vienen por consulta: lo que falta para el total.
  const listedClicks = queries.reduce((a, q) => a + q.clicks, 0);
  const hiddenShare = totals.clicks ? ((totals.clicks - listedClicks) / totals.clicks) * 100 : 0;

  const sitemaps = report.sitemaps ?? [];

  return (
    <section className="view">
      {status}

      <h2 className="seo-section">
        Rendimiento en Google
        <span>
          {shown}
          {cut ? ` · datos hasta el ${shortDate(report.current.until)}, Google los cierra con 2 o 3 días de demora` : ""}
        </span>
      </h2>
      <div className="grid g4 mb-4">
        <Kpi
          label="Clics"
          icon="arrow-out"
          value={compact(totals.clicks)}
          sub="visitas desde la búsqueda de Google"
          hero
          change={change("clicks", "up", integer)}
          versus={versus}
        />
        <Kpi
          label="Impresiones"
          icon="eye"
          value={compact(totals.impressions)}
          sub="veces que apareció en los resultados"
          change={change("impressions", "up", integer)}
          versus={versus}
        />
        <Kpi
          label="CTR"
          icon="target"
          value={orDash(totals.ctr, (v) => percent(v))}
          sub="clics sobre impresiones"
          change={change("ctr", "up", (v) => percent(v))}
          versus={versus}
        />
        <Kpi
          label="Posición promedio"
          icon="search"
          value={orDash(totals.position, decimal)}
          sub="en los resultados (1 = el primero)"
          change={change("position", "down", decimal)}
          versus={versus}
        />
      </div>

      {chartDays.length > 1 && (
        <div className="grid g2 mb-4">
          <Card title="Clics por día" hint={chartHint}>
            <LineChart
              id="gsc-clicks"
              labels={chartDays.map((d) => shortDate(d.date))}
              series={[{ label: "Clics", data: chartDays.map((d) => d.clicks), color: "#B50CC5", fillOpacity: 0.18 }]}
            />
          </Card>
          <Card title="Impresiones por día" hint={chartHint}>
            <LineChart
              id="gsc-impressions"
              labels={chartDays.map((d) => shortDate(d.date))}
              series={[{ label: "Impresiones", data: chartDays.map((d) => d.impressions), color: "#FE6F61", fillOpacity: 0.2 }]}
            />
          </Card>
        </div>
      )}

      <AiSection report={report} period={period} versus={versus} />

      <div className="grid g-2-1 items-stretch mb-4">
        <Card title="Oportunidades" hint="aparece, pero fuera del top 3" className="seo-big-card">
          {chances.length ? (
            <div className="seo-big">
              <div className="seo-big-row head" aria-hidden>
                <span className="lbl">Búsqueda</span>
                <span />
                <span className="vol">Impresiones</span>
                <span className="pos">Posición</span>
              </div>
              {chances.map((q) => (
                <div key={q.key} className="seo-big-row" title={`${q.key}: ${integer(q.impressions)} impresiones, ${integer(q.clicks)} clics`}>
                  <span className="lbl">{q.key}</span>
                  <div className="track">
                    <div className="bar" style={{ width: `${Math.max(2, (q.impressions / topImpressions) * 100)}%` }} />
                  </div>
                  <b className="vol">{integer(q.impressions)}</b>
                  <span className={`pos${q.position! <= 10.5 ? " top" : ""}`}>#{decimal(q.position!)}</span>
                </div>
              ))}
              <p className="seo-note seo-big-note">
                Las búsquedas en las que el sitio ya aparece entre la posición 4 y la 20, de más a menos impresiones. Casi
                todos los clics se los llevan los tres primeros resultados: subir unos lugares en estas es lo que más rinde.
                En color, las que ya están en la primera página.
              </p>
            </div>
          ) : (
            <EmptyState label="Sin datos">Ninguna búsqueda entre la posición 4 y la 20 {periodPhrase(period)}.</EmptyState>
          )}
        </Card>
        <Card title="Distribución" hint="búsquedas por posición" className="seo-dist">
          <StageBars stages={buckets} />
          {chanceImpressions > 0 && (
            <p className="seo-note">
              Las búsquedas en la segunda página (11–20) suman <b>{integer(chanceImpressions)}</b> impresiones.
            </p>
          )}
        </Card>
      </div>

      <Card title="Búsquedas" hint={`${integer(queries.length)} con impresiones · cambio de posición ${versus}`} className="mb-4">
        {queries.length ? (
          <>
            <GscTable kind="query" rows={queries.map((q) => toRow(q))} />
            {hiddenShare >= 5 && (
              <p className="seo-note">
                Google no muestra las búsquedas poco frecuentes por privacidad: el {percent(hiddenShare, 0)} de los clics
                viene de búsquedas que no aparecen en la lista.
              </p>
            )}
          </>
        ) : (
          <EmptyState label="Sin datos">Search Console no informa búsquedas en este período.</EmptyState>
        )}
      </Card>

      <Card title="Páginas" hint={`${integer(report.pages.length)} con impresiones`} className="mb-4">
        {report.pages.length ? (
          <GscTable kind="page" rows={report.pages.map((p) => toRow(p, pagePath(p.key), p.key))} />
        ) : (
          <EmptyState label="Sin datos">Search Console no informa páginas en este período.</EmptyState>
        )}
      </Card>

      <div className="grid g2 mb-4">
        <Card title="Dispositivos" hint="clics por dispositivo">
          {report.devices.length ? (
            <Share rows={report.devices} name={(k) => DEVICES[k] ?? k} />
          ) : (
            <EmptyState label="Sin datos">Sin clics en este período.</EmptyState>
          )}
        </Card>
        <Card title="Países" hint="de dónde buscan">
          {report.countries.length ? (
            <Share rows={report.countries.slice(0, 6)} name={countryName} />
          ) : (
            <EmptyState label="Sin datos">Sin clics en este período.</EmptyState>
          )}
        </Card>
      </div>

      <Card title="Sitemaps" hint={report.sitemaps ? `${sitemaps.length} enviados a Google` : undefined}>
        {!report.sitemaps ? (
          <p className="muted seo-none">No se pudieron leer los sitemaps.</p>
        ) : sitemaps.length === 0 ? (
          <EmptyState label="Pendiente">
            El sitio no tiene ningún sitemap enviado en Search Console. Enviarlo ayuda a que Google encuentre todas las
            páginas.
          </EmptyState>
        ) : (
          <div className="table-wrap">
            <table className="ctable">
              <thead>
                <tr>
                  <th>Sitemap</th>
                  <th>Estado</th>
                  <th>URLs</th>
                  <th>Última lectura de Google</th>
                </tr>
              </thead>
              <tbody>
                {sitemaps.map((s) => (
                  <tr key={s.path}>
                    <td className="seo-page" title={s.path}>
                      <a href={s.path} target="_blank" rel="noreferrer">
                        {pagePath(s.path)}
                      </a>
                      {s.index && <span className="seo-map">Índice</span>}
                    </td>
                    <td>
                      {s.errors > 0 ? (
                        <Pill variant="atencion">
                          {integer(s.errors)} {s.errors === 1 ? "error" : "errores"}
                        </Pill>
                      ) : s.pending ? (
                        <Pill variant="pendiente">Pendiente</Pill>
                      ) : s.warnings > 0 ? (
                        <Pill variant="warm">
                          {integer(s.warnings)} {s.warnings === 1 ? "advertencia" : "advertencias"}
                        </Pill>
                      ) : (
                        <Pill variant="activo">Correcto</Pill>
                      )}
                    </td>
                    <td className="num">{s.submitted !== null ? integer(s.submitted) : <span className="muted">—</span>}</td>
                    <td>{s.lastDownloaded ? localDate(s.lastDownloaded) : <span className="muted">Nunca</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </section>
  );
}
