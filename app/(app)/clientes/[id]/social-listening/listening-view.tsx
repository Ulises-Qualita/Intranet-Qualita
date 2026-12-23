import { ActionLink } from "@/components/actions";
import { SyncStatus } from "@/components/sync-status";
import { Card, EmptyState, Kpi, KpiLocked, MissingIntegration } from "@/components/ui";
import { getConversationCriterion } from "@/lib/conversation-chat";
import { crmProviderLabel } from "@/lib/crm-shared";
import { prepareCrmView } from "@/lib/crm-sync";
import { type Client, crmPeriod, getLeads, getMetaCampaigns, metaAdResolver } from "@/lib/data";
import { integer, localDate, percent, shortDate } from "@/lib/format";
import { kommoChatAccess } from "@/lib/kommo";
import { type Period, periodPhrase, periodQuery } from "@/lib/period";
import { confusionStats, type ConfusionRow } from "@/lib/service-confusion";
import { criterionHash, getServiceChecks, MISSING_SQL } from "@/lib/service-confusion-ai";
import { NOT_ACTIVE } from "../conversaciones/conversaciones-view";
import { ListeningBar } from "./listening-bar";

const plural = (n: number, one: string, many: string) => `${integer(n)} ${n === 1 ? one : many}`;

function AdRow({ row }: { row: ConfusionRow }) {
  return (
    <tr>
      <td>
        <b title={row.name}>{row.name}</b>
      </td>
      <td data-label="Consultas" className="num">{integer(row.total)}</td>
      <td data-label="Confundidos" className="num">{integer(row.confused)}</td>
      <td data-label="Tasa" className="num">{percent(row.rate)}</td>
    </tr>
  );
}

