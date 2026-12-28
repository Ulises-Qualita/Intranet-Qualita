// Cliente MCP mínimo (transporte Streamable HTTP, JSON-RPC). Solo server.
//
// Se habla con el servidor desde acá, no con el conector MCP de la API, para
// poder frenar lo que escribe: una herramienta sin `readOnlyHint` queda
// pendiente hasta que una persona la aprueba (lib/esbirros/actions.ts).
// Cada uso abre su propia sesión (initialize → llamada): en serverless no hay
// dónde mantenerla abierta entre requests.
import { guardedFetch, safeUrl } from "./safe-url";

// Sin credenciales, con token (Bearer) o con usuario y contraseña (Basic: la
// contraseña de aplicación del MCP Adapter de WordPress).
// header: si el servicio espera la clave de otra forma (Metricool, Semrush).
export type McpAuth = {
  url: string;
  token: string | null;
  username?: string | null;
  header?: { name: string; prefix: string };
  timeoutMs?: number;
};

export type McpTool = {
  name: string;
  description: string;
  readOnly: boolean | null;
  inputSchema: Record<string, unknown>;
};

export class McpError extends Error {}
// 401: no aceptó la credencial (con inicio de sesión, se renueva y se reintenta).
export class McpAuthError extends McpError {}

// De la más nueva a la más vieja. Algunos servidores (el MCP Adapter de WordPress)
// aceptan solo revisiones exactas: si rechaza una, se prueba la siguiente; si
// contesta con otra que conocemos, se usa esa.
export const PROTOCOLS = ["2025-11-25", "2025-06-18", "2025-03-26"];

export function authHeader(auth: McpAuth): string | null {
  if (!auth.token) return null;
  if (auth.username) return `Basic ${Buffer.from(`${auth.username}:${auth.token.replace(/\s+/g, "")}`).toString("base64")}`;
  return `Bearer ${auth.token}`;
}

export function authHeaders(auth: McpAuth): Record<string, string> {
  if (auth.token && auth.header) return { [auth.header.name]: `${auth.header.prefix}${auth.token}` };
  const authorization = authHeader(auth);
  return authorization ? { Authorization: authorization } : {};
}

type RpcResponse = { jsonrpc: "2.0"; id?: number; result?: unknown; error?: { code: number; message: string } };

// La respuesta puede venir como JSON o como un stream SSE con uno o más mensajes.
export function parseRpcBody(body: string, contentType: string | null, id: number): RpcResponse | null {
  const messages: RpcResponse[] = [];
  if (contentType?.includes("text/event-stream")) {
    for (const event of body.split(/\r?\n\r?\n/)) {
      const data = event
        .split(/\r?\n/)
        .filter((l) => l.startsWith("data:"))
        .map((l) => l.slice(5).trimStart())
        .join("\n");
      if (!data) continue;
      try {
        messages.push(JSON.parse(data));
      } catch {}
    }
  } else if (body.trim()) {
    const parsed = JSON.parse(body);
    messages.push(...(Array.isArray(parsed) ? parsed : [parsed]));
  }
  return messages.find((m) => m.id === id) ?? null;
}

class Session {
  private nextId = 1;
  private sessionId: string | null = null;
  private protocol: string | null = null;

  constructor(
    private url: URL,
    private credentials: Record<string, string>,
    private timeoutMs = 45_000,
  ) {}

  private headers() {
    return {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      ...this.credentials,
      ...(this.sessionId ? { "Mcp-Session-Id": this.sessionId } : {}),
      ...(this.protocol ? { "MCP-Protocol-Version": this.protocol } : {}),
    };
  }

  async request(method: string, params: Record<string, unknown> = {}): Promise<unknown> {
    const id = this.nextId++;
    const res = await guardedFetch(this.url, {
      method: "POST",
      headers: this.headers(),
      body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
      timeoutMs: this.timeoutMs,
    });
    if (res.status === 401) throw new McpAuthError("No aceptó el usuario o la clave. Revisá que estén completos y vigentes.");
    if (res.status === 403) throw new McpError("Entró, pero esa cuenta no tiene permiso para esto. Probá con una que tenga más permisos.");
    if (res.status === 404) throw new McpError("No hay un servidor MCP en esa dirección (404).");
    if (!res.ok) throw new McpError(`El servidor MCP respondió ${res.status}.`);
    const sid = res.headers.get("mcp-session-id");
    if (sid) this.sessionId = sid;
    let msg: RpcResponse | null;
    try {
      msg = parseRpcBody(await res.text(), res.headers.get("content-type"), id);
    } catch {
      throw new McpError("El servidor no respondió como un servidor MCP.");
    }
    if (!msg) throw new McpError("El servidor MCP no devolvió respuesta.");
    if (msg.error) throw new McpError(`MCP: ${msg.error.message}`);
    return msg.result;
  }

