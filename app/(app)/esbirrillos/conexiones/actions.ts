"use server";

import { revalidatePath } from "next/cache";
import { randomBytes } from "node:crypto";
import { cookies, headers } from "next/headers";
import { canUseConnection, connectionTool, isConnectionAuth, connectionUrl, isConnectionKind, isPersonal } from "@/lib/esbirros-shared";
import { clientScope, esbirroSession, esbirrosPaused, isEsbirro } from "@/lib/esbirros/access";
import { authOf, checkConnection, getConnectionRow, loginReady, needsAuth, sealSecret, type ConnectionRow } from "@/lib/esbirros/connections";
import { OAuthError, offersLogin, startOAuth } from "@/lib/esbirros/oauth";
import { OAUTH_CALLBACK, OAUTH_COOKIE, OAUTH_MAX_AGE, OAUTH_PATH, sealLogin, type PendingLogin } from "@/lib/esbirros/oauth-cookie";
import { ownApp } from "@/lib/esbirros/own-app";
import { isExecutor } from "@/lib/esbirros/review";
import { safeUrl } from "@/lib/esbirros/safe-url";
import { authorizeUrl, findWordpress, SiteError } from "@/lib/esbirros/wp-site";
import { createAdminClient, isMissingTable } from "@/lib/supabase/server";

// Conexiones de un cliente para sus esbirros: las carga, prueba y borra
// cualquiera del equipo que vea el cliente. Se escriben con service_role (la
// tabla no tiene políticas) después de validar ese acceso. La credencial se
// guarda cifrada y nunca vuelve al navegador.

export type ConnectionResult = { ok: true; error: null; id: string; checkError: string | null } | { ok: false; error: string };

const TABLE = "intranet_esbirro_connections";
const MISSING = "Falta correr docs/sql/2026-12-18-esbirros-conexiones-por-cliente.sql en Supabase.";
const no = (error: string) => ({ ok: false as const, error });

const cleanEsbirros = (v: unknown) => [...new Set(Array.isArray(v) ? v.filter(isEsbirro) : [])];

export async function saveConnection(input: {
  id?: string | null;
  clientId: string;
  kind: string;
  name: string;
  url: string;
  auth: string;
  username?: string;
  secret?: string;
  esbirros: string[];
}): Promise<ConnectionResult> {
  const scope = await clientScope(input.clientId);
  if (!scope) return no("No tenés acceso a ese cliente.");

  let row: ConnectionRow | null = null;
  if (input.id) {
    row = await ownRow(input.id);
    if (!row || (!isPersonal(row.kind) && row.client_id !== scope.client.id)) return no("No se encontró la conexión.");
  }
  const kind = row?.kind ?? input.kind;
  if (!isConnectionKind(kind)) return no("Herramienta no válida.");
  const tool = connectionTool(kind);
  if (!isConnectionAuth(input.auth) || !tool.auths.includes(input.auth)) return no("Elegí cómo se autentica.");

  const rawUrl = String(input.url ?? "");
  const url = safeUrl(connectionUrl(kind, rawUrl));
  if (typeof url === "string") return no(url);

  const esbirros = cleanEsbirros(input.esbirros);
  if (!esbirros.length) return no("Elegí al menos un esbirro que la use.");

  const username = String(input.username ?? "").trim().slice(0, 120);
  // Si se pegó el encabezado entero ("Bearer …"), queda solo la clave.
  const typed = String(input.secret ?? "").trim();
  const secret = input.auth === "token" ? typed.replace(/^(bearer|apikey)\s+/i, "") : typed;
  // Se puede dejar la credencial guardada solo si la autenticación no cambia.
  const before = row ? authOf(row) : null;
  const keepSecret = !secret && before === input.auth && !!(row?.secret_enc || row?.oauth_enc);
  if (input.auth === "basic" && !username) return no(kind === "wordpress" ? "Falta el usuario de WordPress." : "Falta el usuario.");
  if (input.auth === "oauth" && !keepSecret) return no("Falta iniciar sesión.");
  if (input.auth !== "none" && !secret && !keepSecret) {
    return no(input.auth === "token" ? "Falta el token." : kind === "wordpress" ? "Falta la contraseña de aplicación." : "Falta la contraseña.");
  }

  const fields = {
    client_id: row?.client_id ?? scope.client.id,
    esbirros,
    kind,
    name: String(input.name ?? "").trim().slice(0, 60) || (kind === "wordpress" ? url.hostname.replace(/^www\./, "") : tool.label),
    url: url.toString().replace(/\/$/, ""),
    username: input.auth === "basic" ? username : null,
    updated_at: new Date().toISOString(),
    ...(input.auth === "none" ? { secret_enc: null } : secret && input.auth !== "oauth" ? { secret_enc: sealSecret(secret) } : {}),
    // Pasó de iniciar sesión a una clave.
    ...(row?.oauth_enc && input.auth !== "oauth" ? { oauth_enc: null } : {}),
  };

  const db = createAdminClient();
  let id = row?.id ?? null;
  if (row) {
    // Cambia la dirección: lo que se sabía de la anterior ya no vale.
    const { error } = await db.from(TABLE).update({ ...fields, ...(row.url !== fields.url ? { info: {} } : {}) }).eq("id", row.id);
    if (error) return no(isMissingTable(error) || error.code === "42703" ? MISSING : "No se pudo guardar la conexión.");
  } else {
    const { data, error } = await db.from(TABLE).insert({ ...fields, created_by: scope.session.user.id }).select("id").single<{ id: string }>();
    if (error) {
      if (isMissingTable(error) || error.code === "42703" || error.code === "23502") return no(MISSING);
      if (error.code === "23514") return no("Falta correr docs/sql/2026-12-28-esbirros-mas-herramientas.sql en Supabase.");
      console.error("[esbirros] conexión", error);
      return no("No se pudo guardar la conexión.");
    }
    id = data.id;
  }

  const saved = await getConnectionRow(id!);
  const check = saved ? await checkConnection(saved) : { error: "No se pudo probar." };
  revalidatePath("/esbirrillos/conexiones");
  return { ok: true, error: null, id: id!, checkError: check.error };
}

