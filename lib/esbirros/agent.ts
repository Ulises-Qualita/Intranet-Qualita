// Arma un esbirro para una charla: prompt, herramientas y quién corre cada una.
// Solo server; se llama con el alcance ya validado (esbirroScope).
//
// Herramientas, en este orden (estable, para la caché):
// 1. Las de la intranet que le tocan al área (INTRANET_TOOLS), cruzadas con los
//    permisos de la persona y con el cliente fijo (toolsFor).
// 2. leer_skill, si la biblioteca del área tiene skills.
// 3. Las de sus conexiones en este cliente (WordPress, MCP).
// 4. La memory tool, si la tabla existe.
import type Anthropic from "@anthropic-ai/sdk";
import { toolsFor } from "../agent/tools";
import type { Session } from "../auth";
import { getBrainMeetings } from "../brain-meetings";
import { getBrainSkill } from "../brain-skills";
import { brainArea } from "../brains";
import type { Client } from "../data";
import { esbirroOf, INTRANET_TOOLS, type EsbirroAction } from "../esbirros-shared";
import { createAction } from "./actions";
import { actionSummary, connectionTools, runConnectionTool } from "./connections";
import { librarySkills, READ_SKILL_TOOL, readLibrarySkill } from "./library";
import { memoryHandler } from "./memory";
import { esbirroPrompt, type Criterion } from "./prompt";

export type ToolContext = { threadId: string | null; onAction: (a: EsbirroAction) => void };

async function areaCriteria(area: string): Promise<Criterion[]> {
  const meetings = (await getBrainMeetings(area).catch(() => null)) ?? [];
  return meetings.flatMap((m) => m.insights.learnings.map((text, i) => ({ text, importance: m.insights.importance[i] ?? m.insights.relevance })));
}

export async function buildEsbirro({ session, esbirro: key, client }: { session: Session; esbirro: string; client: Client }) {
  const esbirro = esbirroOf(key)!;
  const area = brainArea(key)!;
  const skillRow = await getBrainSkill(key).catch(() => null);
  const [criteria, library, conn, memory] = await Promise.all([
    skillRow?.content ? Promise.resolve([]) : areaCriteria(key),
    librarySkills(key),
    connectionTools(key, client.id, session.user.id).catch((e) => {
      console.error("[esbirros] conexiones", e);
      return { tools: [], connections: [] };
    }),
    memoryHandler(key, client.id, session.user.id),
  ]);

  const wanted = new Set(INTRANET_TOOLS[key] ?? []);
  const intranet = toolsFor(session.profile, { slug: client.slug });
  const intranetDefs = intranet.definitions.filter((d) => wanted.has(d.name));

  const tools: Anthropic.ToolUnion[] = [
    ...intranetDefs,
    ...(library.length ? [READ_SKILL_TOOL] : []),
    ...conn.tools.map((t) => t.definition),
    ...(memory.available ? [{ type: "memory_20250818" as const, name: "memory" as const }] : []),
  ];

  const system = esbirroPrompt({
    esbirro,
    area,
    userName: session.user.name,
    client,
    skill: skillRow?.content ?? null,
    criteria,
    library,
    intranetTools: intranetDefs.map((d) => d.name),
    connections: conn.connections,
    memory: memory.available,
  });

  const intranetNames = new Set(intranetDefs.map((d) => d.name));

  async function run(call: Anthropic.ToolUseBlock, ctx: ToolContext): Promise<{ content: string; isError?: boolean }> {
    const input = (call.input ?? {}) as Record<string, unknown>;
    if (call.name === "memory" && memory.available) {
      const out = await memory.run(input);
      return { content: out, isError: out.startsWith("Error:") };
    }
    if (call.name === READ_SKILL_TOOL.name && library.length) return { content: await readLibrarySkill(library, input) };
    if (intranetNames.has(call.name)) return { content: await intranet.run(call.name, input) };

    const tool = conn.tools.find((t) => t.definition.name === call.name);
    if (!tool) return { content: JSON.stringify({ error: `La herramienta "${call.name}" no está disponible.` }), isError: true };

    if (await tool.needsApproval(input)) {
      const action = await createAction({
        threadId: ctx.threadId,
        connectionId: tool.connectionId,
        esbirro: key,
        clientId: client.id,
        tool: call.name,
        target: tool.target,
        input,
        summary: actionSummary(tool, input),
        userId: session.user.id,
      });
      if (!action) return { content: JSON.stringify({ error: "No se pudo dejar el cambio para aprobar." }), isError: true };
      ctx.onAction(action);
      return {
        content: JSON.stringify({
          estado: "pendiente_de_aprobacion",
          resumen: action.summary,
          aviso: "No se ejecutó: la persona lo revisa entero en el chat y lo aprueba o rechaza. No digas que está hecho. Si lo aprueba, el resultado te llega en el próximo mensaje.",
        }),
      };
    }
    try {
      return { content: await runConnectionTool(tool.connectionId, tool.target, input, session.user.id) };
    } catch (e) {
      return { content: JSON.stringify({ error: e instanceof Error ? e.message : "No se pudo usar la conexión." }), isError: true };
    }
  }

  return { esbirro, system, tools, run };
}
