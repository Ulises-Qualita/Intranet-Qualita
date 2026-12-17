import { EmptyState, MissingIntegration } from "@/components/ui";
import { SyncStatus } from "@/components/sync-status";
import { getConversationCriterion } from "@/lib/conversation-chat";
import { getConversations } from "@/lib/crm-conversations";
import { crmProviderLabel } from "@/lib/crm-shared";
import { getCrmSecrets } from "@/lib/crm-sync";
import { type Client } from "@/lib/data";
import { type KommoChatAccess, kommoChatAccess } from "@/lib/kommo";
import { type Period, periodPhrase, periodQuery } from "@/lib/period";
import { EMPTY_CRITERION } from "@/lib/service-confusion";
import { ConversationsView } from "./conversations-view";

// Conversaciones (sub-solapa de Tracking): el texto de los chats de
// los leads, que sale de la Chats API de Kommo (add-on por cuenta). Se pregunta a
// Kommo en cada visita si la cuenta la tiene activa (solo lectura, sin efectos).
// La lista sale de los chats ya sincronizados (lib/crm-conversations.ts) y el
// texto de cada una se lee en vivo al abrirla (app/api/conversaciones).
// Recorta por período: sin loading.tsx propio (ver PERIOD_TABS en el layout).
// Arteplac es la primera (2026-12-10); en el resto se avisa que falta activarla.

export const NOT_ACTIVE: Record<Exclude<KommoChatAccess, "ok">, string> = {
  not_available:
    "Todavía no está activada la Chats API de Kommo en la cuenta de este cliente. Sin ella, Kommo no deja leer el texto de las conversaciones.",
  // "Invalid scope" no prueba que el add-on esté activo (Kommo mira el token
  // primero): Fesuma da este error sin tenerlo.
  no_scope:
    "Todavía no está activada la Chats API de Kommo para este cliente. Si ya se activó en la cuenta, falta generar un token nuevo con el permiso de historial de chats y cargarlo en Conectar CRM.",
  no_talks: "La cuenta de Kommo todavía no tiene conversaciones de chat.",
  error:
    "No se pudo consultar a Kommo si la Chats API está activa. Probá de nuevo en un rato.",
};

// Compartida con la cuenta del cliente (/mi-empresa/conversaciones; pedido
// 2026-12-14): ella solo lee los chats (readOnly), sin análisis ni criterio.
export async function ConversacionesView({
  c,
  range,
  internal,
}: {
  c: Client;
  range: Period;
  internal: boolean;
}) {
  if (!c.conn.crm) {
    return (
      <section className="view">
        <MissingIntegration kind="crm" client={c} internal={internal} />
      </section>
    );
  }

  const secrets = await getCrmSecrets(c.id);
  if (secrets?.provider !== "kommo" || !secrets.kommo?.url) {
    return (
      <section className="view">
        <EmptyState label="No disponible">
          Las conversaciones salen de la Chats API de Kommo.
          {secrets
            ? ` Este cliente usa ${crmProviderLabel(secrets.provider)}.`
            : ""}
        </EmptyState>
      </section>
    );
  }

  const [access, conversations, criterion] =
    await Promise.all([
      // Cliente de demostración: no hay cuenta de Kommo real detrás.
      secrets.demo
        ? ("not_available" as const)
        : kommoChatAccess(secrets.kommo),
      getConversations(c.id, range, !internal),
      internal ? getConversationCriterion(c.id) : EMPTY_CRITERION,
    ]);
  if (access !== "ok") {
    return (
      <section className="view">
        <EmptyState label={access === "error" ? "Sin conexión" : "No activado"}>
          {NOT_ACTIVE[access]}
        </EmptyState>
      </section>
    );
  }

  return (
    <section className="view">
      <SyncStatus
        source={crmProviderLabel(secrets.provider)}
        at={secrets.synced_at}
        error={secrets.chat_error ?? secrets.sync_error}
        internal={internal}
      />
      {conversations === null ? (
        <EmptyState label="Pendiente">
          {internal ? "Falta correr docs/sql/2026-10-01-crm-chats.sql en Supabase." : "Todavía no está disponible."}
        </EmptyState>
      ) : (
        <ConversationsView
          conversations={conversations}
          slug={c.slug}
          clientName={c.name}
          kommoUrl={secrets.kommo.url}
          periodPhrase={periodPhrase(range)}
          periodLabel={range.label}
          periodQuery={periodQuery(range)}
          criterion={criterion}
          messagesUrl={internal ? `/api/conversaciones?cliente=${encodeURIComponent(c.slug)}` : "/mi-empresa/conversaciones/mensajes"}
          readOnly={!internal}
        />
      )}
    </section>
  );
}