// Arranca el inicio de sesión en la herramienta: devuelve la dirección a la que hay que
// ir. A la vuelta, la conexión la guarda app/api/esbirrillos/conexiones/callback.
// plugin: a ese WordPress le falta el MCP Adapter; es la dirección para instalarlo.
export type LoginStart = { ok: true; url: string } | { ok: false; error: string; plugin?: string };

export async function startLogin(input: {
  id?: string | null;
  clientId: string;
  kind: string;
  name: string;
  esbirros: string[];
  from?: string | null;
  // La del sitio, si la herramienta no tiene una dirección única.
  url?: string;
  // WordPress: seguir aunque no se vea el plugin.
  skipPlugin?: boolean;
}): Promise<LoginStart> {
  const scope = await clientScope(input.clientId);
  if (!scope) return no("No tenés acceso a ese cliente.");
  if (!isConnectionKind(input.kind)) return no("Herramienta no válida.");
  const tool = connectionTool(input.kind);
  const wordpress = input.kind === "wordpress";
  if (!wordpress && !tool.auths.includes("oauth")) return no("Esa herramienta no se conecta iniciando sesión.");
  const app = ownApp(input.kind);
  if (tool.app && !app) return no(tool.app.why);
  const esbirros = cleanEsbirros(input.esbirros);
  if (!esbirros.length) return no("Elegí al menos un esbirro que la use.");
  if (input.id) {
    const row = await ownRow(input.id);
    if (!row || (!isPersonal(row.kind) && row.client_id !== scope.client.id) || row.kind !== input.kind) return no("No se encontró la conexión.");
  }
  const raw = String(input.url ?? "").trim();
  if (!tool.endpoint && !raw) return no(wordpress ? "Falta la dirección del sitio." : "Falta la dirección.");
  if (!wordpress && !(await loginReady())) return no("Falta correr docs/sql/2026-12-28-esbirros-login.sql en Supabase.");

  // La vuelta tiene que ser a esta misma dirección: ahí está la cookie.
  const origin = (await headers()).get("origin");
  if (!origin || !/^https?:\/\//.test(origin)) return no("No se pudo iniciar sesión desde esta dirección.");
  const redirectUri = `${origin}${OAUTH_CALLBACK}`;

  // Guarda el pedido para la vuelta.
  const remember = async (start: Pick<PendingLogin, "state">, url: string) =>
    (await cookies()).set(
      OAUTH_COOKIE,
      sealLogin({
        ...start,
        url,
        userId: scope.session.user.id,
        clientId: scope.client.id,
        slug: scope.client.slug,
        from: isEsbirro(input.from) ? input.from : null,
        connectionId: input.id ?? null,
        kind: input.kind,
        name: String(input.name ?? "").trim().slice(0, 60),
        esbirros,
        redirectUri,
        at: Date.now(),
      } as PendingLogin),
      { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: OAUTH_PATH, maxAge: OAUTH_MAX_AGE },
    );

  try {
    if (wordpress) {
      if (!origin.startsWith("https://")) return no("WordPress solo deja entrar así desde la intranet publicada (https).");
      const site = await findWordpress(raw);
      if (!site.hasAdapter && !input.skipPlugin) return { ok: false, error: "A este WordPress le falta el plugin MCP Adapter.", plugin: site.installUrl };
      const state = randomBytes(32).toString("base64url");
      await remember({ state, wordpress: true } as Pick<PendingLogin, "state">, site.mcpUrl);
      return { ok: true, url: authorizeUrl(site, redirectUri, state) };
    }
    const target = safeUrl(connectionUrl(input.kind, raw));
    if (typeof target === "string") return no(target);
    const mcpUrl = target.toString().replace(/\/$/, "");
    const { url, ...start } = await startOAuth(mcpUrl, redirectUri, app, tool.issuer);
    await remember(start, mcpUrl);
    return { ok: true, url };
  } catch (e) {
    if (e instanceof SiteError) return no(e.message);
    if (e instanceof OAuthError && input.kind === "n8n") {
      return no("Ese n8n no ofrece entrar con usuario. Revisá la dirección y que tenga prendido el acceso por MCP (Configuración → Instance-level MCP); lo activa el dueño o un administrador.");
    }
    console.error("[esbirros] startLogin", input.kind, e instanceof Error ? e.message : "error");
    return no(e instanceof OAuthError ? e.message : `${tool.label} no respondió. Probá de nuevo.`);
  }
}

// Otra herramienta: se fija sola cómo se entra, para no preguntarlo.
export async function detectAuth(clientId: string, raw: string): Promise<{ ok: true; auth: "none" | "oauth" | "token" } | { ok: false; error: string }> {
  if (!(await clientScope(clientId))) return no("No tenés acceso a ese cliente.");
  const url = safeUrl(String(raw ?? ""));
  if (typeof url === "string") return no(url);
  try {
    if (!(await needsAuth(url.toString()))) return { ok: true, auth: "none" };
  } catch (e) {
    return no(e instanceof Error && e.name !== "TimeoutError" ? e.message : "La herramienta no respondió a tiempo.");
  }
  return { ok: true, auth: (await offersLogin(url.toString())) ? "oauth" : "token" };
}

async function ownRow(id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(String(id))) return null;
  const row = await getConnectionRow(id);
  if (!row) return null;
  // Una cuenta personal es de quien la conectó, vea o no el cliente donde lo hizo.
  if (isPersonal(row.kind)) {
    const session = await esbirroSession();
    return session && !(await esbirrosPaused()) && canUseConnection(row, session.user.id) ? row : null;
  }
  return (await clientScope(row.client_id)) ? row : null;
}

