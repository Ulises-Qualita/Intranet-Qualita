// Conexiones de los clientes para los esbirros (WordPress por MCP, MCP
// personalizado). Una conexión es de un cliente y la usan los esbirros que tiene
// marcados. Solo server: usa service_role (la tabla no tiene políticas), así que
// se llama después de validar que el usuario ve ese cliente (lib/esbirros/access.ts).
import type Anthropic from "@anthropic-ai/sdk";
import { canUseConnection, CONNECTION_TOOLS, connectionTool, isPersonal, type ConnectionAuth, type ConnectionKind, type EsbirroConnection } from "../esbirros-shared";
import { seal, unseal } from "../secret-box";
import { createAdminClient, isMissingTable } from "../supabase/server";
import { abilityReadsOnly, isExecutor, keepRules, runsAlone, type ToolRules } from "./review";
import { callMcp, checkMcp, McpAuthError, McpError, type McpAuth, type McpTool } from "./mcp";
import { needsRefresh, OAuthError, refreshGrant, type OAuthGrant } from "./oauth";
import type { PendingLogin } from "./oauth-cookie";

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
  // Accesos de un inicio de sesión (OAuthGrant), cifrados. Sin la columna, undefined:
  // docs/sql/2026-12-28-esbirros-login.sql.
  oauth_enc?: string | null;
  // rules: lo que un admin decidió sobre qué corre sin aprobación.
  info: { tools?: McpTool[]; account?: string | null; rules?: ToolRules } | null;
  checked_at: string | null;
  check_error: string | null;
  created_by: string | null;
};

// Todas: así lo que ya está conectado sigue andando aunque falte la última migración.
const COLUMNS = "*";

// Con accesos = inició sesión; con usuario = Basic; sin usuario pero con secreto = token; nada = sin credenciales.
export const authOf = (r: Pick<ConnectionRow, "username" | "secret_enc" | "oauth_enc">): ConnectionAuth => (r.oauth_enc ? "oauth" : r.username ? "basic" : r.secret_enc ? "token" : "none");

export const toPublic = (r: ConnectionRow): EsbirroConnection => ({
  id: r.id,
  clientId: r.client_id,
  esbirros: r.esbirros ?? [],
  kind: r.kind,
  name: r.name,
  url: r.url,
  auth: authOf(r),
  username: r.username,
  hasSecret: !!r.secret_enc || !!r.oauth_enc,
  tools: (r.info?.tools ?? []).map((t) => ({
    name: t.name,
    description: t.description,
    readOnly: runsAlone(t.name, t.readOnly, r.info?.rules),
    executor: isExecutor(t.name),
  })),
  account: r.info?.account ?? null,
  checkedAt: r.checked_at,
  checkError: r.check_error,
});

// Las del cliente y las cuentas personales de esa persona (Canva), que valen con
// cualquier cliente. Nunca las personales de otro.
const PERSONAL = CONNECTION_TOOLS.filter((t) => t.personal).map((t) => t.kind);
const mineOrClient = (clientId: string, userId: string) => `client_id.eq.${clientId},and(kind.in.(${PERSONAL.join(",")}),created_by.eq.${userId})`;

// null = falta correr docs/sql/2026-12-18-esbirros-conexiones-por-cliente.sql.
// (Con select * la columna que falta se nota en la fila, no en la consulta.)
export async function listConnections(clientId: string, userId: string): Promise<EsbirroConnection[] | null> {
  const { data, error } = await createAdminClient().from(TABLE).select(COLUMNS).or(mineOrClient(clientId, userId)).order("created_at").returns<ConnectionRow[]>();
  if (error) {
    // 42703: todavía tiene la columna esbirro y no esbirros (falta la migración).
    if (isMissingTable(error) || error.code === "42703") return null;
    throw error;
  }
  if (data?.some((r) => !("esbirros" in r))) return null;
  return (data ?? []).filter((r) => canUseConnection(r, userId)).map(toPublic);
}

