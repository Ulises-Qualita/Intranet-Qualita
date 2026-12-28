import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { coversResource, exchangeCode, needsRefresh, refreshGrant, startOAuth, wellKnown, type OAuthGrant } from "@/lib/esbirros/oauth";
import { openLogin, sealLogin, type PendingOAuth } from "@/lib/esbirros/oauth-cookie";

const MCP = "https://mcp.demo.com/mcp";
const BACK = "https://intranet.demo.com/api/esbirrillos/conexiones/callback";
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const meta = {
  issuer: "https://auth.demo.com",
  authorization_endpoint: "https://auth.demo.com/authorize",
  token_endpoint: "https://auth.demo.com/token",
  registration_endpoint: "https://auth.demo.com/register",
  code_challenge_methods_supported: ["S256"],
  token_endpoint_auth_methods_supported: ["none", "client_secret_post"],
};

let routes: Record<string, (init?: RequestInit) => Response>;
beforeEach(() => {
  process.env.ESBIRROS_SECRETS_KEY = "clave-de-prueba";
  routes = {
    "https://mcp.demo.com/.well-known/oauth-protected-resource": () => json({ resource: MCP, authorization_servers: ["https://auth.demo.com"], scopes_supported: ["a", "b"] }),
    "https://auth.demo.com/.well-known/oauth-authorization-server": () => json(meta),
    "https://auth.demo.com/register": () => json({ client_id: "app", client_secret: "s3", token_endpoint_auth_method: "client_secret_post" }, 201),
  };
  vi.stubGlobal("fetch", async (url: URL, init?: RequestInit) => routes[String(url)]?.(init) ?? new Response("", { status: 404 }));
});
afterEach(() => vi.unstubAllGlobals());

describe("inicio de sesión en una herramienta", () => {
  it("descubre el servicio, registra la app y arma la dirección", async () => {
    const s = await startOAuth(MCP, BACK);
    const url = new URL(s.url);
    expect(url.origin + url.pathname).toBe("https://auth.demo.com/authorize");
    expect(Object.fromEntries(url.searchParams)).toMatchObject({ client_id: "app", redirect_uri: BACK, state: s.state, resource: MCP, scope: "a b", code_challenge_method: "S256" });
    expect(s.url).not.toContain(s.verifier);
    expect(s.app).toMatchObject({ clientSecret: "s3", clientAuth: "client_secret_post" });
  });

  it("no sigue si el servicio declara otra dirección u otro emisor", async () => {
    routes["https://mcp.demo.com/.well-known/oauth-protected-resource"] = () => json({ resource: "https://otro.com/mcp", authorization_servers: ["https://auth.demo.com"] });
    await expect(startOAuth(MCP, BACK)).rejects.toThrow(/otra dirección/);
    routes["https://mcp.demo.com/.well-known/oauth-protected-resource"] = () => json({ resource: MCP, authorization_servers: ["https://auth.demo.com"] });
    routes["https://auth.demo.com/.well-known/oauth-authorization-server"] = () => json({ ...meta, issuer: "https://otro.com" });
    await expect(startOAuth(MCP, BACK)).rejects.toThrow(/no informó cómo/);
  });

  it("el recurso tiene que cubrir la dirección del MCP", () => {
    expect(coversResource("https://mcp.demo.com", new URL(MCP))).toBe(true);
    expect(coversResource("https://mcp.demo.com/mc", new URL(MCP))).toBe(false);
    expect(wellKnown(new URL("https://a.com/x/"), "n").map(String)).toEqual(["https://a.com/.well-known/n/x", "https://a.com/.well-known/n"]);
  });

  it("canjea y renueva; conserva el permiso de renovación si no viene otro", async () => {
    const { app, verifier } = await startOAuth(MCP, BACK);
    const sent: URLSearchParams[] = [];
    routes[meta.token_endpoint] = (init) => {
      sent.push(new URLSearchParams(String(init?.body)));
      return json(sent.length === 1 ? { access_token: "a1", refresh_token: "r1", expires_in: 3600 } : { access_token: "a2" });
    };
    const first = await exchangeCode(app, "code", verifier, BACK);
    expect(Object.fromEntries(sent[0]!)).toMatchObject({ grant_type: "authorization_code", code_verifier: verifier, client_secret: "s3", resource: MCP });
    expect(needsRefresh(first)).toBe(false);
    expect(needsRefresh(first, first.expiresAt! - 30_000)).toBe(true);
    expect(await refreshGrant(first)).toMatchObject({ access: "a2", refresh: "r1", expiresAt: null });
    expect(Object.fromEntries(sent[1]!)).toMatchObject({ grant_type: "refresh_token", refresh_token: "r1" });
  });

  it("distingue un acceso vencido de una falla pasajera", async () => {
    const { app } = await startOAuth(MCP, BACK);
    const grant: OAuthGrant = { ...app, access: "a", refresh: "r", expiresAt: null };
    routes[meta.token_endpoint] = () => json({ error: "invalid_grant" }, 400);
    await expect(refreshGrant(grant)).rejects.toMatchObject({ expired: true });
    routes[meta.token_endpoint] = () => json({}, 503);
    await expect(refreshGrant(grant)).rejects.toMatchObject({ expired: false });
  });

  it("con una app propia no se registra y pide solo sus permisos", async () => {
    delete routes["https://auth.demo.com/register"];
    const { url, app } = await startOAuth(MCP, BACK, { clientId: "mia", clientSecret: "s", scope: "leer,escribir" });
    expect(new URL(url).searchParams.get("client_id")).toBe("mia");
    expect(new URL(url).searchParams.get("scope")).toBe("leer,escribir");
    expect(url).not.toContain("client_secret");
    expect(app).toMatchObject({ clientId: "mia", clientSecret: "s", clientAuth: "client_secret_post" });
  });

  it("reintenta sin clave propia y usa el servidor de accesos conocido", async () => {
    delete routes["https://mcp.demo.com/.well-known/oauth-protected-resource"];
    routes["https://auth.demo.com/register"] = (init) =>
      JSON.parse(String(init?.body)).token_endpoint_auth_method === "none" ? json({ client_id: "publica", token_endpoint_auth_method: "none" }, 201) : json({ error: "invalid_client_metadata" }, 400);
    await expect(startOAuth(MCP, BACK)).rejects.toThrow(/no ofrece/);
    const { app } = await startOAuth(MCP, BACK, null, "https://auth.demo.com");
    expect(app).toMatchObject({ clientId: "publica", clientSecret: null, clientAuth: "none", resource: MCP });
  });

  it("la cookie va cifrada, vence y no se puede tocar", () => {
    const login = { state: "s", verifier: "secreto", at: 1000 } as PendingOAuth;
    const value = sealLogin(login);
    expect(value).not.toContain("secreto");
    expect((openLogin(value, 2000) as PendingOAuth)?.verifier).toBe("secreto");
    expect(openLogin(value, 1000 + 1_801_000)).toBeNull();
    expect(openLogin(`${value.slice(0, -6)}AAAA==`, 2000)).toBeNull();
    expect(openLogin(undefined)).toBeNull();
  });
});
