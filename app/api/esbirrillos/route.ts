// Chat con un esbirro (Esbirrillos). Mismo esquema que /api/agente: la
// ANTHROPIC_API_KEY vive solo acá, la respuesta va por SSE y el loop corre las
// herramientas en el server. Lo propio de cada esbirro (criterio, biblioteca,
// conexiones, memoria) lo arma lib/esbirros/agent.ts.
import Anthropic from "@anthropic-ai/sdk";
import { NextResponse, type NextRequest } from "next/server";
import { aiChoice, effortParam } from "@/lib/ai-config";
import { addUsage, emptyTokens, recordUsage } from "@/lib/agent/usage";
import type { EsbirroEvent } from "@/lib/esbirros-shared";
import { esbirroScope, esbirrosPaused, PAUSED } from "@/lib/esbirros/access";
import { threadActions } from "@/lib/esbirros/actions";
import { buildEsbirro } from "@/lib/esbirros/agent";
import { getMessages, history, latestThread, openThread, saveMessage } from "@/lib/esbirros/threads";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

// Un pedido de trabajo encadena más herramientas que una consulta (leer la
// memoria, el sitio, los datos, guardar): más vueltas que el agente.
const MAX_ITERATIONS = 14;
const MAX_TOKENS = 32_000;

export async function POST(request: NextRequest) {
  if (!process.env.ANTHROPIC_API_KEY) {
    return NextResponse.json({ error: "Falta configurar ANTHROPIC_API_KEY en el servidor." }, { status: 500 });
  }
  const body = (await request.json().catch(() => null)) as { esbirro?: string; clientId?: string; threadId?: string | null; message?: string } | null;
  const question = body?.message?.trim();
  if (!question) return NextResponse.json({ error: "Falta el pedido." }, { status: 400 });

  if (await esbirrosPaused()) return NextResponse.json({ error: PAUSED }, { status: 503 });
  const scope = await esbirroScope(body?.esbirro, body?.clientId);
  if (!scope) return NextResponse.json({ error: "No tenés acceso a ese cliente." }, { status: 403 });
  const { session, client } = scope;

  const [esb, ai] = await Promise.all([buildEsbirro(scope), aiChoice("esbirro")]);

  const thread = await openThread(body?.threadId ?? null, scope.esbirro, client.id, question, session.user.id).catch((e) => {
    console.error("[esbirros] openThread", e);
    return null;
  });
  const previous = thread ? await history(thread.id).catch(() => []) : [];
  if (thread) await saveMessage(thread.id, "user", question).catch((e) => console.error("[esbirros] saveMessage", e));

  // El historial se leyó antes de guardar la pregunta. Su último turno puede ser
  // del usuario (una aprobación o un turno que no respondió): se junta con ella.
  const messages: Anthropic.MessageParam[] = previous.map((m) => ({ role: m.role, content: m.content }));
  const last = previous[previous.length - 1];
  if (last?.role === "user") messages[messages.length - 1] = { role: "user", content: `${last.content}\n\n${question}` };
  else messages.push({ role: "user", content: question });

  const anthropic = new Anthropic();
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      let open = true;
      const send = (event: EsbirroEvent) => {
        if (!open) return;
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
        } catch {
          open = false;
        }
      };

      let answer = "";
      const used: { name: string }[] = [];
      let tokens = emptyTokens();

      try {
        if (thread) send({ type: "thread", id: thread.id });

        for (let iteration = 0; iteration < MAX_ITERATIONS; iteration++) {
          const turn = anthropic.messages.stream({
            model: ai.model,
            output_config: effortParam(ai),
            max_tokens: MAX_TOKENS,
            system: [{ type: "text", text: esb.system, cache_control: { type: "ephemeral" } }],
            cache_control: { type: "ephemeral" },
            thinking: { type: "adaptive" },
            tools: esb.tools,
            messages,
          });

          let firstText = true;
          for await (const event of turn) {
            if (event.type === "content_block_start" && event.content_block.type === "tool_use") {
              send({ type: "tool", name: event.content_block.name });
            }
            if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
              const text = firstText && answer.trim() ? `\n\n${event.delta.text}` : event.delta.text;
              firstText = false;
              answer += text;
              send({ type: "text", text });
            }
          }

          const message = await turn.finalMessage();
          tokens = addUsage(tokens, message.usage);

          if (message.stop_reason === "refusal") {
            send({ type: "error", message: "Claude no respondió ese pedido." });
            break;
          }
          if (message.stop_reason === "max_tokens") {
            send({ type: "error", message: "La respuesta quedó cortada por el largo. Probá con un pedido más acotado." });
            break;
          }

          const calls = message.content.filter((b): b is Anthropic.ToolUseBlock => b.type === "tool_use");
          if (!calls.length) break;
          messages.push({ role: "assistant", content: message.content });

          const results = await Promise.all(
            calls.map(async (call) => {
              used.push({ name: call.name });
              const out = await esb.run(call, { threadId: thread?.id ?? null, onAction: (action) => send({ type: "action", action }) });
              return { type: "tool_result" as const, tool_use_id: call.id, content: out.content, ...(out.isError ? { is_error: true } : {}) };
            }),
          );
          messages.push({ role: "user", content: results });

          if (iteration === MAX_ITERATIONS - 1) {
            send({ type: "error", message: "El pedido necesitó demasiados pasos. Probá dividirlo en partes." });
          }
        }

        if (thread && answer.trim()) {
          await saveMessage(thread.id, "assistant", answer, used).catch((e) => console.error("[esbirros] saveMessage", e));
        }
        send({ type: "done" });
      } catch (e) {
        console.error("[esbirros]", e);
        const message =
          e instanceof Anthropic.AuthenticationError
            ? "La ANTHROPIC_API_KEY del servidor no es válida."
            : e instanceof Anthropic.RateLimitError
              ? "Claude está limitando las consultas. Probá en un minuto."
              : "No se pudo completar el pedido.";
        send({ type: "error", message });
      } finally {
        if (tokens.input || tokens.output) {
          // Sin hilo: thread_id de intranet_agent_usage apunta a los hilos del agente.
          await recordUsage("esbirro", session.user.id, null, ai.model, tokens, scope.esbirro);
        }
        if (open) {
          try {
            controller.close();
          } catch {}
        }
      }
    },
  });

  return new Response(stream, {
    headers: { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive" },
  });
}

// La última charla con ese esbirro sobre ese cliente, con sus acciones.
export async function GET(request: NextRequest) {
  const p = request.nextUrl.searchParams;
  const scope = await esbirroScope(p.get("esbirro"), p.get("cliente"));
  if (!scope) return NextResponse.json({ error: "No tenés acceso a ese cliente." }, { status: 403 });
  const thread = await latestThread(scope.esbirro, scope.client.id).catch(() => null);
  if (!thread) return NextResponse.json({ thread: null, messages: [], actions: [] });
  const [messages, actions] = await Promise.all([getMessages(thread.id), threadActions(thread.id)]);
  return NextResponse.json({ thread: { id: thread.id, title: thread.title }, messages, actions });
}
