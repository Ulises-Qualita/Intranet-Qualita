import { describe, expect, it } from "vitest";
import { MemoryFs, memoryPath } from "@/lib/esbirros/memory-fs";
import { parseRpcBody } from "@/lib/esbirros/mcp";
import { criteriaBlock } from "@/lib/esbirros/prompt";
import { safeUrl } from "@/lib/esbirros/safe-url";
import { ESBIRROS, INTRANET_TOOLS } from "@/lib/esbirros-shared";
import { BRAIN_AREAS } from "@/lib/brains";

const fs = (files: Record<string, string> = {}) => new MemoryFs(new Map(Object.entries(files)));

describe("memoria del esbirro (memory tool)", () => {
  it("no deja salir de /memories", () => {
    expect(memoryPath("/memories/sitio.md")).toBe("/memories/sitio.md");
    expect(memoryPath("/memories//a/./b.md")).toBe("/memories/a/b.md");
    expect(() => memoryPath("/memories/../etc/passwd")).toThrow();
    expect(() => memoryPath("/otra/cosa.md")).toThrow();
  });

  it("crea, ve, reemplaza e inserta", () => {
    const m = fs();
    expect(m.run({ command: "view", path: "/memories" })).toContain("vacía");
    m.run({ command: "create", path: "/memories/sitio.md", file_text: "linea 1\nlinea 2" });
    expect(m.run({ command: "view", path: "/memories" })).toContain("/memories/sitio.md");
    m.run({ command: "str_replace", path: "/memories/sitio.md", old_str: "linea 2", new_str: "dos" });
    m.run({ command: "insert", path: "/memories/sitio.md", insert_line: 0, insert_text: "cero" });
    expect(m.run({ command: "view", path: "/memories/sitio.md" })).toBe("     1\tcero\n     2\tlinea 1\n     3\tdos");
    expect(m.changes.filter((c) => c.type === "put")).toHaveLength(3);
  });

  it("str_replace pide un texto único", () => {
    const m = fs({ "/memories/a.md": "x x" });
    expect(() => m.run({ command: "str_replace", path: "/memories/a.md", old_str: "x", new_str: "y" })).toThrow(/2 veces/);
    expect(() => m.run({ command: "str_replace", path: "/memories/a.md", old_str: "z", new_str: "y" })).toThrow(/no está/);
  });

  it("borra y mueve carpetas enteras", () => {
    const m = fs({ "/memories/web/a.md": "a", "/memories/web/b.md": "b", "/memories/c.md": "c" });
    m.run({ command: "rename", old_path: "/memories/web", new_path: "/memories/sitio" });
    expect(m.run({ command: "view", path: "/memories" })).toContain("/memories/sitio/a.md");
    m.run({ command: "delete", path: "/memories/sitio" });
    expect(m.run({ command: "view", path: "/memories" })).not.toContain("sitio");
    expect(() => m.run({ command: "delete", path: "/memories" })).toThrow();
  });
});

describe("cliente MCP", () => {
  it("lee la respuesta en JSON o en SSE", () => {
    expect(parseRpcBody('{"jsonrpc":"2.0","id":1,"result":{"ok":true}}', "application/json", 1)?.result).toEqual({ ok: true });
    const sse = 'event: message\r\ndata: {"jsonrpc":"2.0","method":"notifications/progress"}\r\n\r\nevent: message\r\ndata: {"jsonrpc":"2.0","id":2,"result":{"tools":[]}}\r\n\r\n';
    expect(parseRpcBody(sse, "text/event-stream", 2)?.result).toEqual({ tools: [] });
    expect(parseRpcBody(sse, "text/event-stream", 3)).toBeNull();
  });
});

