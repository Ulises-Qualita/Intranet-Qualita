// Cliente MCP mínimo (transporte Streamable HTTP, JSON-RPC). Solo server.
//
// Se habla con el servidor desde acá, no con el conector MCP de la API, para
// poder frenar lo que escribe: una herramienta sin `readOnlyHint` queda
// pendiente hasta que una persona la aprueba (lib/esbirros/actions.ts).
// Cada uso abre su propia sesión (initialize → llamada): en serverless no hay
// dónde mantenerla abierta entre requests.
import { guardedFetch, safeUrl } from "./safe-url";

export type McpAuth = { url: string; token: string | null };

export type McpTool = {
  name: string;
  description: string;
  readOnly: boolean;
  inputSchema: Record<string, unknown>;
};

export class McpError extends Error {}

const PROTOCOL = "2025-06-18";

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
  private ready = false;

  constructor(
    private url: URL,
    private token: string | null,
  ) {}

  private headers() {
    return {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}),
      ...(this.sessionId ? { "Mcp-Session-Id": this.sessionId } : {}),
      ...(this.ready ? { "MCP-Protocol-Version": PROTOCOL } : {}),
    };
  }

  async request(method: string, params: Record<string, unknown> = {}): Promise<unknown> {
    const id = this.nextId++;
    const res = await guardedFetch(this.url, {
      method: "POST",
      headers: this.headers(),
      body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
      timeoutMs: 45_000,
    });
    if (res.status === 401 || res.status === 403) throw new McpError("El servidor MCP no aceptó el token.");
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
    const init = (await this.request("initialize", {
      protocolVersion: PROTOCOL,
      capabilities: {},
      clientInfo: { name: "intranet", version: "1.0.0" },
    })) as { serverInfo?: { name?: string; version?: string } } | undefined;
    this.ready = true;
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
  return new Session(url, auth.token);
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
        readOnly: t.annotations?.readOnlyHint === true,
        inputSchema: t.inputSchema?.type === "object" ? t.inputSchema : { type: "object", properties: {} },
      });
    }
    cursor = res.nextCursor;
    if (!cursor) break;
  }
  return { account: server?.name ? `${server.name}${server.version ? ` ${server.version}` : ""}` : null, tools };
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
  return text.slice(0, 60_000);
}