// Qué esbirros usan la conexión (los robots de la tarjeta).
export async function setConnectionEsbirros(id: string, list: string[]): Promise<{ ok: boolean; error: string | null }> {
  const row = await ownRow(id);
  if (!row) return no("No se encontró la conexión.");
  const esbirros = cleanEsbirros(list);
  if (!esbirros.length) return no("La tiene que usar al menos un esbirro: si no, borrala.");
  const { error } = await createAdminClient().from(TABLE).update({ esbirros, updated_at: new Date().toISOString() }).eq("id", row.id);
  if (error) return no("No se pudo guardar.");
  revalidatePath("/esbirrillos/conexiones");
  return { ok: true, error: null };
}

// Qué herramientas corren sin pedir aprobación. Solo un admin: es lo que decide
// qué puede hacer un esbirro afuera sin que nadie lo revise.
export async function setToolRule(id: string, name: string, alone: boolean): Promise<{ ok: boolean; error: string | null }> {
  const session = await esbirroSession();
  if (session?.profile?.role !== "admin") return no("Solo un administrador puede cambiar qué corre sin aprobación.");
  const row = await ownRow(id);
  if (!row) return no("No se encontró la conexión.");
  if (!row.info?.tools?.some((t) => t.name === name)) return no("No se encontró esa herramienta: probá la conexión de nuevo.");
  if (isExecutor(name)) return no("Esa herramienta lee y escribe: se decide en cada uso.");
  const { error } = await createAdminClient()
    .from(TABLE)
    .update({ info: { ...row.info, rules: { ...row.info.rules, [name]: alone === true } }, updated_at: new Date().toISOString() })
    .eq("id", row.id);
  if (error) return no("No se pudo guardar.");
  revalidatePath("/esbirrillos/conexiones");
  return { ok: true, error: null };
}

export async function testConnection(id: string): Promise<ConnectionResult> {
  const row = await ownRow(id);
  if (!row) return no("No se encontró la conexión.");
  const check = await checkConnection(row);
  revalidatePath("/esbirrillos/conexiones");
  return { ok: true, error: null, id: row.id, checkError: check.error };
}

export async function deleteConnection(id: string): Promise<{ ok: boolean; error: string | null }> {
  const row = await ownRow(id);
  if (!row) return no("No se encontró la conexión.");
  const { error } = await createAdminClient().from(TABLE).delete().eq("id", row.id);
  if (error) return no("No se pudo borrar la conexión.");
  revalidatePath("/esbirrillos/conexiones");
  return { ok: true, error: null };
}
