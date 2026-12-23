import Link from "next/link";
import { LineChart } from "@/components/charts";
import { Checks } from "@/components/checks";
import { Icon } from "@/components/icons";
import { SyncStatus } from "@/components/sync-status";
import { Card, ConnectState, EmptyState, Kpi, KpiLocked, Pill } from "@/components/ui";
import { type Better, compare } from "@/lib/compare";
import { type Client, getGadsCampaigns } from "@/lib/data";
import { compact, integer, orDash, pastDays, percent, shortDate, TODAY_NOTE } from "@/lib/format";
import {
  GA4_CHANNELS,
  GA4_DEVICES,
  type Ga4Metrics,
  type Ga4Report,
  type Ga4Row,
  ga4Configured,
  ga4ErrorMessage,
  ga4PropertyId,
  ga4Url,
  getGa4Active,
  getGa4Report,
  listGa4Properties,
} from "@/lib/ga4";
import { ga4Checks } from "@/lib/measurement";
import { type Period, periodPhrase } from "@/lib/period";
import { GoogleRefresh } from "../google-picker";

const range = (since: string, until: string) => (since === until ? shortDate(since) : `${shortDate(since)} – ${shortDate(until)}`);

function duration(seconds: number) {
  const m = Math.floor(seconds / 60);
  const s = Math.round(seconds % 60);
  return m ? `${m} min ${String(s).padStart(2, "0")} s` : `${s} s`;
}

const VISITORS: Record<string, string> = { new: "Primera visita", returning: "Ya había entrado" };
// Sesiones desde las que se muestra el mapa de día y hora.
const MIN_FOR_HOURS = 100;
const DAYS = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];
const WEEK = [1, 2, 3, 4, 5, 6, 0];

const rateOf = (r: { sessions: number; contacts: number }) => (r.sessions ? (r.contacts / r.sessions) * 100 : null);

// Barras horizontales: sesiones por canal, dispositivo, ciudad… y, si GA4 recibe
// contactos, cuántos trajo cada uno.
function Share({ rows, name, contacts }: { rows: Ga4Row[]; name: (key: string) => string; contacts: boolean }) {
  const top = Math.max(1, ...rows.map((r) => r.sessions));
  return (
    <div className="seo-big">
      <div className="seo-big-row head" aria-hidden>
        <span className="lbl" />
        <span className="track" style={{ background: "none" }} />
        <span className="vol">Sesiones</span>
        <span className="pos">{contacts ? "Contactos" : ""}</span>
      </div>
      {rows.map((r) => (
        <div
          key={r.key}
          className="seo-big-row"
          title={`${name(r.key)}: ${integer(r.sessions)} sesiones${contacts ? `, ${integer(r.contacts)} con contacto (${orDash(rateOf(r), percent)})` : ""}`}
        >
          <span className="lbl">{name(r.key)}</span>
          <div className="track">
            <div className="bar" style={{ width: `${Math.max(2, (r.sessions / top) * 100)}%` }} />
          </div>
          <b className="vol">{integer(r.sessions)}</b>
          {contacts ? <span className="pos">{r.contacts ? integer(r.contacts) : "—"}</span> : <span />}
        </div>
      ))}
    </div>
  );
}

