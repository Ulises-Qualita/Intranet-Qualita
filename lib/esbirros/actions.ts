// Cambios que un esbirro quiere hacer afuera (WordPress, MCP que escribe):
// quedan pendientes en intranet_esbirro_actions y solo se ejecutan cuando una
// persona del equipo que ve el cliente los aprueba. Solo server, service_role.
import type { ActionStatus, EsbirroAction } from "../esbirros-shared";
import { createAdminClient, isMissingTable } from "../supabase/server";
import { runConnectionTool } from "./connections";

const TABLE = "intranet_esbirro_actions";

type Row = {
  id: string;
  thread_id: string | null;
  connection_id: string | null;
  esbirro: string;
  client_id: string;
  tool: string;
  input: Record<string, unknown> & { __target?: string };
  summary: string;
  status: ActionStatus;
  result: string | null;
  created_at: string;
};

const COLUMNS = "id, thread_id, connection_id, esbirro, client_id, tool, input, summary, status, result, created_at";

// Lo que se manda, sin el dato interno de a qué herramienta va.
export function actionInput(row: Pick<Row, "input">): Record<string, unknown> {
  const input: Row["input"] = { ...row.input };
  delete input.__target;
  return input;
}

const toAction = (r: Row): EsbirroAction => ({
  id: r.id,
  tool: r.tool,
  summary: r.summary,
  input: actionInput(r),
  status: r.status,
  result: r.result,
  createdAt: r.created_at,
});

export async function createAction(a: {
  threadId: string | null;
  connectionId: string;
  esbirro: string;
  clientId: string;
  tool: string;
  target: string;
  input: Record<string, unknown>;
  summary: string;
  userId: string;
}): Promise<EsbirroAction | null> {
  const { data, error } = await createAdminClient()
    .from(TABLE)
    .insert({
      thread_id: a.threadId,
      connection_id: a.connectionId,
      esbirro: a.esbirro,
      client_id: a.clientId,
      tool: a.tool,
      input: { ...a.input, __target: a.target },
      summary: a.summary.slice(0, 2000),
      requested_by: a.userId,
    })
    .select(COLUMNS)
    .single<Row>();
  if (error) {
    if (!isMissingTable(error)) console.error("[esbirros] acción", error);
    return null;
  }
  return toAction(data);
}

export async function threadActions(threadId: string): Promise<EsbirroAction[]> {
  const { data, error } = await createAdminClient().from(TABLE).select(COLUMNS).eq("thread_id", threadId).order("created_at").returns<Row[]>();
  if (error) return [];
  return (data ?? []).map(toAction);
}

export async function getActionRow(id: string): Promise<Row | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const { data } = await createAdminClient().from(TABLE).select(COLUMNS).eq("id", id).maybeSingle<Row>();
  return data ?? null;
}

// Aprueba (y ejecuta) o rechaza. Se marca primero con un update condicionado a
// "pendiente", así dos clics o dos personas no la corren dos veces.
export async function decideAction(row: Row, approve: boolean, userId: string): Promise<EsbirroAction> {
  const db = createAdminClient();
  const now = new Date().toISOString();
  if (!approve) {
    const { data } = await db
      .from(TABLE)
      .update({ status: "rechazada", decided_by: userId, decided_at: now })
      .eq("id", row.id)
      .eq("status", "pendiente")
      .select(COLUMNS)
      .maybeSingle<Row>();
    if (!data) throw new Error("Esta acción ya se resolvió.");
    return toAction(data);
  }

  const { data: claimed } = await db
    .from(TABLE)
    .update({ status: "hecha", decided_by: userId, decided_at: now, result: "Ejecutando" })
    .eq("id", row.id)
    .eq("status", "pendiente")
    .select(COLUMNS)
    .maybeSingle<Row>();
  if (!claimed) throw new Error("Esta acción ya se resolvió.");

  let status: ActionStatus = "hecha";
  let result: string;
  try {
    if (!row.connection_id) throw new Error("La conexión ya no existe.");
    result = await runConnectionTool(row.connection_id, row.input?.__target ?? row.tool, actionInput(row), userId);
  } catch (e) {
    status = "fallida";
    result = e instanceof Error ? e.message : "No se pudo ejecutar.";
  }
  const { data } = await db
    .from(TABLE)
    .update({ status, result: result.length > 4000 ? `${result.slice(0, 4000)}\n[Resultado cortado: no está completo]` : result })
    .eq("id", row.id)
    .select(COLUMNS)
    .single<Row>();
  return toAction(data ?? { ...claimed, status, result });
}
