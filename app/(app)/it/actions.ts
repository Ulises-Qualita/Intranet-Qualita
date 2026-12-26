"use server";

import { revalidatePath } from "next/cache";
import { getSession } from "@/lib/auth";
import { PLAN_DATES_SQL, PLAN_SQL, legacyFields, parsePlanChange, parsePlanFields } from "@/lib/it-plan";
import { createClient, isMissingTable } from "@/lib/supabase/server";

// Plan de acción de IT. Lo usa todo el equipo (perfil activo): se valida acá y
// lo vuelve a validar la RLS, porque todo se escribe con la sesión de la persona.

export type PlanResult = { ok: true; error: null } | { ok: false; error: string };

const TABLE = "intranet_it_plan";
const no = (error: string): PlanResult => ({ ok: false, error });
const NO_ACCESS = no("No tenés acceso al plan de acción.");
const GONE = no("Ese ticket ya no existe: actualizá la pantalla.");
const CHANGED = no("Alguien cambió este ticket mientras tanto. Actualizá la pantalla y probá de nuevo.");
const NEEDS_DATES = no(`No se guardó: para usar inicio, fin previsto, hitos o “En prueba” falta correr ${PLAN_DATES_SQL} en Supabase.`);

// PostgREST no conoce una columna al escribir: falta el SQL de fechas.
const isMissingColumn = (error: { code?: string } | null) => error?.code === "PGRST204" || error?.code === "42703";

function fail(error: { code?: string }, message: string): PlanResult {
  if (isMissingTable(error)) return no(`Falta correr ${PLAN_SQL} en Supabase.`);
  if (isMissingColumn(error)) return NEEDS_DATES;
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

// Crea el ticket o, con `target`, guarda los cambios de uno que ya existe.
// updatedAt es el de cuando se abrió el formulario: si otra persona lo tocó en el
// medio, no se pisa. Sin el SQL de fechas se guarda igual lo de siempre; si el ticket
// usa algo nuevo, se avisa y no se guarda a medias.
export async function savePlanTask(target: { id: string; updatedAt: string } | null, input: unknown): Promise<PlanResult> {
  const session = await teamSession();
  if (!session) return NO_ACCESS;
  const parsed = parsePlanFields(input);
  if ("error" in parsed) return no(parsed.error);
  const supabase = await createClient();

  const write = (fields: object) =>
    target
      ? supabase
          .from(TABLE)
          .update({ ...fields, updated_at: now() })
          .eq("id", String(target.id))
          .eq("updated_at", String(target.updatedAt))
          .select("id")
      : supabase.from(TABLE).insert({ ...fields, created_by: session.user.id }).select("id");

  let { data, error } = await write(parsed.fields);
  if (isMissingColumn(error)) {
    const old = legacyFields(parsed.fields);
    if (!old) return NEEDS_DATES;
    ({ data, error } = await write(old));
  }
  if (error) return fail(error, target ? "No se pudo guardar el ticket." : "No se pudo crear el ticket.");
  return data?.length ? done() : CHANGED;
}

// Cambia solo los campos que vienen (estado o prioridad), desde la fila: no pisa lo que otra persona haya cambiado en los demás.
export async function updatePlanTask(id: string, input: unknown): Promise<PlanResult> {
  if (!(await teamSession())) return NO_ACCESS;
  const parsed = parsePlanChange(input);
  if ("error" in parsed) return no(parsed.error);
  const { change } = parsed;
  const { data, error } = await (await createClient())
    .from(TABLE)
    .update({ ...change, updated_at: now() })
    .eq("id", String(id))
    .select("id");
  // 23514: el check de la base todavía no acepta "En prueba".
  if (change.status === "testing" && error?.code === "23514") return NEEDS_DATES;
  if (error) return fail(error, "No se pudo guardar el cambio.");
  return data.length ? done() : GONE;
}

export async function deletePlanTask(id: string): Promise<PlanResult> {
  if (!(await teamSession())) return NO_ACCESS;
  // Si otra persona ya lo borró, el resultado es el mismo: no hace falta avisar.
  const { error } = await (await createClient()).from(TABLE).delete().eq("id", String(id));
  return error ? fail(error, "No se pudo borrar el ticket.") : done();
}
