import { SyncStatus } from "@/components/sync-status";
import { EmptyState, MissingIntegration } from "@/components/ui";
import { getChatEvents, getStageEvents } from "@/lib/crm-chats";
import { crmProviderLabel } from "@/lib/crm-shared";
import { prepareCrmView } from "@/lib/crm-sync";
import { type Client, getLeads } from "@/lib/data";
import type { Period } from "@/lib/period";
import { ChatMonitor } from "./chat-monitor";

// Tiempos de respuesta (sub-solapa de Tracking): cuánto tardan en
// contestar el chat según la etapa del lead. Estaba al final de la solapa CRM y se
// pasó acá a pedido (2026-12-04). Solo Kommo registra los mensajes.
// Recorta por período: sin loading.tsx propio (ver PERIOD_TABS en el layout).
// Compartida con la cuenta del cliente (/mi-empresa/tiempos; pedido 2026-12-14),
// que la ve si el equipo prende la solapa.
export async function TiemposView({ c, range, internal }: { c: Client; range: Period; internal: boolean }) {
  if (!c.conn.crm) {
    return (
      <section className="view">
        <MissingIntegration kind="crm" client={c} internal={internal} />
      </section>
    );
  }

  const secrets = await prepareCrmView(c.id);
  if (secrets?.provider !== "kommo" || !secrets.kommo?.url) {
    return (
      <section className="view">
        <EmptyState label="No disponible">
          Los tiempos de respuesta salen de los mensajes del chat, que solo registra Kommo.
          {secrets ? ` ${internal ? "Este cliente usa" : "Tu CRM es"} ${crmProviderLabel(secrets.provider)}.` : ""}
        </EmptyState>
      </section>
    );
  }

  const [events, leads, stages] = await Promise.all([
    getChatEvents(c.id, range, !internal),
    getLeads(c.id),
    getStageEvents(c.id, !internal),
  ]);
  return (
    <section className="view">
      <SyncStatus source={crmProviderLabel(secrets.provider)} at={secrets.synced_at} error={secrets.sync_error} internal={internal} />
      <ChatMonitor
        events={events}
        leads={leads}
        stages={stages}
        stageOrder={secrets.stage_order}
        stageError={secrets.stage_error ?? null}
        range={range}
        error={secrets.chat_error ?? null}
      />
    </section>
  );
}
