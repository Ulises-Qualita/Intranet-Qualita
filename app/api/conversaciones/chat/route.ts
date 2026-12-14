import Anthropic from "@anthropic-ai/sdk";
import { type NextRequest } from "next/server";
import { getAreaSession } from "@/lib/auth";
import { askConversations, ConversationChatError, readSnapshot, readTurns } from "@/lib/conversation-chat";
import { readFilters } from "@/lib/conversation-filters";
import { getClient } from "@/lib/data";
import { readPeriod } from "@/lib/period";

// Leer ~300.000 tokens de chats y responder puede llevar uno o dos minutos.
export const maxDuration = 300;

export type ChatEvent = { type: "text"; text: string } | { type: "tool"; name: string } | { type: "done" } | { type: "error"; message: string };

// Una pregunta del chat de la solapa Conversaciones (después de
// app/api/conversaciones/preparar). La charla no se guarda: viaja entera desde
// el navegador en cada pregunta. Respuesta por SSE.
export async function POST(request: NextRequest) {
  const session = await getAreaSession("crm");
  if (!session) return new Response("Sin acceso", { status: 403 });
  if (!process.env.ANTHROPIC_API_KEY) return new Response("Falta configurar ANTHROPIC_API_KEY en el servidor.", { status: 500 });

  const body = (await request.json().catch(() => null)) as {
    client?: string;
    mes?: string;
    dias?: string;
    desde?: string;
    hasta?: string;
    filters?: unknown;
    snapshot?: unknown;
    messages?: unknown;
  } | null;
  const client = body?.client ? await getClient(body.client) : null;
  if (!client) return new Response("Cliente no encontrado", { status: 404 });
  const snapshot = readSnapshot(body?.snapshot);
  const turns = readTurns(body?.messages);
  if (!snapshot || !turns) return new Response("Pedido inválido", { status: 400 });
  const period = readPeriod({ mes: body?.mes, dias: body?.dias, desde: body?.desde, hasta: body?.hasta });
  const filters = readFilters(body?.filters);

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      let open = true;
      const send = (event: ChatEvent) => {
        if (!open) return;
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
        } catch {
          open = false;
        }
      };
      try {
        await askConversations(client, period, filters, snapshot, turns, { id: session.user.id, profile: session.profile }, {
          text: (text) => send({ type: "text", text }),
          tool: (name) => send({ type: "tool", name }),
        });
        send({ type: "done" });
      } catch (e) {
        if (!(e instanceof ConversationChatError)) console.error("[conversaciones] chat", client.id, e);
        const message =
          e instanceof ConversationChatError
            ? e.message
            : e instanceof Anthropic.RateLimitError
              ? "Claude está limitando las consultas. Probá en un minuto."
              : "No se pudo responder la pregunta.";
        send({ type: "error", message });
      } finally {
        if (open) controller.close();
      }
    },
  });
  return new Response(stream, {
    headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive" },
  });
}