describe("lecturas largas", () => {
  it("avisa cuando corta un resultado", async () => {
    const { limitResult } = await import("@/lib/esbirros/mcp");
    expect(limitResult("corto")).toBe("corto");
    expect(limitResult("x".repeat(200_010))).toMatch(/\[Resultado cortado: faltan 10 caracteres/);
  });

  it("no repite la versión activa de un flujo de n8n si es la misma", async () => {
    const { compactWorkflow } = await import("@/lib/esbirros/mcp");
    const flow = (active: string) => JSON.stringify({ workflow: { versionId: "a", activeVersionId: active, nodes: [1], activeVersion: { nodes: [1] } } });
    expect(JSON.parse(compactWorkflow(flow("a"))).workflow).toMatchObject({ nodes: [1], activeVersion: expect.stringContaining("misma versión") });
    expect(compactWorkflow(flow("b"))).toBe(flow("b"));
    expect(compactWorkflow("no es json")).toBe("no es json");
  });

  it("distingue un pedido en curso de uno que se cortó", async () => {
    const { workStatus } = await import("@/lib/esbirros/pending");
    const min = 60_000;
    expect(workStatus({ status: "running", startedAt: 0 }, 2 * min)).toBe("running");
    expect(workStatus({ status: "running", startedAt: 0 }, 14 * min)).toBe("paused");
    expect(workStatus({ status: "paused", startedAt: 0 }, 2 * min)).toBe("paused");
    expect(workStatus({ status: "paused", startedAt: 0 }, 90 * min)).toBe("old");
  });

  it("al seguir con otras herramientas saca el razonamiento y deja el resto", async () => {
    const { fingerprint, withoutThinking } = await import("@/lib/esbirros/pending");
    expect(fingerprint("m", "s", [1])).not.toBe(fingerprint("m", "s", [2]));
    const text = { type: "text" as const, text: "hola" };
    expect(withoutThinking([{ role: "user", content: "a" }, { role: "assistant", content: [{ type: "thinking", thinking: "", signature: "x" }, text] }])).toEqual([
      { role: "user", content: "a" },
      { role: "assistant", content: [text] },
    ]);
  });
});

describe("URLs de las conexiones", () => {
  it("acepta https público y rechaza lo interno", () => {
    expect(safeUrl("https://www.cliente.com")).toBeInstanceOf(URL);
    for (const bad of ["http://cliente.com", "https://localhost/mcp", "https://10.0.0.5", "https://192.168.1.1", "https://user:pw@cliente.com", "https://intranet", "https://[::1]/", "nada"]) {
      expect(typeof safeUrl(bad)).toBe("string");
    }
  });
});

describe("catálogo y criterio", () => {
  it("hay un esbirro y una lista de herramientas por cerebro", () => {
    expect(ESBIRROS.map((e) => e.key)).toEqual(BRAIN_AREAS.map((a) => a.key));
    for (const a of BRAIN_AREAS) expect(INTRANET_TOOLS[a.key]).toBeDefined();
  });

  it("los criterios de importancia alta van primero", () => {
    expect(
      criteriaBlock([
        { text: "b", importance: "baja" },
        { text: "a", importance: "alta" },
      ]),
    ).toBe("- (alta) a\n- (baja) b");
  });
});

describe("conexiones por MCP", () => {
  it("arma el endpoint del MCP Adapter con la dirección del sitio", async () => {
    const { wordpressMcpUrl } = await import("@/lib/esbirros-shared");
    expect(wordpressMcpUrl("https://www.cliente.com/")).toBe("https://www.cliente.com/wp-json/mcp/mcp-adapter-default-server");
    expect(wordpressMcpUrl("cliente.com")).toBe("https://cliente.com/wp-json/mcp/mcp-adapter-default-server");
    expect(wordpressMcpUrl("https://cliente.com/wp-json/otro/server")).toBe("https://cliente.com/wp-json/otro/server");
    expect(wordpressMcpUrl("https://cliente.com/?rest_route=/mcp/x")).toBe("https://cliente.com/?rest_route=/mcp/x");
  });

  it("arma la dirección de n8n y fija la de los servicios con servidor único", async () => {
    const { connectionUrl } = await import("@/lib/esbirros-shared");
    expect(connectionUrl("n8n", "n8n.cliente.com/")).toBe("https://n8n.cliente.com/mcp-server/http");
    expect(connectionUrl("n8n", "https://n8n.cliente.com/home/workflows")).toBe("https://n8n.cliente.com/mcp-server/http");
    expect(connectionUrl("n8n", "https://n8n.cliente.com/mcp/abc")).toBe("https://n8n.cliente.com/mcp/abc");
    expect(connectionUrl("metricool", "https://otro.com/mcp")).toBe("https://ai.metricool.com/mcp");
    expect(connectionUrl("mcp", "https://otro.com/mcp")).toBe("https://otro.com/mcp");
  });

  it("manda la clave como la espera cada servicio", async () => {
    const { authHeaders } = await import("@/lib/esbirros/mcp");
    const { connectionTool } = await import("@/lib/esbirros-shared");
    const send = (kind: string) => authHeaders({ url: "", token: "k", header: connectionTool(kind).header });
    expect(send("metricool")).toEqual({ "X-Mc-Auth": "k" });
    expect(send("semrush")).toEqual({ Authorization: "Apikey k" });
    expect(send("n8n")).toEqual({ Authorization: "Bearer k" });
    expect(authHeaders({ url: "", token: null })).toEqual({});
  });

  it("manda Basic con usuario y Bearer sin usuario", async () => {
    const { authHeader } = await import("@/lib/esbirros/mcp");
    expect(authHeader({ url: "", token: null })).toBeNull();
    expect(authHeader({ url: "", token: "abc" })).toBe("Bearer abc");
    expect(authHeader({ url: "", token: "ab cd", username: "ia" })).toBe(`Basic ${Buffer.from("ia:abcd").toString("base64")}`);
  });
});