async function rowsFor(esbirro: string, clientId: string, userId: string): Promise<ConnectionRow[]> {
  const { data, error } = await createAdminClient()
    .from(TABLE)
    .select(COLUMNS)
    .or(mineOrClient(clientId, userId))
    .contains("esbirros", [esbirro])
    .order("created_at")
    .returns<ConnectionRow[]>();
  if (error) {
    if (isMissingTable(error) || error.code === "42703") return [];
    throw error;
  }
  return (data ?? []).filter((r) => canUseConnection(r, userId));
}

export async function getConnectionRow(id: string): Promise<ConnectionRow | null> {
  const { data, error } = await createAdminClient().from(TABLE).select(COLUMNS).eq("id", id).maybeSingle<ConnectionRow>();
  if (error && !isMissingTable(error)) throw error;
  return data ?? null;
}

export const sealSecret = (s: string) => seal(PURPOSE, s);

const LOGIN_AGAIN = "El acceso venció o se quitó: hay que volver a iniciar sesión.";
class LoginError extends McpError {}

const grantOf = (r: ConnectionRow) => {
  const text = r.oauth_enc ? unseal(PURPOSE, r.oauth_enc) : null;
  if (!text) throw new LoginError(LOGIN_AGAIN);
  return JSON.parse(text) as OAuthGrant;
};

const LOCK_MS = 40_000;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Renueva el acceso, de a una llamada por vez: el permiso de renovación suele servir
// una sola vez. `stale` = el acceso que ya no sirve; si otra llamada lo cambió, vale ese.
async function renew(id: string, stale: string): Promise<OAuthGrant> {
  const db = createAdminClient();
  const until = Date.now() + LOCK_MS + 5_000;
  while (Date.now() < until) {
    const row = await getConnectionRow(id);
    if (!row) throw new McpError("La conexión ya no existe.");
    if (grantOf(row).access !== stale) return grantOf(row);

    const turn = new Date().toISOString();
    const { data: mine, error } = await db
      .from(TABLE)
      .update({ oauth_refreshing_at: turn })
      .eq("id", id)
      .or(`oauth_refreshing_at.is.null,oauth_refreshing_at.lt.${new Date(Date.now() - LOCK_MS).toISOString()}`)
      .select(COLUMNS)
      .returns<ConnectionRow[]>();
    if (error) throw new McpError("No se pudo renovar el acceso.");
    if (!mine?.length) {
      await wait(700);
      continue;
    }

    const current = mine[0]!;
    // Se suelta el turno solo si sigue siendo de esta llamada.
    const release = (fields: Record<string, unknown> = {}) =>
      db.from(TABLE).update({ ...fields, oauth_refreshing_at: null }).eq("id", id).eq("oauth_refreshing_at", turn);
    try {
      const grant = grantOf(current);
      if (grant.access !== stale) {
        await release();
        return grant;
      }
      const next = await refreshGrant(grant);
      const { error: failed } = await release({ oauth_enc: sealSecret(JSON.stringify(next)) });
      if (failed) console.error("[esbirros] no se guardó el acceso renovado", failed.message);
      return next;
    } catch (e) {
      await release();
      if (e instanceof OAuthError && e.expired) throw new LoginError(LOGIN_AGAIN);
      throw e instanceof McpError ? e : new McpError("No se pudo renovar el acceso. Probá de nuevo en un rato.");
    }
  }
  throw new McpError("No se pudo renovar el acceso a tiempo.");
}

// Corre algo contra el servidor con la credencial de la conexión. Con inicio de sesión,
// renueva el acceso si venció (antes, o si el servidor lo rechaza: con un 401 no llegó a
// hacer nada, así que se puede repetir). Si ya no hay forma, la conexión queda marcada.
async function withAuth<T>(r: ConnectionRow, run: (auth: McpAuth) => Promise<T>): Promise<T> {
  if (!r.oauth_enc) return run(mcpAuth(r));
  const { timeoutMs } = connectionTool(r.kind);
  const auth = (g: OAuthGrant): McpAuth => ({ url: r.url, token: g.access, timeoutMs });
  try {
    let grant = grantOf(r);
    if (needsRefresh(grant)) grant = await renew(r.id, grant.access);
    try {
      return await run(auth(grant));
    } catch (e) {
      if (!(e instanceof McpAuthError)) throw e;
    }
    try {
      return await run(auth(await renew(r.id, grant.access)));
    } catch (e) {
      throw e instanceof McpAuthError ? new LoginError(LOGIN_AGAIN) : e;
    }
  } catch (e) {
    if (e instanceof LoginError) {
      await createAdminClient().from(TABLE).update({ check_error: LOGIN_AGAIN, checked_at: new Date().toISOString() }).eq("id", r.id);
    }
    throw e;
  }
}

