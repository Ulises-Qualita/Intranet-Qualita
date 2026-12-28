// Inicio de sesión contra un servidor MCP (OAuth 2.1 con PKCE y registro automático
// de la app, como pide la especificación de MCP). Solo server.
//
// Se descubre todo desde la dirección del MCP: quién da los accesos, dónde se
// registra la intranet y dónde se canjean. Los accesos quedan cifrados en la
// conexión (oauth_enc) y se renuevan solos (connections.ts).
import { createHash, randomBytes } from "node:crypto";
import type { OwnApp } from "./own-app";
import { guardedFetch, safeUrl } from "./safe-url";

export class OAuthError extends Error {
  // El servicio ya no acepta este acceso: hay que volver a iniciar sesión.
  constructor(
    message: string,
    public expired = false,
  ) {
    super(message);
  }
}

type ClientAuth = "client_secret_post" | "client_secret_basic" | "none";

// La app registrada en el servicio.
export type OAuthApp = {
  issuer: string;
  tokenEndpoint: string;
  resource: string;
  clientId: string;
  clientSecret: string | null;
  clientAuth: ClientAuth;
};

export type OAuthGrant = OAuthApp & { access: string; refresh: string | null; expiresAt: number | null };

// Lo que hay que recordar entre que sale al servicio y vuelve.
export type OAuthStart = { url: string; state: string; verifier: string; issRequired: boolean; app: OAuthApp };

const https = (v: unknown, what: string) => {
  const url = typeof v === "string" ? safeUrl(v) : "";
  if (typeof url === "string") throw new OAuthError(`El servicio no informó bien ${what}.`);
  return url;
};

async function getJson(url: URL): Promise<Record<string, unknown> | null> {
  try {
    const res = await guardedFetch(url, { headers: { Accept: "application/json" }, timeoutMs: 10_000 });
    const body = res.ok ? await res.json() : null;
    return body && typeof body === "object" ? body : null;
  } catch {
    return null;
  }
}

// /.well-known/<nombre>/<ruta> y, si no está, /.well-known/<nombre>.
export function wellKnown(base: URL, name: string) {
  const path = base.pathname.replace(/\/+$/, "");
  return [...new Set([`${base.origin}/.well-known/${name}${path}`, `${base.origin}/.well-known/${name}`])].map((u) => new URL(u));
}

const bare = (s: string) => s.replace(/\/+$/, "");

// El recurso que declara el servicio tiene que cubrir la dirección del MCP: si no,
// el acceso sería para otra cosa.
export function coversResource(resource: string, endpoint: URL) {
  const url = safeUrl(resource);
  if (typeof url === "string" || url.origin !== endpoint.origin) return false;
  const path = bare(url.pathname);
  return !path || endpoint.pathname === path || endpoint.pathname.startsWith(`${path}/`);
}

async function discover(endpoint: URL, known?: string) {
  let resource: Record<string, unknown> | null = null;
  for (const url of wellKnown(endpoint, "oauth-protected-resource")) {
    resource = await getJson(url);
    if (resource) break;
  }
  if (!resource && known) resource = { resource: endpoint.toString(), authorization_servers: [known] };
  const servers = resource?.authorization_servers;
  if (!resource || typeof resource.resource !== "string" || !Array.isArray(servers) || !servers.length) {
    throw new OAuthError("El servicio no ofrece inicio de sesión en este momento.");
  }
  if (!coversResource(resource.resource, endpoint)) throw new OAuthError("El servicio informó un inicio de sesión para otra dirección.");

  const issuer = https(servers[0], "dónde iniciar sesión");
  let meta: Record<string, unknown> | null = null;
  for (const url of wellKnown(issuer, "oauth-authorization-server")) {
    const found = await getJson(url);
    if (typeof found?.issuer === "string" && bare(found.issuer) === bare(String(servers[0]))) {
      meta = found;
      break;
    }
  }
  if (!meta) throw new OAuthError("El servicio no informó cómo iniciar sesión.");
  if (!(meta.code_challenge_methods_supported as string[] | undefined)?.includes("S256")) {
    throw new OAuthError("El inicio de sesión del servicio no es compatible.");
  }
  return { resource: resource.resource, scopes: resource.scopes_supported, meta };
}

const AUTHS: ClientAuth[] = ["client_secret_post", "client_secret_basic", "none"];

async function register(url: URL, redirectUri: string, auth: ClientAuth, publicToo: boolean): Promise<{ client_id: string; client_secret?: string; token_endpoint_auth_method?: string }> {
  const res = await guardedFetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({
      client_name: "Intranet",
      redirect_uris: [redirectUri],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: auth,
    }),
  });
  const app = (await res.json().catch(() => null)) as { client_id?: string; client_secret?: string; token_endpoint_auth_method?: string } | null;
  // Los hay que solo registran apps sin clave propia (Mailchimp), aunque declaren otras formas.
  if (res.status === 400 && publicToo && auth !== "none") return register(url, redirectUri, "none", false);
  if (!res.ok || !app?.client_id) throw new OAuthError(`El servicio no aceptó registrar la intranet (${res.status}).`);
  return { ...app, client_id: app.client_id };
}

