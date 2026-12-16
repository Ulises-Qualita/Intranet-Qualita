import Link from "next/link";
import { LineChart } from "@/components/charts";
import { Icon } from "@/components/icons";
import { SyncStatus } from "@/components/sync-status";
import { Card, ConnectState, EmptyState, Kpi } from "@/components/ui";
import { type Better, compare } from "@/lib/compare";
import type { Client } from "@/lib/data";
import { compact, integer, orDash, percent, shortDate } from "@/lib/format";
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
  getGa4Report,
  listGa4Properties,
} from "@/lib/ga4";
import { type Period, periodPhrase } from "@/lib/period";
import { GoogleRefresh } from "../google-picker";

const range = (since: string, until: string) => (since === until ? shortDate(since) : `${shortDate(since)} – ${shortDate(until)}`);

function duration(seconds: number) {
  const m = Math.floor(seconds / 60);
  const s = Math.round(seconds % 60);
  return m ? `${m} min ${String(s).padStart(2, "0")} s` : `${s} s`;
}

// Barras horizontales: sesiones y eventos clave por canal o dispositivo.
function Share({ rows, name }: { rows: Ga4Row[]; name: (key: string) => string }) {
  const top = Math.max(1, ...rows.map((r) => r.sessions));
  return (
    <div className="seo-big">
      <div className="seo-big-row head" aria-hidden>
        <span className="lbl" />
        <span />
        <span className="vol">Sesiones</span>
        <span className="pos">Ev. clave</span>
      </div>
      {rows.map((r) => (
        <div
          key={r.key}
          className="seo-big-row"
          title={`${name(r.key)}: ${integer(r.sessions)} sesiones, ${integer(r.users)} usuarios, ${integer(r.keyEvents)} eventos clave`}
        >
          <span className="lbl">{name(r.key)}</span>
          <div className="track">
            <div className="bar" style={{ width: `${Math.max(2, (r.sessions / top) * 100)}%` }} />
          </div>
          <b className="vol">{integer(r.sessions)}</b>
          <span className="pos">{r.keyEvents ? integer(r.keyEvents) : "—"}</span>
        </div>
      ))}
    </div>
  );
}

function RowsTable({ rows, first }: { rows: Ga4Row[]; first: string }) {
  return (
    <div className="table-wrap">
      <table className="ctable">
        <thead>
          <tr>
            <th>{first}</th>
            <th className="num">Sesiones</th>
            <th className="num">Usuarios</th>
            <th className="num">Interacción</th>
            <th className="num">Eventos clave</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key}>
              <td className="seo-page" title={r.key}>
                {r.key || "(sin dato)"}
              </td>
              <td className="num">{integer(r.sessions)}</td>
              <td className="num">{integer(r.users)}</td>
              <td className="num">{orDash(r.engagementRate, (v) => percent(v, 0))}</td>
              <td className="num">{r.keyEvents ? integer(r.keyEvents) : <span className="muted">—</span>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// Solapa GA4 (Tracking, solo equipo): el tráfico del sitio según Google Analytics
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
  try {
    report = await getGa4Report(property, period);
  } catch (e) {
    console.error("[ga4] report", e);
    error = ga4ErrorMessage(e);
  }
  const names = await namesP;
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
  const versus = `vs. ${report.previous.label}`;
  const change = (key: keyof Ga4Metrics, better: Better, format: (v: number) => string) =>
    before ? compare(totals[key], before[key], { better, format, versus: `Antes (${report.previous.label})` }) : null;
  const keyRate = totals.sessions ? (totals.keyEvents / totals.sessions) * 100 : null;

  return (
    <section className="view">
      {status}

      <h2 className="seo-section">
        Tráfico del sitio
        <span>{shown}</span>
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
        <Kpi
          label="Eventos clave"
          icon="target"
          value={compact(totals.keyEvents)}
          sub={keyRate !== null ? `${percent(keyRate)} de las sesiones` : "conversiones marcadas en GA4"}
          change={change("keyEvents", "up", integer)}
          versus={versus}
        />
        <Kpi
          label="Tasa de interacción"
          icon="eye"
          value={orDash(totals.engagementRate, (v) => percent(v, 0))}
          sub={totals.avgDuration !== null ? `${duration(totals.avgDuration)} por sesión` : "sesiones con interacción"}
          change={change("engagementRate", "up", (v) => percent(v, 0))}
          versus={versus}
        />
      </div>

      {report.daily.length > 1 && (
        <div className="grid g2 mb-4">
          <Card title="Sesiones por día" hint={shown}>
            <LineChart
              id="ga4-sessions"
              labels={report.daily.map((d) => shortDate(d.date))}
              series={[{ label: "Sesiones", data: report.daily.map((d) => d.sessions), color: "#B50CC5", fillOpacity: 0.18 }]}
            />
          </Card>
          <Card title="Eventos clave por día" hint={shown}>
            {totals.keyEvents ? (
              <LineChart
                id="ga4-key-events"
                labels={report.daily.map((d) => shortDate(d.date))}
                series={[{ label: "Eventos clave", data: report.daily.map((d) => d.keyEvents), color: "#FE6F61", fillOpacity: 0.2 }]}
              />
            ) : (
              <EmptyState label="Sin datos">
                Ningún evento clave {periodPhrase(period)}. Se marcan en GA4 → Administrar → Eventos clave.
              </EmptyState>
            )}
          </Card>
        </div>
      )}

      <div className="grid g-2-1 items-stretch mb-4">
        <Card title="Canales" hint="de dónde llegan las sesiones" className="seo-big-card">
          <Share rows={report.channels} name={(k) => GA4_CHANNELS[k] ?? k} />
        </Card>
        <Card title="Eventos clave" hint="por nombre">
          {report.keyEvents.length ? (
            <div className="seo-big">
              {report.keyEvents.map((e) => (
                <div key={e.name} className="seo-big-row" title={`${e.name}: ${integer(e.count)}`}>
                  <span className="lbl">{e.name}</span>
                  <div className="track">
                    <div className="bar" style={{ width: `${Math.max(2, (e.count / report.keyEvents[0].count) * 100)}%` }} />
                  </div>
                  <b className="vol">{integer(e.count)}</b>
                  <span className="pos" />
                </div>
              ))}
            </div>
          ) : (
            <EmptyState label="Sin datos">Ningún evento clave {periodPhrase(period)}.</EmptyState>
          )}
        </Card>
      </div>

      <Card title="Fuente / medio" hint={`las ${report.sources.length} con más sesiones`} className="mb-4">
        <RowsTable rows={report.sources} first="Fuente / medio" />
      </Card>

      <Card title="Páginas de destino" hint={`las ${report.landings.length} con más sesiones`} className="mb-4">
        <RowsTable rows={report.landings} first="Página" />
      </Card>

      <div className="grid g2 mb-4">
        <Card title="Dispositivos" hint="sesiones por dispositivo">
          <Share rows={report.devices} name={(k) => GA4_DEVICES[k] ?? k} />
        </Card>
      </div>
    </section>
  );
}
