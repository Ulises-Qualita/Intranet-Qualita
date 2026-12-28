// Conectar un WordPress entrando a su panel, sin copiar nada: WordPress trae una
// pantalla propia para autorizar una app (authorize-application.php) que crea la
// contraseña de aplicación y vuelve con ella. Acá se encuentra esa pantalla, y si el
// sitio tiene el plugin MCP Adapter, a partir de lo que haya escrito la persona. Solo server.
import { WP_MCP_PATH } from "../esbirros-shared";
import { guardedFetch, safeUrl } from "./safe-url";

export class SiteError extends Error {}

export type WpSite = { mcpUrl: string; authorizeUrl: string; hasAdapter: boolean; installUrl: string };

const bareHost = (h: string) => h.toLowerCase().replace(/^www\./, "");

// Dónde puede estar el WordPress: la dirección tal cual (sin el panel), la raíz del sitio,
// y lo mismo con o sin www.
export function siteBases(raw: string): string[] {
  const v = raw.trim();
  const url = safeUrl(/^https?:\/\//i.test(v) ? v.replace(/^http:/i, "https:") : `https://${v}`);
  if (typeof url === "string") throw new SiteError(url);
  const path = url.pathname.replace(/\/(wp-admin|wp-login\.php|wp-json)(\/.*)?$/, "").replace(/\/+$/, "");
  const other = new URL(url);
  other.hostname = url.hostname.startsWith("www.") ? url.hostname.slice(4) : `www.${url.hostname}`;
  return [...new Set([url.origin + path, other.origin + path, url.origin, other.origin])];
}

type Index = { namespaces?: unknown; authentication?: Record<string, { endpoints?: { authorization?: unknown } } | undefined> };

async function readIndex(url: string): Promise<Index | null> {
  try {
    const res = await guardedFetch(new URL(url), { headers: { Accept: "application/json" }, timeoutMs: 12_000 });
    const body = res.ok ? ((await res.json()) as Index) : null;
    return Array.isArray(body?.namespaces) ? body : null;
  } catch {
    return null;
  }
}

export async function findWordpress(raw: string): Promise<WpSite> {
  const tries = siteBases(raw).flatMap((base) => [
    { base, index: `${base}/wp-json/`, mcpUrl: `${base}${WP_MCP_PATH}` },
    // Sin enlaces permanentes, la API va por parámetro.
    { base, index: `${base}/?rest_route=/`, mcpUrl: `${base}/?rest_route=${WP_MCP_PATH.replace("/wp-json", "")}` },
  ]);
  const found = await Promise.all(tries.map((t) => readIndex(t.index)));
  const i = found.findIndex(Boolean);
  if (i < 0) throw new SiteError("No encontramos un WordPress en esa dirección. Revisá que esté bien escrita; si lo está, el sitio puede tener bloqueada esta entrada: probá con la otra opción.");
  const { base, mcpUrl } = tries[i]!;
  const index = found[i]!;

  const declared = index.authentication?.["application-passwords"]?.endpoints?.authorization;
  const authorize = typeof declared === "string" ? safeUrl(declared) : "";
  // La pantalla tiene que ser del mismo sitio.
  if (typeof authorize === "string" || bareHost(authorize.hostname) !== bareHost(new URL(base).hostname)) {
    throw new SiteError("Este WordPress tiene desactivadas las contraseñas de aplicación, que es lo que usa la intranet para entrar. Las activa quien maneja el sitio (suele apagarlas un plugin de seguridad).");
  }
  return {
    mcpUrl,
    authorizeUrl: authorize.toString(),
    hasAdapter: (index.namespaces as unknown[]).some((n) => typeof n === "string" && /^mcp(\/|$)/.test(n)),
    installUrl: `${authorize.toString().replace(/authorize-application\.php.*$/, "")}plugin-install.php?s=mcp-adapter&tab=search&type=term`,
  };
}

// La dirección a la que va la persona. WordPress vuelve a `back` con user_login y
// password, o con success=false si no aceptó.
export function authorizeUrl(site: WpSite, back: string, state: string) {
  const ok = new URL(back);
  ok.searchParams.set("state", state);
  const no = new URL(ok);
  no.searchParams.set("success", "false");
  const url = new URL(site.authorizeUrl);
  url.searchParams.set("app_name", "Intranet");
  url.searchParams.set("success_url", ok.toString());
  url.searchParams.set("reject_url", no.toString());
  return url.toString();
}
