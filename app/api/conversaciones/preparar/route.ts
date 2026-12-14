import { type NextRequest } from "next/server";
import { getAreaSession } from "@/lib/auth";
import { ConversationChatError, type ConversationStep, type PreparedConversations, prepareConversations } from "@/lib/conversation-chat";
import { readFilters } from "@/lib/conversation-filters";
import { getClient } from "@/lib/data";
import { readPeriod } from "@/lib/period";

// Completar los mensajes de Kommo puede llevar unos minutos.
export const maxDuration = 300;

export type PrepareEvent =
  | { type: "step"; step: ConversationStep; detail?: string }
  | ({ type: "ready" } & PreparedConversations)
  | { type: "error"; message: string };

// "Analizar con agente" de la solapa Conversaciones (solo equipo con el área
// CRM): deja listos los mensajes del período y devuelve el corte con el que
// después se pregunta (app/api/conversaciones/chat). Progreso por SSE. El
// cliente sale de getClient (RLS: solo los visibles para quien pide).
export async function POST(request: NextRequest) {
  const session = await getAreaSession("crm");
  if (!session) return new Response("Sin acceso", { status: 403 });

  const body = (await request.json().catch(() => null)) as {
    client?: string;
    mes?: string;
    dias?: string;
    desde?: string;
    hasta?: string;
    filters?: unknown;
  } | null;
  const client = body?.client ? await getClient(body.client) : null;
  if (!client) return new Response("Cliente no encontrado", { status: 404 });
  const period = readPeriod({ mes: body?.mes, dias: body?.dias, desde: body?.desde, hasta: body?.hasta });
  const filters = readFilters(body?.filters);

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      let open = true;
      const send = (event: PrepareEvent) => {
        if (!open) return;
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
        } catch {
          open = false;
        }
      };
      try {
        const ready = await prepareConversations(client, period, filters, (step, detail) => send({ type: "step", step, detail }));
        send({ type: "ready", ...ready });
      } catch (e) {
        if (!(e instanceof ConversationChatError)) console.error("[conversaciones] preparar", client.id, e);
        send({ type: "error", message: e instanceof ConversationChatError ? e.message : "No se pudieron preparar las conversaciones." });
      } finally {
        if (open) controller.close();
      }
    },
  });
  return new Response(stream, {
    headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive" },
  });
}
