import { revalidatePath } from "next/cache";
import { type NextRequest } from "next/server";
import { getAreaSession } from "@/lib/auth";
import { ConversationAnalysisError, type ConversationStep, analyzeConversations } from "@/lib/conversation-analysis";
import { readFilters } from "@/lib/conversation-filters";
import { getClient } from "@/lib/data";
import { readPeriod } from "@/lib/period";

// Completar los mensajes de Kommo (hasta ~2,5 min) y las lecturas de Claude llevan un rato.
export const maxDuration = 300;

export type ConversationAnalysisEvent =
  | { type: "step"; step: ConversationStep; detail?: string }
  | { type: "done"; id: string }
  | { type: "error"; message: string };

// "Analizar con Claude" de la solapa Conversaciones (solo equipo con el área
// CRM). Cuenta el progreso por SSE, paso por paso. El cliente sale de getClient
// (RLS: solo los visibles para quien pide).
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
    focus?: unknown;
  } | null;
  const client = body?.client ? await getClient(body.client) : null;
  if (!client) return new Response("Cliente no encontrado", { status: 404 });
  const period = readPeriod({ mes: body?.mes, dias: body?.dias, desde: body?.desde, hasta: body?.hasta });
  const filters = readFilters(body?.filters);
  const focus = typeof body?.focus === "string" ? body.focus.slice(0, 2000) : "";

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (event: ConversationAnalysisEvent) => controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
      try {
        const result = await analyzeConversations(client, period, filters, focus, { id: session.user.id }, {
          step: (step, detail) => send({ type: "step", step, detail }),
        });
        revalidatePath(`/clientes/${client.slug}/conversaciones`);
        send({ type: "done", id: result.id });
      } catch (e) {
        if (!(e instanceof ConversationAnalysisError)) console.error("[conversaciones] análisis", client.id, e);
        send({ type: "error", message: e instanceof ConversationAnalysisError ? e.message : "No se pudo generar el análisis." });
      } finally {
        controller.close();
      }
    },
  });
  return new Response(stream, {
    headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive" },
  });
}
