"use server";

import { revalidatePath } from "next/cache";
import { getAreaSession } from "@/lib/auth";
import { getClient } from "@/lib/data";
import { createClient, isMissingTable } from "@/lib/supabase/server";

export type CriterionState = { ok: boolean; error?: string };

const MAX_CHARS = 8000;

// Criterio del cliente para "Analizar con Claude" (solapa Conversaciones). Se
// escribe con la sesión: la RLS pide el área CRM y que el cliente esté asignado.
export async function saveConversationCriterion(
  slug: string,
  text: string,
): Promise<CriterionState> {
  if (!(await getAreaSession("crm")))
    return { ok: false, error: "No tenés acceso a esta sección." };
  const client = await getClient(slug);
  if (!client) return { ok: false, error: "No se encontró el cliente." };
  const value = text.trim();
  if (value.length > MAX_CHARS)
    return {
      ok: false,
      error: `El criterio puede tener hasta ${MAX_CHARS.toLocaleString("es-AR")} caracteres.`,
    };

  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getClaims();
  const { error } = await supabase
    .from("intranet_conversation_criteria")
    .upsert({
      client_id: client.id,
      text: value,
      updated_by: auth?.claims?.sub ?? null,
      updated_at: new Date().toISOString(),
    });
  if (error) {
    if (isMissingTable(error))
      return {
        ok: false,
        error:
          "Falta correr docs/sql/2026-12-10-conversaciones.sql en Supabase.",
      };
    console.error("[conversaciones] criterio", client.id, error);
    return { ok: false, error: "No se pudo guardar el criterio." };
  }
  revalidatePath(`/clientes/${slug}/conversaciones`);
  return { ok: true };
}

// Borra un análisis guardado (lista "Análisis anteriores"). Con la sesión: la RLS
// pide el área CRM y que el cliente esté asignado.
export async function deleteConversationAnalysis(
  slug: string,
  id: string,
): Promise<{ ok: boolean; error: string | null }> {
  if (!(await getAreaSession("crm")))
    return { ok: false, error: "No tenés acceso a esta sección." };
  const client = await getClient(slug);
  if (!client) return { ok: false, error: "No se encontró el cliente." };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("intranet_conversation_analyses")
    .delete()
    .eq("client_id", client.id)
    .eq("id", id)
    .select("id");
  if (error) {
    console.error("[conversaciones] borrar análisis", client.id, error);
    return { ok: false, error: "No se pudo borrar el análisis." };
  }
  if (!data?.length) return { ok: false, error: "El análisis ya no existe." };
  revalidatePath(`/clientes/${slug}/conversaciones`);
  return { ok: true, error: null };
}
