import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CONNECTION_TOOLS, connectionTool, connectionWays, matchesTool, PENDING_TOOLS, TOOL_CATEGORIES } from "@/lib/esbirros-shared";
import { authorizeUrl, findWordpress, siteBases } from "@/lib/esbirros/wp-site";

const BACK = "https://intranet.demo.com/api/esbirrillos/conexiones/callback";
const index = (extra: object = {}) => ({
  namespaces: ["wp/v2", "mcp"],
  authentication: { "application-passwords": { endpoints: { authorization: "https://www.demo.com/wp-admin/authorize-application.php" } } },
  ...extra,
});
let routes: Record<string, unknown>;
beforeEach(() => {
  routes = { "https://www.demo.com/wp-json/": index() };
  vi.stubGlobal("fetch", async (url: URL) => {
    const body = routes[String(url)];
    return body ? new Response(JSON.stringify(body), { status: 200 }) : new Response("", { status: 404 });
  });
});
afterEach(() => vi.unstubAllGlobals());

describe("entrar a un WordPress sin copiar claves", () => {
  it("encuentra el sitio aunque se escriba sin https, sin www o desde el panel", async () => {
    for (const typed of ["demo.com", "http://www.demo.com/", "https://demo.com/wp-admin/index.php", "www.demo.com/contacto"]) {
      expect(await findWordpress(typed)).toMatchObject({ mcpUrl: "https://www.demo.com/wp-json/mcp/mcp-adapter-default-server", hasAdapter: true });
    }
  });

  it("funciona sin enlaces permanentes y avisa si falta el plugin", async () => {
    routes = { "https://www.demo.com/?rest_route=/": index({ namespaces: ["wp/v2"] }) };
    const site = await findWordpress("www.demo.com");
    expect(site.mcpUrl).toBe("https://www.demo.com/?rest_route=/mcp/mcp-adapter-default-server");
    expect(site.hasAdapter).toBe(false);
    expect(site.installUrl).toBe("https://www.demo.com/wp-admin/plugin-install.php?s=mcp-adapter&tab=search&type=term");
  });

  it("no manda a la persona a otro sitio ni a direcciones internas", async () => {
    routes["https://www.demo.com/wp-json/"] = index({ authentication: { "application-passwords": { endpoints: { authorization: "https://malo.com/wp-admin/authorize-application.php" } } } });
    await expect(findWordpress("demo.com")).rejects.toThrow(/contraseñas de aplicación/);
    expect(() => siteBases("https://192.168.0.1")).toThrow();
    await expect(findWordpress("otro.com")).rejects.toThrow(/No encontramos/);
  });

  it("arma la ida con la vuelta y el state, también si no acepta", async () => {
    const url = new URL(authorizeUrl(await findWordpress("demo.com"), BACK, "s1"));
    expect(url.origin + url.pathname).toBe("https://www.demo.com/wp-admin/authorize-application.php");
    expect(url.searchParams.get("success_url")).toBe(`${BACK}?state=s1`);
    expect(url.searchParams.get("reject_url")).toBe(`${BACK}?state=s1&success=false`);
  });
});

describe("formas de conectar", () => {
  const ways = (kind: string, current: Parameters<typeof connectionWays>[1] = null) => connectionWays(connectionTool(kind), current).map((w) => w.way);

  it("ofrece varias en cada herramienta, con la más fácil primero", () => {
    // Una cuenta personal (Canva) solo la conecta su dueño, entrando.
    for (const t of CONNECTION_TOOLS) expect(ways(t.kind).length).toBeGreaterThan(t.personal ? 0 : 1);
    for (const k of ["wordpress", "n8n", "metricool", "notion", "semrush", "ahrefs"]) expect(ways(k)[0]).toBe("login");
    expect(ways("mcp")[0]).toBe("auto");
    expect(ways("meta_ads")).toEqual(["token", "ask"]);
  });

  it("al editar está la forma con la que se conectó", () => {
    expect(ways("notion", "oauth")).toContain("oauth");
    expect(ways("wordpress", "token")).toContain("token");
    expect(ways("wordpress", "basic")).toContain("basic");
    expect(ways("mcp", "none")).toContain("none");
    expect(ways("n8n", "token")).not.toContain("ask");
  });
});

describe("buscador del catálogo", () => {
  const all = [...CONNECTION_TOOLS, ...PENDING_TOOLS];
  const find = (f: Partial<Parameters<typeof matchesTool>[1]>) => all.filter((t) => matchesTool(t, { query: "", category: "", ...f })).map((t) => t.label);

  it("encuentra por nombre, tema, para qué sirve o esbirro, sin importar acentos", () => {
    expect(find({ query: "MAILCH" })).toEqual(["Mailchimp"]);
    expect(find({ query: "reunión" })).toContain("Fireflies");
    expect(find({ query: "newsletter correo" })).toEqual(["Klaviyo", "Mailchimp"]);
    expect(find({ query: "diseño" })).toEqual(expect.arrayContaining(["Miro", "Figma", "Canva"]));
    expect(find({ query: "redi" })).toContain("LinkedIn");
    expect(find({ query: "zzz" })).toEqual([]);
  });

  it("los filtros se combinan y todos los temas tienen herramientas", () => {
    expect(find({}).length).toBe(all.length);
    expect(find({ category: "sitio", query: "wordpress" })).toEqual(["WordPress"]);
    for (const c of TOOL_CATEGORIES) expect(find({ category: c.key }).length).toBeGreaterThan(0);
  });
});
