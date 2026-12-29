// Chat con un esbirro (Esbirrillos). Mismo esquema que /api/agente: la
// ANTHROPIC_API_KEY vive solo acá, la respuesta va por SSE y el loop corre las
// herramientas en el server. Lo propio de cada esbirro (criterio, biblioteca,
// conexiones, memoria) lo arma lib/esbirros/agent.ts.
import Anthropic from "@anthropic-ai/sdk";
import { after, NextResponse, type NextRequest } from "next/server";
import { aiChoice, effortParam } from "@/lib/ai-config";
import { addUsage, emptyTokens, recordUsage } from "@/lib/agent/usage";
import { esbirroSpendAlerts } from "@/lib/alerts/esbirro-spend";
import type { EsbirroEvent } from "@/lib/esbirros-shared";
import { esbirroScope, esbirrosPaused, PAUSED } from "@/lib/esbirros/access";
import { threadActions } from "@/lib/esbirros/actions";
import { buildEsbirro } from "@/lib/esbirros/agent";
import { clearPending, fingerprint, getWork, savePending, takePending, withoutThinking } from "@/lib/esbirros/pending";
import { getMessages, history, latestThread, openThread, saveMessage } from "@/lib/esbirros/threads";

export const dynamic = "force-dynamic";
export const maxDuration = 800; // el máximo de Vercel Pro

// Un pedido de trabajo encadena más herramientas que una consulta (leer la
// memoria, el sitio, los datos, guardar): más vueltas que el agente.
const MAX_ITERATIONS = 40;
const MAX_TOKENS = 64_000;
// Un pedido largo sigue en otra pasada (lib/esbirros/pending.ts). Desde SOFT_MS no
// se empieza un paso nuevo (una herramienta puede tardar 120 s); en HARD_MS se corta
// el que esté escribiendo, antes de que Vercel mate la función sin avisar.
const SOFT_MS = 540_000;
const HARD_MS = 775_000;
const MAX_SEGMENTS = 4;