function RowsTable({ rows, first, name = (k) => k, contacts }: { rows: Ga4Row[]; first: string; name?: (key: string) => string; contacts: boolean }) {
  return (
    <div className="table-wrap">
      <table className="ctable stacked short">
        <thead>
          <tr>
            <th>{first}</th>
            <th className="num">Sesiones</th>
            <th className="num">Interacción</th>
            {contacts && <th className="num">Contactos</th>}
            {contacts && <th className="num">Tasa de contacto</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key}>
              <td className="seo-page" title={r.key}>
                {name(r.key) || "(sin dato)"}
              </td>
              <td data-label="Sesiones" className="num">{integer(r.sessions)}</td>
              <td data-label="Interacción" className="num">{orDash(r.engagementRate, (v) => percent(v, 0))}</td>
              {contacts && <td data-label="Contactos" className="num">{r.contacts ? integer(r.contacts) : <span className="muted">—</span>}</td>}
              {contacts && <td data-label="Tasa de contacto" className="num">{r.contacts ? orDash(rateOf(r), percent) : <span className="muted">—</span>}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// De la visita al contacto: cada paso sobre el total de sesiones.
function Path({ report }: { report: Ga4Report }) {
  const { totals, formStarts, contacts } = report;
  const steps = [
    { label: "Sesiones", value: totals.sessions },
    { label: "Con interacción", value: totals.engaged },
    ...(formStarts ? [{ label: "Empezó un formulario", value: formStarts }] : []),
    ...(contacts.names.length ? [{ label: "Contacto", value: totals.contacts }] : []),
  ];
  return (
    <>
      <div className="seo-big">
        {steps.map((s) => {
          const share = (s.value / totals.sessions) * 100;
          return (
            <div key={s.label} className="seo-big-row" title={`${s.label}: ${integer(s.value)} (${percent(share)} de las sesiones)`}>
              <span className="lbl">{s.label}</span>
              <div className="track">
                <div className="bar" style={{ width: `${Math.max(1, share)}%` }} />
              </div>
              <b className="vol">{integer(s.value)}</b>
              <span className="pos">{percent(share, share < 10 ? 1 : 0)}</span>
            </div>
          );
        })}
      </div>
      <p className="seo-note">
        {contacts.names.length ? (
          <>
            Contacto = sesiones con <b>{contacts.names.join(", ")}</b>.
          </>
        ) : (
          "Falta el último paso: a GA4 no le llega ningún evento de contacto."
        )}
      </p>
    </>
  );
}

// Sesiones por día y hora: más intenso, más sesiones (un solo color).
function Hours({ hours }: { hours: Ga4Report["hours"] }) {
  const by = new Map(hours.map((h) => [`${h.day}-${h.hour}`, h.sessions]));
  const peak = hours.reduce((a, b) => (b.sessions > a.sessions ? b : a), hours[0]);
  const top = Math.max(1, peak?.sessions ?? 0);
  return (
    <>
      <div className="ga4-hours" role="img" aria-label={`Sesiones por día y hora. El pico es el ${DAYS[peak.day].toLowerCase()} a las ${peak.hour} h, con ${integer(peak.sessions)}.`}>
        {WEEK.map((day) => (
          <div key={day} className="ga4-hours-row">
            <span>{DAYS[day].slice(0, 3)}</span>
            {Array.from({ length: 24 }, (_, hour) => {
              const v = by.get(`${day}-${hour}`) ?? 0;
              return (
                <i
                  key={hour}
                  title={`${DAYS[day]} ${hour} h: ${integer(v)} ${v === 1 ? "sesión" : "sesiones"}`}
                  style={v ? { background: `color-mix(in srgb, var(--magenta) ${Math.round(15 + (v / top) * 85)}%, var(--surface-2))` } : undefined}
                />
              );
            })}
          </div>
        ))}
        <div className="ga4-hours-row axis">
          <span />
          {Array.from({ length: 24 }, (_, h) => (
            <em key={h}>{h % 6 === 0 ? h : ""}</em>
          ))}
        </div>
      </div>
      <p className="seo-note">
        Pico: <b>{DAYS[peak.day].toLowerCase()} a las {peak.hour} h</b>, con {integer(peak.sessions)} {peak.sessions === 1 ? "sesión" : "sesiones"}.
      </p>
    </>
  );
}

// Solapa GA4 (Web, solo equipo): el tráfico del sitio según Google Analytics
// 4 en el período del encabezado, comparado con el anterior. Sin loading.tsx.
export async function Ga4View({ client, period }: { client: Client; period: Period }) {
  if (!ga4Configured()) {
    return (
      <section className="view">
        <EmptyState label="Pendiente">
          Falta la cuenta de servicio de Google (GOOGLE_SERVICE_ACCOUNT_EMAIL y GOOGLE_SERVICE_ACCOUNT_KEY).
        </EmptyState>
      </section>
    );
  }
  const state = client.integrations.ga4;
  if (!state.connected || !state.accountRef) {
    return (
      <section className="view">
        <ConnectState kind="ga4" client={client} />
      </section>
    );
  }
  const property = state.accountRef;

  let report: Ga4Report | null = null;
  let error: string | null = null;
  // El nombre de la propiedad sale de la lista (guardada unas horas); si falla, el ID.
  const namesP = listGa4Properties().catch(() => []);
  const activeP = getGa4Active(property).catch(() => null);
  try {
    report = await getGa4Report(property, period);
  } catch (e) {
    console.error("[ga4] report", e);
    error = ga4ErrorMessage(e);
  }
  const [names, active] = await Promise.all([namesP, activeP]);
  const name = names.find((p) => p.property === property)?.name ?? `Propiedad ${ga4PropertyId(property)}`;

  const status = (
    <SyncStatus source={`GA4 · ${name}`} live error={error} internal>
      <a className="btn-secondary" href={ga4Url(property)} target="_blank" rel="noreferrer">
        <Icon name="arrow-out" size={15} strokeWidth={2} />
        Abrir en GA4
      </a>
      <GoogleRefresh kind="ga4" />
    </SyncStatus>
  );

  if (!report) return <section className="view">{status}</section>;

  const { totals, previousTotals: before } = report;
  if (!totals.sessions) {
    return (
      <section className="view">
        {status}
        <EmptyState label="Sin datos">
          GA4 no registra sesiones en esta propiedad {periodPhrase(period)}. Si el sitio tiene visitas, revisá en la solapa{" "}
          <Link href={`/clientes/${client.slug}/gtm`}>GTM</Link> que la etiqueta de GA4 esté publicada y apunte a esta
          propiedad.
        </EmptyState>
      </section>
    );
  }

  const shown = range(report.current.since, report.current.until);
  // El gráfico sin el día de hoy (a medias): los totales sí lo cuentan.
  const chartDays = pastDays(report.daily, (d) => d.date);
  const versus = `vs. ${report.previous.label}`;
  const change = (key: keyof Ga4Metrics, better: Better, format: (v: number) => string) =>
    before ? compare(totals[key], before[key], { better, format, versus: `Antes (${report.previous.label})` }) : null;
  const contacts = report.contacts.names.length > 0;
  const contactRate = rateOf(totals);
  const checks = ga4Checks({
    since: report.current.since,
    sessions: totals.sessions,
    firstDay: before ? null : (report.daily[0]?.date ?? null),
    contacts: report.contacts,
    hosts: report.hosts,
    unpaid: report.unpaid,
  });
  // Google Ads manda el ID de la campaña: se muestra el nombre guardado de la
  // solapa GADS, si quien mira tiene esa área (la RLS vuelve a validarlo).
  const numeric = report.campaigns.some((c) => /^\d+$/.test(c.key));
  const gads = numeric && client.integrations.google_ads.connected ? await getGadsCampaigns(client.id, period).catch(() => []) : [];
  const gadsNames = new Map(gads.map((c) => [c.id, c.name]));
  const campaigns = report.campaigns.filter((c) => c.key && !c.key.startsWith("("));

  return (
    <section className="view">
      {status}

      <h2 className="seo-section">
        Tráfico del sitio
        <span>
          {shown}
          {active !== null && ` · ${active === 1 ? "1 persona" : `${integer(active)} personas`} en el sitio en los últimos 30 minutos`}
        </span>
      </h2>
      <div className="grid g4 mb-4">
        <Kpi
          label="Sesiones"
          icon="globe"
          value={compact(totals.sessions)}
          sub={`${integer(totals.views)} páginas vistas`}
          hero
          change={change("sessions", "up", integer)}
          versus={versus}
        />
        <Kpi
          label="Usuarios"
          icon="users"
          value={compact(totals.users)}
          sub={`${integer(totals.newUsers)} nuevos`}
          change={change("users", "up", integer)}
          versus={versus}
        />
        {contacts ? (
          <Kpi
            label="Contactos"
            icon="target"
            value={integer(totals.contacts)}
            sub={contactRate !== null ? `${percent(contactRate)} de las sesiones` : ""}
            change={change("contacts", "up", integer)}
            versus={versus}
          />
        ) : (
          <KpiLocked label="Contactos" icon="target" note="No llega ningún evento de contacto" />
        )}
        <Kpi
          label="Tasa de interacción"
          icon="eye"
          value={orDash(totals.engagementRate, (v) => percent(v, 0))}
          sub={totals.avgDuration !== null ? `${duration(totals.avgDuration)} por sesión` : "sesiones con interacción"}
          change={change("engagementRate", "up", (v) => percent(v, 0))}
          versus={versus}
        />
      </div>

      {checks.length > 0 && (
        <Card title="Para revisar" hint="qué le falta a la medición" className="mb-4">
          <Checks checks={checks} />
        </Card>
      )}

      <div className="grid g2 items-stretch mb-4">
        <Card title="Sesiones por día" hint={chartDays.length < report.daily.length ? `${shown} · ${TODAY_NOTE}` : shown}>
          {chartDays.length > 1 ? (
            <LineChart
              id="ga4-sessions"
              labels={chartDays.map((d) => shortDate(d.date))}
              series={[{ label: "Sesiones", data: chartDays.map((d) => d.sessions), color: "#B50CC5", fillOpacity: 0.18 }]}
            />
          ) : (
            <EmptyState label="Sin datos">Hace falta más de un día con datos para dibujar la evolución.</EmptyState>
          )}
        </Card>
        <Card title="De la visita al contacto" hint="% de las sesiones">
          <Path report={report} />
        </Card>
      </div>

      <h2 className="seo-section">De dónde llegan</h2>
      <div className="grid g2 items-stretch mb-4">
        <Card title="Canales" hint="como los agrupa GA4">
          <Share rows={report.channels} name={(k) => GA4_CHANNELS[k] ?? k} contacts={contacts} />
        </Card>
        <Card title="Ciudades" hint="las 10 con más sesiones">
          <Share rows={report.cities} name={(k) => (!k || k === "(not set)" ? "Sin identificar" : k)} contacts={contacts} />
        </Card>
      </div>

      {campaigns.length > 0 && (
        <Card title="Campañas" hint="según la UTM con la que llegó la visita" className="mb-4">
          <RowsTable rows={campaigns} first="Campaña" name={(k) => gadsNames.get(k) ?? k} contacts={contacts} />
        </Card>
      )}

      <Card title="Fuente / medio" hint={`las ${report.sources.length} con más sesiones`} className="mb-4">
        <RowsTable rows={report.sources} first="Fuente / medio" contacts={contacts} />
      </Card>

      <h2 className="seo-section">Qué hacen en el sitio</h2>
      <Card title="Páginas de entrada" hint="por dónde empieza la visita" className="mb-4">
        <RowsTable rows={report.landings} first="Página" name={(k) => (k === "(not set)" ? "Sin identificar" : k)} contacts={contacts} />
      </Card>

      <div className="grid g2 mb-4">
        <Card title="Páginas más vistas" hint="y cuánto tiempo les dedican">
          <div className="table-wrap">
            <table className="ctable stacked short">
              <thead>
                <tr>
                  <th>Página</th>
                  <th className="num">Vistas</th>
                  <th className="num">Tiempo por usuario</th>
                </tr>
              </thead>
              <tbody>
                {report.pages.map((p) => (
                  <tr key={p.path}>
                    <td className="seo-page" title={p.path}>
                      {p.path}
                    </td>
                    <td data-label="Vistas" className="num">{integer(p.views)}</td>
                    <td data-label="Tiempo por usuario" className="num">{orDash(p.seconds, duration)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
        <Card title="Eventos" hint="todo lo que el sitio manda a GA4">
          <div className="table-wrap">
            <table className="ctable stacked short">
              <thead>
                <tr>
                  <th>Evento</th>
                  <th className="num">Veces</th>
                  {before && <th className="num">Antes</th>}
                  <th className="num">Sesiones</th>
                </tr>
              </thead>
              <tbody>
                {report.events.slice(0, 20).map((e) => (
                  <tr key={e.name}>
                    <td>
                      <span className="ga4-event">
                        {e.name}
                        {report.contacts.names.includes(e.name) && <Pill variant="activo">Contacto</Pill>}
                      </span>
                    </td>
                    <td data-label="Veces" className="num">{integer(e.count)}</td>
                    {before && <td data-label="Antes" className="num">{integer(e.previous)}</td>}
                    <td data-label="Sesiones" className="num">{integer(e.sessions)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </div>

      <h2 className="seo-section">Quiénes son y cuándo entran</h2>
      <div className="grid g2 items-stretch mb-4">
        <Card title="Dispositivos y visitas" hint="sesiones">
          <Share rows={report.devices} name={(k) => GA4_DEVICES[k] ?? k} contacts={contacts} />
          <div className="ga4-split">
            <Share
              rows={report.visitors.filter((v) => v.key in VISITORS)}
              name={(k) => VISITORS[k]}
              contacts={contacts}
            />
          </div>
        </Card>
        <Card title="Día y hora" hint="sesiones, en la hora de la propiedad">
          {/* Con pocas sesiones en 168 celdas el patrón es ruido, y sin una semana
              entera los días sin medir parecen días sin visitas. */}
          {totals.sessions >= MIN_FOR_HOURS && report.daily.length >= 7 ? (
            <Hours hours={report.hours} />
          ) : (
            <EmptyState label="Pocos datos">Hacen falta al menos 7 días con datos y {MIN_FOR_HOURS} sesiones para ver un patrón.</EmptyState>
          )}
        </Card>
      </div>
    </section>
  );
}
