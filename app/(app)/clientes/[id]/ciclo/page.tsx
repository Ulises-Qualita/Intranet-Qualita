import { notFound } from "next/navigation";
import { SyncStatus } from "@/components/sync-status";
import { Card, EmptyState, Kpi, KpiLocked, MissingIntegration, NoAccess } from "@/components/ui";
import { getAreaSession } from "@/lib/auth";
import { getStageEvents } from "@/lib/crm-chats";
import { crmProviderLabel } from "@/lib/crm-shared";
import { leadJourneys, type LeadJourney, timeByStage, typicalMean } from "@/lib/crm-stages";
import { prepareCrmView, salesOutsideCrm } from "@/lib/crm-sync";
import { getClient, getLeads } from "@/lib/data";
import { integer, localDate, shortDate } from "@/lib/format";
import { periodPhrase, readPeriod } from "@/lib/period";

const plural = (n: number, one: string, many: string) => `${integer(n)} ${n === 1 ? one : many}`;

// Duraciones con las palabras enteras (pedido: "días" y "horas", no "d" y "h").
// Desde un día, solo días: con más de 12 horas sueltas se redondea para arriba
// (26 días 17 horas → 27 días) y si no, para abajo (pedido 2026-12-04).
function longDuration(seconds: number) {
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return plural(minutes, "minuto", "minutos");
  const hours = Math.round(seconds / 3600);
  if (hours < 24) return plural(hours, "hora", "horas");
  const days = Math.floor(hours / 24) + (hours % 24 > 12 ? 1 : 0);
  return plural(days, "día", "días");
}

type Typical = ReturnType<typeof typicalMean>;
const time = (t: Typical) => (t ? longDuration(t.mean) : "—");
// Cuántos valores atípicos quedaron afuera del promedio, para la aclaración.
const droppedNote = (t: Typical) => (t?.dropped ? ` · ${plural(t.dropped, "atípica", "atípicas")} afuera` : "");

