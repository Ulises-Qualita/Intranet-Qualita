"use server";

import { revalidatePath } from "next/cache";
import { isConnectionKind } from "@/lib/esbirros-shared";
import { esbirroScope, esbirroSession, visibleClient } from "@/lib/esbirros/access";
import { checkConnection, getConnectionRow, sealSecret } from "@/lib/esbirros/connections";
import { safeUrl } from "@/lib/esbirros/safe-url";
import { createAdminClient, isMissingTable } from "@/lib/supabase/server";

// Conexiones de los esbirros: las carga, prueba y borra cualquiera del equipo que
// vea el cliente. Se escriben con service_role (la tabla no tiene políticas)
// después de validar ese acceso. El secreto se guarda cifrado y nunca vuelve al
// navegador.

export type ConnectionResult = { ok: true; error: null; id: string; checkError: string | null } | { ok: false; error: string };

const TABLE = "intranet_esbirro_connections";
const MISSING = "Falta correr docs/sql/2026-12-18-esbirrillos.sql en Supabase.";
const no = (error: string) => ({ ok: false as const, error });

export async function saveConnection(input: {
  id?: string | null;
  esbirro: string;
  clientId: string;
  kind: string;
  name: string;
  url: string;
  username?: string;
  secret?: string;
}): Promise<ConnectionResult> {
  const scope = await esbirroScope(input.esbirro, input.clientId);
  if (!scope) return no("No tenés acceso a ese cliente.");
  if (!isConnectionKind(input.kind)) return no("Tipo de conexión no válido.");

  const url = safeUrl(String(input.url ?? ""));
  if (typeof url === "string") return no(url);
  const name = String(input.name ?? "").trim().slice(0, 60) || (input.kind === "wordpress" ? "WordPress" : url.hostname);
  const username = String(input.username ?? "").trim().slice(0, 120) || null;
  const secret = String(input.secret ?? "").trim();
  if (input.kind === "wordpress" && !username) return no("Falta el usuario de WordPress.");
  if (input.kind === "wordpress" && !secret && !input.id) return no("Falta la contraseña de aplicación.");

  const db = createAdminClient();
  const fields = {
    esbirro: scope.esbirro,
    client_id: scope.client.id,
    kind: input.kind,
    name,
    url: url.toString().replace(/\/$/, ""),
    username: input.kind === "wordpress" ? username : null,
    updated_at: new Date().toISOString(),
    ...(secret ? { secret_enc: sealSecret(secret) } : {}),
  };

  let id = input.id ?? null;
  if (id) {
    const row = await getConnectionRow(id);
    if (!row || row.client_id !== scope.client.id) return no("No se encontró la conexión.");
    // Cambia la URL o el tipo: lo que se sabía de la anterior ya no vale.
    const { error } = await db.from(TABLE).update({ ...fields, ...(row.url !== fields.url || row.kind !== fields.kind ? { info: {} } : {}) }).eq("id", id);
    if (error) return no(isMissingTable(error) ? MISSING : "No se pudo guardar la conexión.");
  } else {
    const { data, error } = await db
      .from(TABLE)
      .insert({ ...fields, created_by: scope.session.user.id })
      .select("id")
      .single<{ id: string }>();
    if (error) {
      if (isMissingTable(error)) return no(MISSING);
      if (error.code === "23505") return no("Este esbirro ya tiene un WordPress en ese cliente: editalo.");
      console.error("[esbirros] conexión", error);
      return no("No se pudo guardar la conexión.");
    }
    id = data.id;
  }

  const row = await getConnectionRow(id);
  const check = row ? await checkConnection(row) : { error: "No se pudo probar." };
  revalidatePath("/esbirrillos/conexiones");
  return { ok: true, error: null, id, checkError: check.error };
}

async function ownRow(id: string) {
  const session = await esbirroSession();
  if (!session || !/^[0-9a-f-]{36}$/i.test(String(id))) return null;
  const row = await getConnectionRow(id);
  return row && (await visibleClient(row.client_id)) ? row : null;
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
