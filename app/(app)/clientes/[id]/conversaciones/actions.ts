"use server";

import { revalidatePath } from "next/cache";
import { getAreaSession } from "@/lib/auth";
import { getClient } from "@/lib/data";
import type { ConversationCriterion } from "@/lib/service-confusion";
import { createClient, isMissingTable } from "@/lib/supabase/server";

export type CriterionState = { ok: boolean; error?: string };

const MAX_CHARS = 8000;
const MAX_SERVICES = 4000;

// Criterio del cliente para el chat de "Analizar con agente" (solapa Conversaciones)
// y sus servicios para la tasa de confusión (Social Listening). Se
// escribe con la sesión: la RLS pide el área CRM y que el cliente esté asignado.
export async function saveConversationCriterion(
  slug: string,
  criterion: ConversationCriterion,
): Promise<CriterionState> {
  if (!(await getAreaSession("crm")))
    return { ok: false, error: "No tenés acceso a esta sección." };
  const client = await getClient(slug);
  if (!client) return { ok: false, error: "No se encontró el cliente." };
  const value = String(criterion.text ?? "").trim();
  const services = String(criterion.services ?? "").trim();
  const notOffered = String(criterion.notOffered ?? "").trim();
  if (value.length > MAX_CHARS)
    return {
      ok: false,
      error: `El criterio puede tener hasta ${MAX_CHARS.toLocaleString("es-AR")} caracteres.`,
    };
  if (services.length > MAX_SERVICES || notOffered.length > MAX_SERVICES)
    return {
      ok: false,
      error: `Cada lista de servicios puede tener hasta ${MAX_SERVICES.toLocaleString("es-AR")} caracteres.`,
    };

  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getClaims();
  const { error } = await supabase
    .from("intranet_conversation_criteria")
    .upsert({
      client_id: client.id,
      text: value,
      services,
      not_offered: notOffered,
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
    // PostgREST no encuentra las columnas de servicios.
    if (error.code === "PGRST204")
      return {
        ok: false,
        error:
          "Falta correr docs/sql/2026-12-17-social-listening.sql en Supabase.",
      };
    console.error("[conversaciones] criterio", client.id, error);
    return { ok: false, error: "No se pudo guardar el criterio." };
  }
  revalidatePath(`/clientes/${slug}/conversaciones`);
  revalidatePath(`/clientes/${slug}/social-listening`);
  return { ok: true };
}