// Ciclo de venta (sub-solapa de Tracking, solo equipo; pedido 2026-12-04): cuánto
// dura una venta, de la creación del lead a la fecha de venta, y cuánto pasan las
// oportunidades en cada etapa. El recorrido sale de leadJourneys de
// lib/crm-stages.ts (el mismo de crm_tiempos_etapas del agente): reloj corrido, y
// cada etapa suma las veces que la oportunidad volvió a ella, solo hasta el cierre.
// Siempre promedio, sin valores atípicos (typicalMean; pedido del usuario). Va por
// fecha de cierre: las cerradas en el período. Recorta por período: sin
// loading.tsx propio.
export default async function CicloPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ mes?: string; dias?: string; desde?: string; hasta?: string }>;
}) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const [session, c] = await Promise.all([getAreaSession("crm"), getClient(id)]);
  if (!session) return <NoAccess />;
  if (!c) notFound();
  if (!c.conn.crm) {
    return (
      <section className="view">
        <MissingIntegration kind="crm" client={c} internal />
      </section>
    );
  }

  const range = readPeriod(query);
  const secrets = await prepareCrmView(c.id);
  const [leads, events] = await Promise.all([getLeads(c.id), getStageEvents(c.id)]);

  const journeys = leadJourneys(leads, events ?? [], {
    wonStages: secrets?.won_stages,
    lostStages: secrets?.lost_stages,
  });
  const inRange = (iso: string) => {
    const day = localDate(iso);
    return day >= range.since && day <= range.until;
  };
  const closed = journeys.filter((j) => j.outcome !== "abierta" && j.closedAt && inRange(j.closedAt));
  const won = closed.filter((j) => j.outcome === "ganada");
  const lost = closed.filter((j) => j.outcome !== "ganada");
  const totals = (list: LeadJourney[]) => typicalMean(list.flatMap((j) => (j.totalSeconds === null ? [] : [j.totalSeconds])));
  const sale = totals(won);
  const lose = totals(lost);
  const salesOff = salesOutsideCrm(secrets);

  // Por etapa: solo las ventas concretadas (pedido 2026-12-04: el recorrido de una
  // venta, sin las perdidas), y de ellas las que tienen todo su recorrido en el historial.
  const measured = won.filter((j) => j.complete);
  const byStage = new Map<string, number[]>();
  for (const j of measured) {
    for (const [stage, t] of timeByStage(j)) {
      const list = byStage.get(stage);
      if (list) list.push(t.seconds);
      else byStage.set(stage, [t.seconds]);
    }
  }
  const order = secrets?.stage_order ?? [];
  const rank = (name: string) => (order.includes(name) ? order.indexOf(name) : order.length);
  const rows = [...byStage]
    // Las que atiende un bot (bot_stages, por cliente): el paso es instantáneo.
    .filter(([stage]) => !secrets?.bot_stages?.includes(stage))
    .sort(([a], [b]) => rank(a) - rank(b))
    .map(([stage, values]) => ({ stage, all: typicalMean(values) }));
  const longest = Math.max(1, ...rows.map((r) => r.all?.mean ?? 0));
  const historySince = events?.length ? shortDate(localDate(events[0].at)) : null;
  const periodo = range.label;

  return (
    <section className="view">
      <SyncStatus
        source={secrets ? crmProviderLabel(secrets.provider) : "CRM"}
        at={secrets?.synced_at}
        error={secrets?.sync_error}
        internal
      />

      <div className="grid g3 mb-4">
        {salesOff ? (
          <KpiLocked label="Duración promedio de una venta" icon="clock" note="Las ventas no se registran en el CRM" />
        ) : sale ? (
          <Kpi
            hero
            label="Duración promedio de una venta"
            icon="clock"
            value={longDuration(sale.mean)}
            sub={`De la entrada del lead a la venta · ${plural(won.length, "venta", "ventas")}${droppedNote(sale)}`}
          />
        ) : (
          <KpiLocked label="Duración promedio de una venta" icon="clock" note={`Sin ventas ${periodPhrase(range)}`} />
        )}
        {lose ? (
          <Kpi
            label="Promedio hasta perderse"
            icon="funnel"
            value={longDuration(lose.mean)}
            sub={`${plural(lost.length, "perdida o rechazada", "perdidas o rechazadas")}${droppedNote(lose)}`}
          />
        ) : (
          <KpiLocked label="Promedio hasta perderse" icon="funnel" note={`Ninguna perdida ${periodPhrase(range)}`} />
        )}
        <Kpi
          label="Oportunidades cerradas"
          icon="target"
          value={integer(closed.length)}
          sub={salesOff ? periodo : `${plural(won.length, "ganada", "ganadas")} · ${integer(lost.length)} perdidas o rechazadas`}
        />
      </div>

      <Card
        title="Tiempo promedio en cada etapa"
        hint={`solo ventas concretadas · ${plural(measured.length, "venta", "ventas")} · ${periodo}`}
        className="cycle-card"
      >
        {secrets?.stage_error && (
          <p className="form-error">No se pudo actualizar el historial de etapas: {secrets.stage_error}</p>
        )}
        {salesOff ? (
          <EmptyState label="Sin datos">
            Este cliente no registra las ventas en el CRM: no se puede medir el recorrido de una venta.
          </EmptyState>
        ) : events === null ? (
          <EmptyState label="Pendiente">Falta correr docs/sql/2026-10-22-crm-etapas.sql en Supabase.</EmptyState>
        ) : !events.length ? (
          <EmptyState label="Sin datos">Todavía no hay historial de etapas sincronizado para este cliente.</EmptyState>
        ) : !rows.length ? (
          <EmptyState label="Sin datos">
            Ninguna venta con todo su recorrido guardado se concretó {periodPhrase(range)}.
          </EmptyState>
        ) : (
          <>
            <div className="table-wrap">
              <table className="ctable cycle-table">
                <thead>
                  <tr>
                    <th>Etapa</th>
                    <th>Promedio</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => {
                    const width = Math.max(2, ((r.all?.mean ?? 0) / longest) * 100);
                    return (
                      <tr key={r.stage}>
                        <td>
                          <b title={r.stage}>{r.stage}</b>
                        </td>
                        <td className="num">{time(r.all)}</td>
                        <td className="bar-cell">
                          <div className="track">
                            <div className="bar" style={{ width: `${width}%`, backgroundSize: `${10000 / width}% 100%` }} />
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="hint-text chat-notes">
              Todos los tiempos son promedios sin valores atípicos: se dejan afuera los casos que se alejan mucho del resto
              (por ejemplo, un lead que quedó olvidado meses en una etapa), para que un par de casos raros no muevan el
              número. Reloj corrido: cuentan noches y fines de semana. Una venta se mide desde que entra el lead hasta la
              fecha de venta. Esta tabla cuenta <b>solo las ventas concretadas</b> {periodPhrase(range)} (no las perdidas ni
              las que siguen abiertas): cuánto estuvo cada venta en cada etapa antes de cerrarse, sumando las veces que
              volvió a la misma etapa.
              {!!secrets?.bot_stages?.length &&
                ` No se muestran las etapas que atiende un bot (${secrets.bot_stages.join(", ")}): el paso por ellas es instantáneo.`}
              {historySince && ` El historial de etapas arranca el ${historySince}: las oportunidades anteriores no entran en esta tabla.`}
              {secrets?.sales_sheet && " La fecha de venta sale de la planilla y no tiene hora, así que la duración tiene un margen de un día."}
            </p>
          </>
        )}
      </Card>
    </section>
  );
}
