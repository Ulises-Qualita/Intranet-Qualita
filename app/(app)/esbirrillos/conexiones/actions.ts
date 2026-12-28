"use server";

import { revalidatePath } from "next/cache";
import { connectionTool, isConnectionAuth, connectionUrl, isConnectionKind } from "@/lib/esbirros-shared";
import { clientScope, esbirroSession, isEsbirro } from "@/lib/esbirros/access";
import { checkConnection, getConnectionRow, sealSecret, type ConnectionRow } from "@/lib/esbirros/connections";
import { isExecutor } from "@/lib/esbirros/review";
import { safeUrl } from "@/lib/esbirros/safe-url";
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
    row = await getConnectionRow(input.id);
    if (!row || row.client_id !== scope.client.id) return no("No se encontró la conexión.");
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
  const before = row ? (row.username ? "basic" : row.secret_enc ? "token" : "none") : null;
  const keepSecret = !secret && before === input.auth && !!row?.secret_enc;
  if (input.auth === "basic" && !username) return no(kind === "wordpress" ? "Falta el usuario de WordPress." : "Falta el usuario.");
  if (input.auth !== "none" && !secret && !keepSecret) {
    return no(input.auth === "token" ? "Falta el token." : kind === "wordpress" ? "Falta la contraseña de aplicación." : "Falta la contraseña.");
  }

  const fields = {
    client_id: scope.client.id,
    esbirros,
    kind,
    name: String(input.name ?? "").trim().slice(0, 60) || (kind === "wordpress" ? url.hostname.replace(/^www\./, "") : tool.label),
    url: url.toString().replace(/\/$/, ""),
    username: input.auth === "basic" ? username : null,
    updated_at: new Date().toISOString(),
    ...(input.auth === "none" ? { secret_enc: null } : secret ? { secret_enc: sealSecret(secret) } : {}),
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
      if (error.code === "23514") return no("Falta correr docs/sql/2026-12-28-esbirros-herramientas.sql en Supabase.");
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

async function ownRow(id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(String(id))) return null;
  const row = await getConnectionRow(id);
  return row && (await clientScope(row.client_id)) ? row : null;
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