// Lo que se trae de la herramienta: accesos de OAuth o la contraseña de aplicación de WordPress.
export type LoginCredential = { grant: OAuthGrant } | { username: string; password: string };

// Guarda lo que dio el inicio de sesión, en una conexión nueva o en la que se estaba
// editando, y la prueba. El acceso al cliente ya lo validó el callback.
// revisar = se guardó, pero la prueba falló (el motivo queda en su tarjeta).
export async function saveLogin(login: PendingLogin, got: LoginCredential): Promise<"ok" | "revisar" | "fallo" | "sql" | "sql-herramientas"> {
  const db = createAdminClient();
  const tool = connectionTool(login.kind);
  const fields = {
    esbirros: login.esbirros,
    name: login.name || (login.kind === "wordpress" || login.kind === "mcp" ? new URL(login.url).hostname.replace(/^www\./, "") : tool.label),
    url: login.url,
    ...("grant" in got
      ? { username: null, secret_enc: null, oauth_enc: sealSecret(JSON.stringify(got.grant)), oauth_refreshing_at: null }
      : { username: got.username, secret_enc: sealSecret(got.password) }),
    updated_at: new Date().toISOString(),
  };
  // Una cuenta personal es una sola por persona: si ya la tenía, se actualiza esa.
  const personal = isPersonal(login.kind);
  const before = personal ? (await db.from(TABLE).select("id").eq("kind", login.kind).eq("created_by", login.userId).limit(1).returns<{ id: string }[]>()).data?.[0]?.id : login.connectionId;
  const { data, error } = before
    ? await db.from(TABLE).update(fields).eq("id", before).eq(personal ? "created_by" : "client_id", personal ? login.userId : login.clientId).eq("kind", login.kind).select(COLUMNS).returns<ConnectionRow[]>()
    : await db.from(TABLE).insert({ ...fields, client_id: login.clientId, kind: login.kind, created_by: login.userId }).select(COLUMNS).returns<ConnectionRow[]>();
  if (error || !data?.length) {
    console.error("[esbirros] saveLogin", error?.message ?? "sin fila");
    if (error?.code === "23514") return "sql-herramientas";
    return error && MISSING_COLUMN.includes(error.code) ? "sql" : "fallo";
  }
  return (await checkConnection(data[0]!)).ok ? "ok" : "revisar";
}

// PostgREST avisa PGRST204 al escribir una columna que no conoce; Postgres, 42703.
const MISSING_COLUMN = ["42703", "PGRST204"];

// false = falta docs/sql/2026-12-28-esbirros-login.sql.
export async function loginReady() {
  const { error } = await createAdminClient().from(TABLE).select("oauth_enc, oauth_refreshing_at").limit(1);
  return !error;
}

function mcpAuth(r: ConnectionRow): McpAuth {
  const secret = r.secret_enc ? unseal(PURPOSE, r.secret_enc) : null;
  if (r.secret_enc && secret === null) throw new McpError("No se pudo leer la credencial guardada: volvé a cargarla.");
  const { header, timeoutMs } = connectionTool(r.kind);
  return { url: r.url, token: secret, username: r.username, header, timeoutMs };
}

