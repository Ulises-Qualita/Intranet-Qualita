import { notFound } from "next/navigation";
import { SyncStatus } from "@/components/sync-status";
import { EmptyState, MissingIntegration, NoAccess } from "@/components/ui";
import { getAreaSession } from "@/lib/auth";
import { getChatEvents, getStageEvents } from "@/lib/crm-chats";
import { crmProviderLabel } from "@/lib/crm-shared";
import { prepareCrmView } from "@/lib/crm-sync";
import { getClient, getLeads } from "@/lib/data";
import { readPeriod } from "@/lib/period";
import { ChatMonitor } from "./chat-monitor";

// Tiempos de respuesta (sub-solapa de Tracking, solo equipo): cuánto tardan en
// contestar el chat según la etapa del lead. Estaba al final de la solapa CRM y se
// pasó acá a pedido (2026-12-04). Solo Kommo registra los mensajes.
// Recorta por período: sin loading.tsx propio (ver PERIOD_TABS en el layout).
export default async function TiemposPage({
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
  if (secrets?.provider !== "kommo" || !secrets.kommo?.url) {
    return (
      <section className="view">
        <EmptyState label="No disponible">
          Los tiempos de respuesta salen de los mensajes del chat, que solo registra Kommo.
          {secrets ? ` Este cliente usa ${crmProviderLabel(secrets.provider)}.` : ""}
        </EmptyState>
      </section>
    );
  }

  const [events, leads, stages] = await Promise.all([getChatEvents(c.id, range), getLeads(c.id), getStageEvents(c.id)]);
  return (
    <section className="view">
      <SyncStatus source={crmProviderLabel(secrets.provider)} at={secrets.synced_at} error={secrets.sync_error} internal />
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
