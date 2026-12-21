// Conexiones de los clientes para los esbirros (WordPress por MCP, MCP
// personalizado). Una conexión es de un cliente y la usan los esbirros que tiene
// marcados. Solo server: usa service_role (la tabla no tiene políticas), así que
// se llama después de validar que el usuario ve ese cliente (lib/esbirros/access.ts).
import type Anthropic from "@anthropic-ai/sdk";
import { connectionTool, type ConnectionAuth, type ConnectionKind, type EsbirroConnection } from "../esbirros-shared";
import { seal, unseal } from "../secret-box";
import { createAdminClient, isMissingTable } from "../supabase/server";
import { callMcp, checkMcp, McpError, type McpAuth, type McpTool } from "./mcp";

const TABLE = "intranet_esbirro_connections";
const PURPOSE = "esbirro-connection";

export type ConnectionRow = {
  id: string;
  client_id: string;
  esbirros: string[];
  kind: ConnectionKind;
  name: string;
  url: string;
  username: string | null;
  secret_enc: string | null;
  info: { tools?: McpTool[]; account?: string | null } | null;
  checked_at: string | null;
  check_error: string | null;
};

const COLUMNS = "id, client_id, esbirros, kind, name, url, username, secret_enc, info, checked_at, check_error";

// Con usuario = Basic; sin usuario pero con secreto = token; nada = sin credenciales.
const authOf = (r: Pick<ConnectionRow, "username" | "secret_enc">): ConnectionAuth => (r.username ? "basic" : r.secret_enc ? "token" : "none");

export const toPublic = (r: ConnectionRow): EsbirroConnection => ({
  id: r.id,
  clientId: r.client_id,
  esbirros: r.esbirros ?? [],
  kind: r.kind,
  name: r.name,
  url: r.url,
  auth: authOf(r),
  username: r.username,
  hasSecret: !!r.secret_enc,
  tools: (r.info?.tools ?? []).map((t) => ({ name: t.name, readOnly: t.readOnly })),
  account: r.info?.account ?? null,
  checkedAt: r.checked_at,
  checkError: r.check_error,
});

// null = falta correr docs/sql/2026-12-18-esbirros-conexiones-por-cliente.sql.
export async function listConnections(clientId: string): Promise<EsbirroConnection[] | null> {
  const { data, error } = await createAdminClient().from(TABLE).select(COLUMNS).eq("client_id", clientId).order("created_at").returns<ConnectionRow[]>();
  if (error) {
    // 42703: todavía tiene la columna esbirro y no esbirros (falta la migración).
    if (isMissingTable(error) || error.code === "42703") return null;
    throw error;
  }
  return (data ?? []).map(toPublic);
}

async function rowsFor(esbirro: string, clientId: string): Promise<ConnectionRow[]> {
  const { data, error } = await createAdminClient()
    .from(TABLE)
    .select(COLUMNS)
    .eq("client_id", clientId)
    .contains("esbirros", [esbirro])
    .order("created_at")
    .returns<ConnectionRow[]>();
  if (error) {
    if (isMissingTable(error) || error.code === "42703") return [];
    throw error;
  }
  return data ?? [];
}

export async function getConnectionRow(id: string): Promise<ConnectionRow | null> {
  const { data, error } = await createAdminClient().from(TABLE).select(COLUMNS).eq("id", id).maybeSingle<ConnectionRow>();
  if (error && !isMissingTable(error)) throw error;
  return data ?? null;
}

export const sealSecret = (s: string) => seal(PURPOSE, s);

function mcpAuth(r: ConnectionRow): McpAuth {
  const secret = r.secret_enc ? unseal(PURPOSE, r.secret_enc) : null;
  if (r.secret_enc && secret === null) throw new McpError("No se pudo leer la credencial guardada: volvé a cargarla.");
  return { url: r.url, token: secret, username: r.username };
}

// Prueba la conexión y guarda lo que encontró (servidor y herramientas) o el error.
export async function checkConnection(r: ConnectionRow): Promise<{ ok: boolean; error: string | null }> {
  let info: ConnectionRow["info"] = r.info ?? {};
  let error: string | null = null;
  try {
    info = await checkMcp(mcpAuth(r));
    if (!info.tools?.length) error = "Se conectó, pero el servidor no ofrece ninguna herramienta.";
  } catch (e) {
    error = e instanceof Error ? e.message : "No se pudo conectar.";
    if (e instanceof Error && e.name === "TimeoutError") error = "El servidor no respondió a tiempo.";
  }
  if (error && r.kind === "wordpress" && /404|no respondió como/.test(error)) {
    error = `${error} Revisá que el sitio tenga activo el plugin MCP Adapter.`;
  }
  await createAdminClient()
    .from(TABLE)
    .update({ info, check_error: error, checked_at: new Date().toISOString(), updated_at: new Date().toISOString() })
    .eq("id", r.id);
  return { ok: !error, error };
}

// ---------- Herramientas para el loop del esbirro ----------

export type ConnectionToolUse = {
  definition: Anthropic.Tool;
  connectionId: string;
  // El nombre real en el servidor MCP.
  target: string;
  write: boolean;
  label: string;
};

const slug = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 16) || "mcp";

// Las herramientas de las conexiones del cliente que usa este esbirro y que
// andan. Salen de la lista guardada al probarlas: la charla no abre una sesión
// por turno. Prefijo wp_ / mcp_ (la interfaz dice "Mirando el WordPress").
export async function connectionTools(esbirro: string, clientId: string): Promise<{ tools: ConnectionToolUse[]; connections: EsbirroConnection[] }> {
  const rows = await rowsFor(esbirro, clientId);
  const tools: ConnectionToolUse[] = [];
  const used = new Set<string>();
  for (const r of rows) {
    if (r.check_error || !r.checked_at) continue;
    const prefix = `${r.kind === "wordpress" ? "wp" : "mcp"}_${slug(r.name)}`;
    const label = r.kind === "mcp" ? r.name : `${connectionTool(r.kind).label} (${r.name})`;
    for (const t of r.info?.tools ?? []) {
      let name = `${prefix}__${t.name.replace(/[^a-zA-Z0-9_-]/g, "_")}`.slice(0, 64);
      while (used.has(name)) name = `${name.slice(0, 60)}_${used.size}`;
      used.add(name);
      tools.push({
        definition: {
          name,
          description: `[${label}${t.readOnly ? "" : " · escribe: queda pendiente de aprobación"}] ${t.description}`.slice(0, 1024),
          input_schema: t.inputSchema as Anthropic.Tool["input_schema"],
        },
        connectionId: r.id,
        target: t.name,
        write: !t.readOnly,
        label,
      });
    }
  }
  return { tools, connections: rows.map(toPublic) };
}

export function actionSummary(tool: ConnectionToolUse, input: Record<string, unknown>) {
  const args = JSON.stringify(input);
  return `${tool.label}: ${tool.target}${args !== "{}" ? ` ${args.length > 300 ? `${args.slice(0, 300)}…` : args}` : ""}`;
}

// Corre una herramienta de una conexión (ya aprobada si escribe).
export async function runConnectionTool(connectionId: string, target: string, input: Record<string, unknown>): Promise<string> {
  const r = await getConnectionRow(connectionId);
  if (!r) throw new Error("La conexión ya no existe.");
  return callMcp(mcpAuth(r), target, input);
}