export async function POST(request: NextRequest) {
  const startedAt = Date.now();
  if (!process.env.ANTHROPIC_API_KEY) {
    return NextResponse.json({ error: "Falta configurar ANTHROPIC_API_KEY en el servidor." }, { status: 500 });
  }
  const body = (await request.json().catch(() => null)) as { esbirro?: string; clientId?: string; threadId?: string | null; message?: string; resume?: boolean; retry?: boolean } | null;
  const question = body?.message?.trim();
  const resume = body?.resume === true;
  // Volver a intentar el último pedido, que quedó sin respuesta (ya está guardado).
  const retry = body?.retry === true;
  if (!question && !resume && !retry) return NextResponse.json({ error: "Falta el pedido." }, { status: 400 });

  if (await esbirrosPaused()) return NextResponse.json({ error: PAUSED }, { status: 503 });
  const scope = await esbirroScope(body?.esbirro, body?.clientId);
  if (!scope) return NextResponse.json({ error: "No tenés acceso a ese cliente." }, { status: 403 });
  const { session, client } = scope;

  const BUSY = () => NextResponse.json({ error: "Todavía está trabajando en el pedido anterior.", busy: true }, { status: 409 });
  if (!resume && body?.threadId && (await getWork(body.threadId, scope.esbirro, client.id).catch(() => null))?.status === "running") return BUSY();

  const [esb, ai] = await Promise.all([buildEsbirro(scope), aiChoice("esbirro")]);

  const work = resume ? await takePending(String(body?.threadId ?? ""), scope.esbirro, client.id).catch(() => null) : null;
  if (work === "busy") return BUSY();
  if (resume && !work) return NextResponse.json({ error: "No quedó nada pendiente para seguir. Volvé a pedirlo." }, { status: 409 });

  const thread = work
    ? { id: body!.threadId! }
    : await openThread(body?.threadId ?? null, scope.esbirro, client.id, question ?? "", session.user.id).catch((e) => {
        console.error("[esbirros] openThread", e);
        return null;
      });

  let messages: Anthropic.MessageParam[];
  // Al seguir se manda el mismo prompt con el que empezó.
  const system = work?.system ?? esb.system;
  const print = fingerprint(ai.model, system, esb.tools);
  if (work) {
    messages = work.print === print ? work.messages : withoutThinking(work.messages);
  } else {
    const previous = thread ? await history(thread.id).catch(() => []) : [];
    if (retry && previous[previous.length - 1]?.role !== "user") return NextResponse.json({ error: "Ese pedido ya tiene respuesta." }, { status: 409 });
    if (thread && !retry) {
      await saveMessage(thread.id, "user", question!).catch((e) => console.error("[esbirros] saveMessage", e));
    }
    // El historial se leyó antes de guardar la pregunta. Su último turno puede ser
    // del usuario (una aprobación o un turno que no respondió): se junta con ella.
    messages = previous.map((m) => ({ role: m.role, content: m.content }));
    const last = previous[previous.length - 1];
    if (retry) {
      // El pedido ya es el último turno del historial.
    } else if (last?.role === "user") messages[messages.length - 1] = { role: "user", content: `${last.content}\n\n${question}` };
    else messages.push({ role: "user", content: question! });
  }

  // Si la persona cierra el chat o cambia de pantalla, el trabajo sigue: Vercel espera
  // esta promesa aunque se haya cortado la conexión.
  let finished = () => {};
  const working = new Promise<void>((resolve) => (finished = resolve));
  after(() => working);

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

      let answer = work?.answer ?? "";
      const used: { name: string }[] = work?.used ?? [];
      let tokens = emptyTokens();
      const segment = work?.segment ?? 1;
      let iteration = work?.iteration ?? 0;

      // El avance, en cada paso: es lo que se ve al volver a entrar.
      const checkpoint = (status: "running" | "paused") =>
        thread
          ? savePending(thread.id, { status, startedAt, messages, answer, used, iteration, segment: status === "paused" ? segment + 1 : segment, system, print }).catch(() => false)
          : Promise.resolve(false);

      // Guarda el avance y le pide al navegador que siga. false = no se puede.
      const pause = async () => {
        if (!thread || segment >= MAX_SEGMENTS) return false;
        if (!(await checkpoint("paused"))) return false;
        send({ type: "continue", text: answer });
        return true;
      };
      const TOO_LONG = "El pedido es demasiado largo para terminarlo de una vez. Pedilo por partes: por ejemplo, primero el plan y después cada tramo.";
      let paused = false;

      // Terminó, bien o mal: lo que haya escrito queda en la charla.
      const close = async () => {
        if (!thread) return;
        if (answer.trim()) await saveMessage(thread.id, "assistant", answer, used).catch((e) => console.error("[esbirros] saveMessage", e));
        await clearPending(thread.id).catch(() => null);
      };

      try {
        if (thread) send({ type: "thread", id: thread.id });

        // Cada vuelta es un paso: correr las herramientas que pidió o hacerlo hablar.
        for (let step = 0; ; step++) {
          if (step > 0 && Date.now() - startedAt > SOFT_MS) {
            paused = await pause();
            if (!paused) send({ type: "error", message: TOO_LONG });
            break;
          }

          await checkpoint("running");

          const lastTurn = messages[messages.length - 1];
          if (lastTurn?.role === "assistant" && Array.isArray(lastTurn.content)) {
            const calls = lastTurn.content.filter((b): b is Anthropic.ToolUseBlockParam => b.type === "tool_use");
            const results = await Promise.all(
              calls.map(async (call) => {
                used.push({ name: call.name });
                const out = await esb.run(call as Anthropic.ToolUseBlock, { threadId: thread?.id ?? null, onAction: (action) => send({ type: "action", action }) });
                return { type: "tool_result" as const, tool_use_id: call.id, content: out.content, ...(out.isError ? { is_error: true } : {}) };
              }),
            );
            messages.push({ role: "user", content: results });
            continue;
          }

          if (iteration >= MAX_ITERATIONS) {
            send({ type: "error", message: "El pedido necesitó demasiados pasos. Probá dividirlo en partes." });
            break;
          }
          iteration++;

          const before = answer;
          const turn = anthropic.messages.stream({
            model: ai.model,
            output_config: effortParam(ai),
            max_tokens: MAX_TOKENS,
            system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }],
            cache_control: { type: "ephemeral" },
            thinking: { type: "adaptive" },
            tools: esb.tools,
            messages,
          });

          let timedOut = false;
          const timer = setTimeout(() => {
            timedOut = true;
            turn.abort();
          }, Math.max(1_000, HARD_MS - (Date.now() - startedAt)));

          let firstText = true;
          let message: Anthropic.Message;
          try {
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

            message = await turn.finalMessage();
          } catch (e) {
            if (!timedOut) throw e;
            // Lo que se llegó a consumir de ese paso (la salida, lo que haya informado).
            if (turn.currentMessage?.usage) tokens = addUsage(tokens, turn.currentMessage.usage);
            // Se descarta el paso a medias y se rehace en otra pasada, con todo el
            // tiempo. Si ya lo tuvo entero, repetirlo daría lo mismo.
            answer = before;
            iteration--;
            paused = step > 0 && (await pause());
            if (!paused) send({ type: "error", message: TOO_LONG });
            break;
          } finally {
            clearTimeout(timer);
          }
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
        }

        if (!paused) {
          await close();
          send({ type: "done" });
        }
      } catch (e) {
        console.error("[esbirros]", e);
        const message =
          e instanceof Anthropic.AuthenticationError
            ? "La ANTHROPIC_API_KEY del servidor no es válida."
            : e instanceof Anthropic.RateLimitError
              ? "Claude está limitando las consultas. Probá en un minuto."
              : "No se pudo completar el pedido.";
        await close();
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
        // Con la respuesta ya entregada: el aviso no demora el chat ni puede romperlo.
        if (tokens.input || tokens.output) await esbirroSpendAlerts(scope.esbirro).catch((e) => console.error("[alertas] gasto de esbirro", e));
        finished();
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
  if (!thread) return NextResponse.json({ thread: null, messages: [], actions: [], work: null });
  // El trabajo se lee antes que los mensajes: si termina justo en el medio, la
  // respuesta ya está entre los mensajes y a lo sumo se vuelve a mirar una vez más.
  const work = await getWork(thread.id, scope.esbirro, scope.client.id).catch(() => null);
  const [messages, actions] = await Promise.all([getMessages(thread.id), threadActions(thread.id)]);
  return NextResponse.json({ thread: { id: thread.id, title: thread.title }, messages, actions, work });
}