  async open() {
    type Init = { protocolVersion?: string; serverInfo?: { name?: string; version?: string } } | undefined;
    let init: Init;
    let last: unknown = null;
    for (const version of PROTOCOLS) {
      try {
        init = (await this.request("initialize", {
          protocolVersion: version,
          capabilities: {},
          clientInfo: { name: "intranet", version: "1.0.0" },
        })) as Init;
        this.protocol = init?.protocolVersion && PROTOCOLS.includes(init.protocolVersion) ? init.protocolVersion : version;
        last = null;
        break;
      } catch (e) {
        last = e;
        // Solo se reintenta si el servidor no entendió la versión (400 o error de RPC).
        if (!(e instanceof McpError) || !/400|MCP:/.test(e.message)) break;
        this.sessionId = null;
      }
    }
    if (last) throw last;
    // La notificación no tiene respuesta (202); si falla, se sigue igual.
    await guardedFetch(this.url, {
      method: "POST",
      headers: this.headers(),
      body: JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }),
    }).catch(() => null);
    return init?.serverInfo ?? null;
  }
}

function session(auth: McpAuth) {
  const url = safeUrl(auth.url);
  if (typeof url === "string") throw new McpError(url);
  return new Session(url, authHeaders(auth), auth.timeoutMs);
}

// Para "Probar": nombre del servidor y sus herramientas (se guardan en la conexión).
export async function checkMcp(auth: McpAuth): Promise<{ account: string | null; tools: McpTool[] }> {
  const s = session(auth);
  const server = await s.open();
  const tools: McpTool[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < 10; page++) {
    const res = (await s.request("tools/list", cursor ? { cursor } : {})) as {
      tools?: { name: string; description?: string; inputSchema?: Record<string, unknown>; annotations?: { readOnlyHint?: boolean } }[];
      nextCursor?: string;
    };
    for (const t of res.tools ?? []) {
      tools.push({
        name: t.name,
        description: (t.description ?? "").slice(0, 1000),
        // null = el servidor no lo declara.
        readOnly: typeof t.annotations?.readOnlyHint === "boolean" ? t.annotations.readOnlyHint : null,
        inputSchema: t.inputSchema?.type === "object" ? t.inputSchema : { type: "object", properties: {} },
      });
    }
    cursor = res.nextCursor;
    if (!cursor) break;
  }
  return { account: server?.name ? `${server.name}${server.version ? ` ${server.version}` : ""}` : null, tools };
}

// Tope de una lectura (~50.000 tokens). Pasado eso se corta y se dice: un esbirro que
// no sabe que le falta una parte la da por completa.
const MAX_RESULT = 200_000;

export function limitResult(text: string) {
  if (text.length <= MAX_RESULT) return text;
  return `${text.slice(0, MAX_RESULT)}\n[Resultado cortado: faltan ${text.length - MAX_RESULT} caracteres de ${text.length}. No está completo.]`;
}

// n8n manda dos veces el mismo flujo (el editado y la versión activa): si son la
// misma versión, alcanza con uno.
export function compactWorkflow(text: string) {
  try {
    const data = JSON.parse(text);
    const w = data?.workflow;
    if (!w?.activeVersion || !w.versionId || w.versionId !== w.activeVersionId) return text;
    w.activeVersion = "Igual a este flujo (misma versión): no se repite.";
    return JSON.stringify(data);
  } catch {
    return text;
  }
}

// Corre una herramienta y devuelve su texto (lo que el modelo puede leer).
export async function callMcp(auth: McpAuth, tool: string, args: Record<string, unknown>): Promise<string> {
  const s = session(auth);
  await s.open();
  const res = (await s.request("tools/call", { name: tool, arguments: args })) as {
    content?: { type: string; text?: string }[];
    structuredContent?: unknown;
    isError?: boolean;
  };
  const text =
    (res.content ?? [])
      .map((c) => (c.type === "text" ? c.text : `[${c.type}]`))
      .filter(Boolean)
      .join("\n") || (res.structuredContent ? JSON.stringify(res.structuredContent) : "");
  if (res.isError) throw new McpError(text || "La herramienta devolvió un error.");
  return limitResult(tool === "get_workflow_details" ? compactWorkflow(text) : text);
}