// Prueba la conexión y guarda lo que encontró (servidor y herramientas) o el error.
export async function checkConnection(r: ConnectionRow): Promise<{ ok: boolean; error: string | null }> {
  let info: ConnectionRow["info"] = r.info ?? {};
  let error: string | null = null;
  try {
    const found = await withAuth(r, checkMcp);
    // Se relee: las marcas pudieron cambiar mientras respondía el servidor.
    const now = (await getConnectionRow(r.id))?.info;
    info = { ...found, rules: keepRules(now?.rules, now?.tools, found.tools) };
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

// Cómo se entra a un servidor MCP cualquiera, para no preguntárselo a la persona:
// se prueba sin credenciales y se mira si las pide.
export async function needsAuth(url: string): Promise<boolean> {
  try {
    await checkMcp({ url, token: null });
    return false;
  } catch (e) {
    if (e instanceof McpAuthError) return true;
    throw e;
  }
}

// ---------- Herramientas para el loop del esbirro ----------

export type ConnectionToolUse = {
  definition: Anthropic.Tool;
  connectionId: string;
  // El nombre real en el servidor MCP.
  target: string;
  // ¿Hay que aprobar este uso? Leer corre solo; lo que cambia algo, no.
  needsApproval: (input: Record<string, unknown>) => Promise<boolean>;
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

// execute-ability de WordPress: se le pregunta al sitio qué hace esa acción. Si no
// se puede saber, se pide aprobación.
async function abilityOnlyReads(r: ConnectionRow, input: Record<string, unknown>) {
  const ability = input.ability_name;
  const infoTool = r.info?.tools?.find((t) => /get[-_/]?ability[-_/]?info/i.test(t.name));
  if (typeof ability !== "string" || !infoTool) return false;
  try {
    return abilityReadsOnly(ability, await withAuth(r, (auth) => callMcp(auth, infoTool.name, { ability_name: ability })));
  } catch {
    return false;
  }
}

// Las herramientas de las conexiones del cliente que usa este esbirro y que
// andan. Salen de la lista guardada al probarlas: la charla no abre una sesión
// por turno. Prefijo wp_ / mcp_ (la interfaz dice "Mirando el WordPress").
export async function connectionTools(esbirro: string, clientId: string, userId: string): Promise<{ tools: ConnectionToolUse[]; connections: EsbirroConnection[] }> {
  const rows = await rowsFor(esbirro, clientId, userId);
  const tools: ConnectionToolUse[] = [];
  const used = new Set<string>();
  for (const r of rows) {
    if (r.check_error || !r.checked_at) continue;
    const prefix = `${r.kind === "wordpress" ? "wp" : "mcp"}_${slug(r.name)}`;
    const kindLabel = connectionTool(r.kind).label;
    const label = r.kind === "mcp" || r.name === kindLabel ? r.name : `${kindLabel} (${r.name})`;
    for (const t of r.info?.tools ?? []) {
      const alone = runsAlone(t.name, t.readOnly, r.info?.rules);
      const executor = isExecutor(t.name);
      let name = `${prefix}__${t.name.replace(/[^a-zA-Z0-9_-]/g, "_")}`.slice(0, 64);
      while (used.has(name)) name = `${name.slice(0, 60)}_${used.size}`;
      used.add(name);
      tools.push({
        definition: {
          name,
          description: `[${label}${alone ? "" : executor ? " · pide aprobación si la acción cambia algo" : " · pide aprobación antes de correr"}] ${t.description}`.slice(0, 1024),
          input_schema: t.inputSchema as Anthropic.Tool["input_schema"],
        },
        connectionId: r.id,
        target: t.name,
        needsApproval: async (input) => !alone && !(executor && (await abilityOnlyReads(r, input))),
        label,
      });
    }
  }
  return { tools, connections: rows.map(toPublic) };
}

// Título de la tarjeta; lo que se manda va aparte y entero (EsbirroAction.input).
export function actionSummary(tool: ConnectionToolUse, input: Record<string, unknown>) {
  const name = isExecutor(tool.target) && typeof input.ability_name === "string" ? input.ability_name : tool.target;
  return `${tool.label}: ${name.replace(/[-_/]+/g, " ")}`;
}

// Corre una herramienta de una conexión (ya aprobada si escribe). userId: quien la pide
// o la aprueba; una cuenta personal solo la usa su dueño.
export async function runConnectionTool(connectionId: string, target: string, input: Record<string, unknown>, userId: string): Promise<string> {
  const r = await getConnectionRow(connectionId);
  if (!r) throw new Error("La conexión ya no existe.");
  if (!canUseConnection(r, userId)) throw new Error("Esa cuenta es de otra persona: solo la puede usar quien la conectó.");
  return withAuth(r, (auth) => callMcp(auth, target, input));
}
