import { type NextRequest } from "next/server";
import { getAreaSession } from "@/lib/auth";
import { ConversationChatError } from "@/lib/conversation-chat";
import { getClient } from "@/lib/data";
import { readPeriod } from "@/lib/period";
import { analyzeServiceConfusion, type ListeningResult, type ListeningStep } from "@/lib/service-confusion-ai";

// Traer mensajes de Kommo y leer cientos de consultas lleva unos minutos.
export const maxDuration = 300;

export type ListeningEvent =
  | { type: "step"; step: ListeningStep; detail?: string }
  | ({ type: "done" } & ListeningResult)
  | { type: "error"; message: string };

// "Analizar consultas" de la solapa Social Listening (solo equipo con el área
// CRM). Progreso por SSE. El cliente sale de getClient (RLS: solo los visibles
// para quien pide).
export async function POST(request: NextRequest) {
  const session = await getAreaSession("crm");
  if (!session) return new Response("Sin acceso", { status: 403 });

  const body = (await request.json().catch(() => null)) as {
    client?: string;
    mes?: string;
    dias?: string;
    desde?: string;
    hasta?: string;
  } | null;
  const client = body?.client ? await getClient(body.client) : null;
  if (!client) return new Response("Cliente no encontrado", { status: 404 });
  const period = readPeriod({ mes: body?.mes, dias: body?.dias, desde: body?.desde, hasta: body?.hasta });

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      let open = true;
      const send = (event: ListeningEvent) => {
        if (!open) return;
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
        } catch {
          open = false;
        }
      };
      try {
        const result = await analyzeServiceConfusion(client, period, session.user.id, (step, detail) => send({ type: "step", step, detail }));
        send({ type: "done", ...result });
      } catch (e) {
        if (!(e instanceof ConversationChatError)) console.error("[listening]", client.id, e);
        send({ type: "error", message: e instanceof ConversationChatError ? e.message : "No se pudieron analizar las consultas." });
      } finally {
        if (open) controller.close();
      }
    },
  });
  return new Response(stream, {
    headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive" },
  });
}