// Social Listening (sub-solapa de Tracking; pedido 2026-12-17). Por ahora una sola
// métrica: la tasa de confusión de servicio, qué parte de las consultas pidió algo
// que el cliente no ofrece, en total y por anuncio. Necesita el texto de los chats
// (Chats API de Kommo: hoy, solo Arteplac) y los servicios del cliente, que se
// cargan en el criterio de Conversaciones. Solo muestra lo ya analizado: leer los
// chats con Claude se pide con el botón (app/api/listening).
export async function ListeningView({ c, range, seesMeta }: { c: Client; range: Period; seesMeta: boolean }) {
  if (!c.conn.crm) {
    return (
      <section className="view">
        <MissingIntegration kind="crm" client={c} internal />
      </section>
    );
  }

  const secrets = await prepareCrmView(c.id);
  if (secrets?.provider !== "kommo" || !secrets.kommo?.url) {
    return (
      <section className="view">
        <EmptyState label="No disponible">
          Social Listening lee las conversaciones de la Chats API de Kommo.
          {secrets ? ` Este cliente usa ${crmProviderLabel(secrets.provider)}.` : ""}
        </EmptyState>
      </section>
    );
  }

  const [access, criterion, checks, allLeads, campaigns] = await Promise.all([
    secrets.demo ? ("not_available" as const) : kommoChatAccess(secrets.kommo),
    getConversationCriterion(c.id),
    getServiceChecks(c.id),
    getLeads(c.id),
    // Solo para mostrar cada anuncio con su nombre de Meta: es un extra.
    c.conn.meta && seesMeta ? getMetaCampaigns(c.id, range).catch(() => []) : [],
  ]);
  if (access !== "ok") {
    return (
      <section className="view">
        <EmptyState label={access === "error" ? "Sin conexión" : "No activado"}>{NOT_ACTIVE[access]}</EmptyState>
      </section>
    );
  }
  if (!checks) {
    return (
      <section className="view">
        <EmptyState label="Pendiente">{MISSING_SQL}</EmptyState>
      </section>
    );
  }

  const hasServices = !!criterion.services.trim();
  const leads = crmPeriod(allLeads, range).leads;
  const stats = confusionStats(leads, checks, criterionHash(criterion), metaAdResolver(campaigns.flatMap((cp) => cp.ads)));
  const kommoUrl = secrets.kommo.url;
  const left = [
    stats.notInquiry &&
      `${plural(stats.notInquiry, "chat que no era una consulta", "chats que no eran consultas")} (proveedores, postventa, búsquedas de trabajo)`,
    stats.noChat && plural(stats.noChat, "lead sin mensajes guardados", "leads sin mensajes guardados"),
  ].filter(Boolean);

  return (
    <section className="view">
      <SyncStatus
        source={crmProviderLabel(secrets.provider)}
        at={secrets.synced_at}
        error={secrets.message_error ?? secrets.sync_error}
        internal
      />
      <ListeningBar
        key={periodQuery(range)}
        slug={c.slug}
        criterion={criterion}
        periodQuery={periodQuery(range)}
        pending={stats.pending}
        hasLeads={leads.length > 0}
      />

      {!hasServices ? (
        <EmptyState label="Falta el criterio">
          Cargá qué servicios ofrece {c.name} y cuáles no: con eso se decide si un lead se confundió.
        </EmptyState>
      ) : !leads.length ? (
        <EmptyState label="Sin datos">No entraron consultas {periodPhrase(range)}.</EmptyState>
      ) : stats.rate === null ? (
        <EmptyState label="Sin analizar">
          {stats.pending
            ? `Hay ${plural(stats.pending, "consulta", "consultas")} sin analizar ${periodPhrase(range)}.`
            : `Ninguna consulta ${periodPhrase(range)} tiene una conversación para analizar.`}
        </EmptyState>
      ) : (
        <>
          <div className="grid g3 mb-4">
            <Kpi
              hero
              label="Tasa de confusión de servicio"
              icon="target"
              value={percent(stats.rate)}
              sub={`${integer(stats.confused)} de ${plural(stats.total, "consulta", "consultas")} · ${range.label}`}
            />
            {stats.topics.length ? (
              <Kpi
                label="Lo que más piden por error"
                icon="chat"
                value={stats.topics[0].name}
                sub={stats.topics
                  .slice(0, 3)
                  .map((t) => `${t.name} (${integer(t.count)})`)
                  .join(" · ")}
              />
            ) : (
              <KpiLocked label="Lo que más piden por error" icon="chat" note="Nadie pidió un servicio que no ofrece" />
            )}
            <Kpi
              label="No dijeron qué buscaban"
              icon="users"
              value={integer(stats.unclear)}
              sub="Cuentan en el total, no como confundidos"
            />
          </div>

          <Card title="Confusión por anuncio" hint={`consultas creadas en el período · ${range.label}`} className="mb-4">
            <div className="table-wrap">
              <table className="ctable stacked short sl-table">
                <thead>
                  <tr>
                    <th>Anuncio</th>
                    <th>Consultas</th>
                    <th>Confundidos</th>
                    <th>Tasa</th>
                  </tr>
                </thead>
                <tbody>
                  {stats.byAd.map((row) => (
                    <AdRow key={row.name} row={row} />
                  ))}
                  {stats.noAd && <AdRow row={stats.noAd} />}
                </tbody>
              </table>
            </div>
            <p className="hint-text sl-note">
              La tasa es la parte de las consultas en las que la persona pidió algo que {c.name} no ofrece. Con pocas
              consultas, un solo caso la mueve mucho.
              {left.length > 0 && ` Quedan afuera de la cuenta ${left.join(" y ")}.`}
            </p>
          </Card>

          <Card title="Quiénes se confundieron" hint={plural(stats.cases.length, "lead", "leads")}>
            {stats.cases.length ? (
              <div className="table-wrap">
                <table className="ctable stacked">
                  <thead>
                    <tr>
                      <th>Lead</th>
                      <th>Pidió</th>
                      <th>Lo que escribió</th>
                      <th>Anuncio</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {stats.cases.map((k) => (
                      <tr key={k.leadId}>
                        <td>
                          <div className="cl-cell">
                            <div>
                              <b>{k.name}</b>
                              <span>{shortDate(localDate(k.createdAt))}</span>
                            </div>
                          </div>
                        </td>
                        <td data-label="Pidió">{k.requested}</td>
                        <td data-label="Lo que escribió">{k.evidence ? `“${k.evidence}”` : "—"}</td>
                        <td data-label="Anuncio" className="sl-ad">{k.ad ?? "Sin anuncio"}</td>
                        <td>
                          <ActionLink icon="chat" href={`${kommoUrl}/leads/detail/${k.leadId}`} external>
                            Ver en Kommo
                          </ActionLink>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <EmptyState label="Sin casos">Ninguna consulta analizada pidió algo que el cliente no ofrece.</EmptyState>
            )}
          </Card>
        </>
      )}
    </section>
  );
}