// Si se puede entrar con usuario (sin registrar nada todavía).
export async function offersLogin(mcpUrl: string) {
  try {
    return !!(await discover(https(mcpUrl, "su dirección"))).meta.registration_endpoint;
  } catch {
    return false;
  }
}

// own: la app creada a mano, si el servicio no deja registrarla sola. issuer: el del catálogo.
export async function startOAuth(mcpUrl: string, redirectUri: string, own: OwnApp | null = null, issuer?: string): Promise<OAuthStart> {
  const { resource, scopes, meta } = await discover(https(mcpUrl, "su dirección"), issuer);
  if (!own && !meta.registration_endpoint) throw new OAuthError("El servicio no deja registrar la intranet automáticamente.");
  const authorize = https(meta.authorization_endpoint, "dónde iniciar sesión");
  const tokenEndpoint = https(meta.token_endpoint, "dónde pedir el acceso").toString();

  const supported = (meta.token_endpoint_auth_methods_supported as string[] | undefined) ?? ["client_secret_basic"];
  const wanted = AUTHS.find((a) => supported.includes(a));
  if (!wanted) throw new OAuthError("El inicio de sesión del servicio no es compatible.");

  const app = own ? { client_id: own.clientId, client_secret: own.clientSecret, token_endpoint_auth_method: wanted } : await register(https(meta.registration_endpoint, "dónde registrarse"), redirectUri, wanted, supported.includes("none"));
  const given = AUTHS.find((a) => a === app.token_endpoint_auth_method) ?? wanted;

  const state = randomBytes(32).toString("base64url");
  const verifier = randomBytes(32).toString("base64url");
  authorize.searchParams.set("response_type", "code");
  authorize.searchParams.set("client_id", app.client_id);
  authorize.searchParams.set("redirect_uri", redirectUri);
  authorize.searchParams.set("code_challenge", createHash("sha256").update(verifier).digest("base64url"));
  authorize.searchParams.set("code_challenge_method", "S256");
  authorize.searchParams.set("state", state);
  authorize.searchParams.set("resource", resource);
  if (own) authorize.searchParams.set("scope", own.scope);
  else if (Array.isArray(scopes) && scopes.length) authorize.searchParams.set("scope", scopes.join(" "));

  return {
    url: authorize.toString(),
    state,
    verifier,
    issRequired: meta.authorization_response_iss_parameter_supported === true,
    app: {
      issuer: String(meta.issuer),
      tokenEndpoint,
      resource,
      clientId: app.client_id,
      clientSecret: app.client_secret ?? null,
      clientAuth: app.client_secret ? given : "none",
    },
  };
}

// Los dos últimos son de Slack, que contesta 200 con el error adentro.
const EXPIRED = ["invalid_grant", "invalid_client", "invalid_refresh_token", "token_revoked"];

async function requestToken(app: OAuthApp, params: Record<string, string>, previousRefresh: string | null): Promise<OAuthGrant> {
  const body = new URLSearchParams({ ...params, resource: app.resource });
  const headers: Record<string, string> = { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" };
  if (app.clientAuth === "client_secret_basic" && app.clientSecret) {
    headers.Authorization = `Basic ${Buffer.from(`${encodeURIComponent(app.clientId)}:${encodeURIComponent(app.clientSecret)}`).toString("base64")}`;
  } else {
    body.set("client_id", app.clientId);
    if (app.clientSecret) body.set("client_secret", app.clientSecret);
  }
  const res = await guardedFetch(https(app.tokenEndpoint, "dónde pedir el acceso"), { method: "POST", headers, body: body.toString() });
  const data = (await res.json().catch(() => null)) as { access_token?: string; refresh_token?: string; expires_in?: number | string; error?: string } | null;
  if (!res.ok || !data?.access_token) {
    throw new OAuthError(`El servicio no dio el acceso (${data?.error ?? res.status}).`, EXPIRED.includes(data?.error ?? ""));
  }
  const seconds = Number(data.expires_in);
  return {
    ...app,
    access: data.access_token,
    // Si no manda uno nuevo, sigue valiendo el anterior.
    refresh: data.refresh_token ?? previousRefresh,
    expiresAt: seconds > 0 ? Date.now() + seconds * 1000 : null,
  };
}

export const exchangeCode = (app: OAuthApp, code: string, verifier: string, redirectUri: string) =>
  requestToken(app, { grant_type: "authorization_code", code, code_verifier: verifier, redirect_uri: redirectUri }, null);

export function refreshGrant(g: OAuthGrant) {
  if (!g.refresh) throw new OAuthError("El acceso venció.", true);
  return requestToken(g, { grant_type: "refresh_token", refresh_token: g.refresh }, g.refresh);
}

// Se renueva un poco antes de que venza.
export const needsRefresh = (g: Pick<OAuthGrant, "expiresAt">, now = Date.now()) => g.expiresAt !== null && g.expiresAt - now < 60_000;
