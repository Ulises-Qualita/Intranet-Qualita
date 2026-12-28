// Aprobar o rechazar un cambio que propuso un esbirro (WordPress, MCP que escribe).
// Lo puede decidir cualquiera del equipo que vea ese cliente; se ejecuta acá, con
// la conexión guardada, y lo que pasó queda en la charla para el próximo turno.
import { NextResponse, type NextRequest } from "next/server";
import { esbirroScope, esbirrosPaused, PAUSED } from "@/lib/esbirros/access";
import { decideAction, getActionRow } from "@/lib/esbirros/actions";
import { saveMessage } from "@/lib/esbirros/threads";

export const dynamic = "force-dynamic";
export const maxDuration = 180; // un flujo de n8n puede tardar hasta 120 s

export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => null)) as { id?: string; approve?: boolean } | null;
  const row = body?.id ? await getActionRow(body.id) : null;
  if (!row) return NextResponse.json({ error: "No se encontró esa acción." }, { status: 404 });

  if (await esbirrosPaused()) return NextResponse.json({ error: PAUSED }, { status: 503 });
  const scope = await esbirroScope(row.esbirro, row.client_id);
  if (!scope) return NextResponse.json({ error: "No tenés acceso a ese cliente." }, { status: 403 });

  try {
    const action = await decideAction(row, body?.approve === true, scope.session.user.id);
    if (row.thread_id) {
      // Para que el esbirro sepa en el próximo turno qué había propuesto.
      const args = JSON.stringify(action.input);
      const what = `${action.summary}${args === "{}" ? "" : ` ${args.length > 300 ? `${args.slice(0, 300)}…` : args}`}`;
      const note =
        action.status === "rechazada"
          ? `[Rechacé el cambio: ${what}]`
          : action.status === "hecha"
            ? `[Aprobé el cambio y se aplicó: ${what}. Resultado: ${action.result ?? "ok"}]`
            : `[Aprobé el cambio pero falló: ${what}. Error: ${action.result ?? "sin detalle"}]`;
      // Con la sesión: si la charla es de otra persona, la RLS no deja y no pasa nada.
      await saveMessage(row.thread_id, "user", note).catch(() => null);
    }
    return NextResponse.json({ action });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "No se pudo resolver." }, { status: 409 });
  }
}
