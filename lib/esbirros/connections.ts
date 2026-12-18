// Conexiones de los esbirros (WordPress, MCP) por cliente. Solo server: usa
// service_role (la tabla no tiene políticas), así que se llama después de validar
// que el usuario ve ese cliente (visibleClient en lib/esbirros/access.ts).
import type Anthropic from "@anthropic-ai/sdk";
import type { ConnectionKind, EsbirroConnection } from "../esbirros-shared";
import { seal, unseal } from "../secret-box";
import { createAdminClient, isMissingTable } from "../supabase/server";
import { callMcp, checkMcp, McpError, type McpTool } from "./mcp";
import { checkWordPress, isWpWrite, runWordPress, WP_READ_TOOLS, WP_WRITE_TOOLS, WpError, wpSummary } from "./wordpress";

const TABLE = "intranet_esbirro_connections";
const PURPOSE = "esbirro-connection";

type Row = {
  id: string;
  esbirro: string;
  client_id: string;
  kind: ConnectionKind;
  name: string;
  url: string;
  username: string | null;
  secret_enc: string | null;
  info: { tools?: McpTool[]; account?: string | null } | null;
  checked_at: string | null;
  check_error: string | null;
};

const COLUMNS = "id, esbirro, client_id, kind, name, url, username, secret_enc, info, checked_at, check_error";

export const toPublic = (r: Row): EsbirroConnection => ({
  id: r.id,
  esbirro: r.esbirro,
  clientId: r.client_id,
  kind: r.kind,
  name: r.name,
  url: r.url,
  username: r.username,
  hasSecret: !!r.secret_enc,
  tools: (r.info?.tools ?? []).map((t) => ({ name: t.name, readOnly: t.readOnly })),
  account: r.info?.account ?? null,
  checkedAt: r.checked_at,
  checkError: r.check_error,
});

// null = falta correr docs/sql/2026-12-18-esbirrillos.sql.
export async function listConnections(clientIds: string[]): Promise<EsbirroConnection[] | null> {
  if (!clientIds.length) return [];
  const { data, error } = await createAdminClient().from(TABLE).select(COLUMNS).in("client_id", clientIds).order("created_at").returns<Row[]>();
  if (error) {
    if (isMissingTable(error)) return null;
    throw error;
  }
  return (data ?? []).map(toPublic);
}

async function rowsFor(esbirro: string, clientId: string): Promise<Row[]> {
  const { data, error } = await createAdminClient().from(TABLE).select(COLUMNS).eq("esbirro", esbirro).eq("client_id", clientId).order("created_at").returns<Row[]>();
  if (error) {
    if (isMissingTable(error)) return [];
    throw error;
  }
  return data ?? [];
}

export async function getConnectionRow(id: string): Promise<Row | null> {
  const { data, error } = await createAdminClient().from(TABLE).select(COLUMNS).eq("id", id).maybeSingle<Row>();
  if (error && !isMissingTable(error)) throw error;
  return data ?? null;
}

const secretOf = (r: Row) => (r.secret_enc ? unseal(PURPOSE, r.secret_enc) : null);
export const sealSecret = (s: string) => seal(PURPOSE, s);

// Prueba la conexión y guarda lo que encontró (herramientas, usuario) o el error.
export async function checkConnection(r: Row): Promise<{ ok: boolean; error: string | null }> {
  let info: Row["info"] = r.info ?? {};
  let error: string | null = null;
  try {
    const secret = secretOf(r);
    if (r.secret_enc && secret === null) throw new Error("No se pudo leer el secreto guardado: volvé a cargarlo.");
    if (r.kind === "wordpress") {
      if (!r.username || !secret) throw new Error("Faltan el usuario o la contraseña de aplicación.");
      info = { account: (await checkWordPress({ url: r.url, username: r.username, password: secret })).account };
    } else {
      info = await checkMcp({ url: r.url, token: secret });
    }
  } catch (e) {
    error = e instanceof WpError || e instanceof McpError || e instanceof Error ? e.message : "No se pudo conectar.";
    if (e instanceof Error && e.name === "TimeoutError") error = "El sitio no respondió a tiempo.";
  }
  await createAdminClient()
    .from(TABLE)
    .update({ info, check_error: error, checked_at: new Date().toISOString(), updated_at: new Date().toISOString() })
    .eq("id", r.id);
  return { ok: !error, error };
}

// ---------- Herramientas para el loop del esbirro ----------

export type ConnectionTool = {
  definition: Anthropic.Tool;
  connectionId: string;
  // El nombre real en el servidor (MCP) o en wordpress.ts.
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

// Las herramientas de todas las conexiones que andan. Las del MCP salen de la
// lista guardada al probarla, así la charla no abre una sesión por turno.
export async function connectionTools(esbirro: string, clientId: string): Promise<{ tools: ConnectionTool[]; connections: EsbirroConnection[] }> {
  const rows = await rowsFor(esbirro, clientId);
  const tools: ConnectionTool[] = [];
  const used = new Set<string>();
  for (const r of rows) {
    if (r.check_error || !r.checked_at) continue;
    if (r.kind === "wordpress") {
      for (const t of [...WP_READ_TOOLS, ...WP_WRITE_TOOLS]) {
        tools.push({ definition: t, connectionId: r.id, target: t.name, write: isWpWrite(t.name), label: `WordPress (${r.name})` });
      }
      continue;
    }
    const prefix = `mcp_${slug(r.name)}`;
    for (const t of r.info?.tools ?? []) {
      let name = `${prefix}__${t.name.replace(/[^a-zA-Z0-9_-]/g, "_")}`.slice(0, 64);
      while (used.has(name)) name = `${name.slice(0, 60)}_${used.size}`;
      used.add(name);
      tools.push({
        definition: {
          name,
          description: `[${r.name}${t.readOnly ? "" : " · escribe: queda pendiente de aprobación"}] ${t.description}`.slice(0, 1024),
          input_schema: t.inputSchema as Anthropic.Tool["input_schema"],
        },
        connectionId: r.id,
        target: t.name,
        write: !t.readOnly,
        label: r.name,
      });
    }
  }
  return { tools, connections: rows.map(toPublic) };
}

export function actionSummary(tool: ConnectionTool, input: Record<string, unknown>) {
  if (tool.definition.name.startsWith("wp_")) return wpSummary(tool.target, input);
  const args = JSON.stringify(input);
  return `${tool.label}: ${tool.target}${args !== "{}" ? ` ${args.length > 300 ? `${args.slice(0, 300)}…` : args}` : ""}`;
}

// Corre una herramienta de una conexión (ya aprobada si escribe).
export async function runConnectionTool(connectionId: string, target: string, input: Record<string, unknown>): Promise<string> {
  const r = await getConnectionRow(connectionId);
  if (!r) throw new Error("La conexión ya no existe.");
  const secret = secretOf(r);
  if (r.secret_enc && secret === null) throw new Error("No se pudo leer el secreto de la conexión: volvé a cargarlo.");
  if (r.kind === "wordpress") {
    if (!r.username || !secret) throw new Error("La conexión de WordPress no tiene usuario o contraseña.");
    return JSON.stringify(await runWordPress({ url: r.url, username: r.username, password: secret }, target, input));
  }
  return callMcp({ url: r.url, token: secret }, target, input);
}
