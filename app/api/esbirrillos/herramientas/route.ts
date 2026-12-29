// Qué tiene a mano un esbirro con un cliente, para verlo desde el chat (pedido
// 2026-12-28): lo mismo que arma buildEsbirro, contado para una persona.
import { NextResponse, type NextRequest } from "next/server";
import { toolsFor } from "@/lib/agent/tools";
import { INTRANET_SOURCES, INTRANET_TOOLS, type EsbirroToolbox } from "@/lib/esbirros-shared";
import { esbirroScope } from "@/lib/esbirros/access";
import { listConnections } from "@/lib/esbirros/connections";
import { librarySkills } from "@/lib/esbirros/library";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const p = request.nextUrl.searchParams;
  const scope = await esbirroScope(p.get("esbirro"), p.get("cliente"));
  if (!scope) return NextResponse.json({ error: "No tenés acceso a ese cliente." }, { status: 403 });
  const { session, esbirro, client } = scope;

  try {
    const [connections, library] = await Promise.all([listConnections(client.id, session.user.id), librarySkills(esbirro)]);
    // Solo las fuentes que también puede ver la persona (como en la charla).
    const allowed = new Set(toolsFor(session.profile, { slug: client.slug }).definitions.map((d) => d.name));
    const sources = [...new Set((INTRANET_TOOLS[esbirro] ?? []).filter((t) => allowed.has(t)).map((t) => INTRANET_SOURCES[t] ?? t))];
    const body: EsbirroToolbox = {
      connections: (connections ?? []).filter((c) => c.esbirros.includes(esbirro)),
      others: (connections ?? []).filter((c) => !c.esbirros.includes(esbirro)).map((c) => c.name),
      sources,
      skills: library.map((s) => s.name),
    };
    return NextResponse.json(body);
  } catch (e) {
    console.error("[esbirros] herramientas", e);
    return NextResponse.json({ error: "No se pudieron leer las herramientas." }, { status: 500 });
  }
}
