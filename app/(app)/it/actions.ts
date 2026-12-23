"use server";

import { revalidatePath } from "next/cache";
import { getSession } from "@/lib/auth";
import { type PlanStep, isPlanStatus, parsePlanFields, setStep } from "@/lib/it-plan";
import { createClient, isMissingTable } from "@/lib/supabase/server";

// Plan de acción de IT. Lo usa todo el equipo (perfil activo): se valida acá y
// lo vuelve a validar la RLS, porque todo se escribe con la sesión de la persona.

export type PlanResult = { ok: true; error: null } | { ok: false; error: string };

const TABLE = "intranet_it_plan";
const no = (error: string): PlanResult => ({ ok: false, error });
const NO_ACCESS = no("No tenés acceso al plan de acción.");
const GONE = no("Esa tarjeta ya no existe: actualizá la pantalla.");
const CHANGED = no("Alguien cambió esta tarjeta mientras tanto. Actualizá la pantalla y probá de nuevo.");

function fail(error: { code?: string }, message: string): PlanResult {
  if (isMissingTable(error)) return no("Falta correr docs/sql/2026-12-23-it-plan.sql en Supabase.");
  console.error("[it] plan de acción", error);
  return no(message);
}

function done(): PlanResult {
  revalidatePath("/it");
  return { ok: true, error: null };
}

async function teamSession() {
  const session = await getSession();
  return session?.profile?.active ? session : null;
}

const now = () => new Date().toISOString();

// Crea la tarjeta o, con `target`, guarda los cambios de una que ya existe.
// updatedAt es el de cuando se abrió el formulario: si otra persona la tocó en el
// medio (tildó un paso, la movió), no se pisa.
export async function savePlanCard(target: { id: string; updatedAt: string } | null, input: unknown): Promise<PlanResult> {
  const session = await teamSession();
  if (!session) return NO_ACCESS;
  const parsed = parsePlanFields(input);
  if ("error" in parsed) return no(parsed.error);
  const { fields } = parsed;
  const supabase = await createClient();

  if (!target) {
    const { error } = await supabase.from(TABLE).insert({ ...fields, created_by: session.user.id });
    return error ? fail(error, "No se pudo crear la tarjeta.") : done();
  }

  const { data, error } = await supabase
    .from(TABLE)
    .update({ ...fields, updated_at: now() })
    .eq("id", String(target.id))
    .eq("updated_at", String(target.updatedAt))
    .select("id");
  if (error) return fail(error, "No se pudo guardar la tarjeta.");
  return data.length ? done() : CHANGED;
}

export async function movePlanCard(id: string, status: string): Promise<PlanResult> {
  if (!(await teamSession())) return NO_ACCESS;
  if (!isPlanStatus(status)) return no("Esa columna no existe.");
  const { data, error } = await (await createClient())
    .from(TABLE)
    .update({ status, updated_at: now() })
    .eq("id", String(id))
    .select("id");
  if (error) return fail(error, "No se pudo mover la tarjeta.");
  return data.length ? done() : GONE;
}

// Los pasos viven en una sola columna: se leen, se cambia uno y se guardan solo si
// nadie tocó la tarjeta en el medio.
export async function togglePlanStep(id: string, stepId: string, checked: boolean): Promise<PlanResult> {
  if (!(await teamSession())) return NO_ACCESS;
  const supabase = await createClient();
  const { data: row, error: readError } = await supabase
    .from(TABLE)
    .select("steps, updated_at")
    .eq("id", String(id))
    .maybeSingle<{ steps: PlanStep[]; updated_at: string }>();
  if (readError) return fail(readError, "No se pudo guardar el paso.");
  if (!row) return GONE;
  if (!row.steps.some((s) => s.id === stepId)) return CHANGED;

  const { data, error } = await supabase
    .from(TABLE)
    .update({ steps: setStep(row.steps, stepId, checked === true), updated_at: now() })
    .eq("id", String(id))
    .eq("updated_at", row.updated_at)
    .select("id");
  if (error) return fail(error, "No se pudo guardar el paso.");
  return data.length ? done() : CHANGED;
}

export async function deletePlanCard(id: string): Promise<PlanResult> {
  if (!(await teamSession())) return NO_ACCESS;
  // Si otra persona ya la borró, el resultado es el mismo: no hace falta avisar.
  const { error } = await (await createClient()).from(TABLE).delete().eq("id", String(id));
  return error ? fail(error, "No se pudo borrar la tarjeta.") : done();
}
