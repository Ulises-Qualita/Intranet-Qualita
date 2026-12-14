"use server";

import { revalidatePath } from "next/cache";
import { getAreaSession } from "@/lib/auth";
import { BrainMeetingsError, getRecordedMeetings } from "@/lib/brain-meetings";
import {
  type Learning,
  type MeetingInsights,
  type NotionMeeting,
  type RecordedMeeting,
  parseInsights,
} from "@/lib/brain-meetings-shared";
import { BrainNotionError, listNotionMeetings } from "@/lib/brain-notion";
import { notionErrorMessage } from "@/lib/notion";
import { brainArea } from "@/lib/brains";
import { getInternalClient } from "@/lib/data";
import { createAdminClient } from "@/lib/supabase/server";

// Reuniones de los cerebros de área. La tabla no tiene políticas: se valida acá
// (equipo activo con el área clientes) y se escribe con service_role.

export type BrainResult =
  { ok: true; error: null } | { ok: false; error: string };

const TABLE = "intranet_brain_meetings";
const NO_ACCESS = {
  ok: false,
  error: "No tenés acceso a los cerebros.",
} as const;
const MISSING = {
  ok: false,
  error: "Falta correr docs/sql/2026-11-26-cerebros-reuniones.sql en Supabase.",
} as const;

async function requireTeam() {
  const session = await getAreaSession("clientes");
  return session?.profile?.active ? session : null;
}

async function revalidateArea(area: string) {
  const internal = await getInternalClient();
  if (internal) revalidatePath(`/clientes/${internal.slug}/cerebros/${area}`);
}

// Reuniones grabadas del calendario de quien entra, para elegir cuál cargar.
export async function listRecordedMeetings(
  area: string,
): Promise<
  { ok: true; meetings: RecordedMeeting[] } | { ok: false; error: string }
> {
  const session = await requireTeam();
  if (!session) return NO_ACCESS;
  if (!brainArea(area)) return { ok: false, error: "Área no encontrada." };
  try {
    return {
      ok: true,
      meetings: await getRecordedMeetings(session.user.email, area),
    };
  } catch (e) {
    if (!(e instanceof BrainMeetingsError))
      console.error("[cerebros] calendario", e);
    return {
      ok: false,
      error: e instanceof Error ? e.message : "No se pudo leer el calendario.",
    };
  }
}

// Mensaje para mostrar ante un error de Notion (los propios ya vienen claros).
function notionMessage(e: unknown) {
  if (e instanceof BrainNotionError) return e.message;
  console.error("[cerebros] notion", e);
  return notionErrorMessage(e);
}

// Reuniones de la database de Reuniones de Notion, para elegir cuál cargar.
export async function listNotionMeetingsAction(
  area: string,
): Promise<
  { ok: true; meetings: NotionMeeting[] } | { ok: false; error: string }
> {
  if (!(await requireTeam())) return NO_ACCESS;
  if (!brainArea(area)) return { ok: false, error: "Área no encontrada." };
  try {
    return { ok: true, meetings: await listNotionMeetings(area) };
  } catch (e) {
    return { ok: false, error: notionMessage(e) };
  }
}

// Confirma un borrador con lo que el equipo corrigió en la revisión.
export async function saveBrainMeeting(
  id: string,
  input: { title: string; metOn: string | null; insights: MeetingInsights },
): Promise<BrainResult> {
  if (!(await requireTeam())) return NO_ACCESS;
  const title = String(input.title ?? "")
    .trim()
    .replace(/\s+/g, " ")
    .slice(0, 200);
  if (!title) return { ok: false, error: "Poné un título." };
  const metOn =
    input.metOn && /^\d{4}-\d{2}-\d{2}$/.test(input.metOn) ? input.metOn : null;
  const insights = parseInsights(input.insights);
  insights.learnings = insights.learnings
    .map((l) => l.slice(0, 1000))
    .filter(Boolean)
    .slice(0, 60);
  if (!insights.learnings.length)
    return { ok: false, error: "Dejá al menos un criterio o aprendizaje." };

  const db = createAdminClient();
  const { data, error } = await db
    .from(TABLE)
    .update({
      title,
      met_on: metOn,
      insights,
      status: "guardada",
      updated_at: new Date().toISOString(),
    })
    .eq("id", id)
    .eq("status", "borrador")
    .select("area")
    .maybeSingle<{ area: string }>();
  if (error) {
    if (error.code === "PGRST205") return MISSING;
    console.error("[cerebros] guardar", error);
    return { ok: false, error: "No se pudo guardar la reunión." };
  }
  if (!data)
    return {
      ok: false,
      error: "Ese borrador ya no existe. Volvé a cargar la reunión.",
    };
  await revalidateArea(data.area);
  return { ok: true, error: null };
}

// Cancelar la revisión: el borrador se borra.
export async function discardBrainMeeting(id: string): Promise<BrainResult> {
  if (!(await requireTeam())) return NO_ACCESS;
  await createAdminClient()
    .from(TABLE)
    .delete()
    .eq("id", id)
    .eq("status", "borrador");
  return { ok: true, error: null };
}

export async function deleteBrainMeeting(id: string): Promise<BrainResult> {
  if (!(await requireTeam())) return NO_ACCESS;
  const { data, error } = await createAdminClient()
    .from(TABLE)
    .delete()
    .eq("id", id)
    .select("area")
    .maybeSingle<{ area: string }>();
  if (error) {
    if (error.code === "PGRST205") return MISSING;
    console.error("[cerebros] borrar", error);
    return { ok: false, error: "No se pudo borrar la reunión." };
  }
  if (data) await revalidateArea(data.area);
  return { ok: true, error: null };
}

// Editar o borrar a mano un criterio de "Criterios y aprendizajes" (pedido del
// usuario, 2026-12-10). Los criterios viven dentro de su reunión
// (insights.learnings): se ubican por posición y se confirma que sigan siendo
// los que se veían (si otro los cambió mientras tanto, no se pisa).
async function changeCriterion(
  id: string,
  index: number,
  seen: Learning,
  next: Learning | null,
): Promise<BrainResult> {
  if (!(await requireTeam())) return NO_ACCESS;
  const db = createAdminClient();
  const { data, error } = await db
    .from(TABLE)
    .select("area, insights")
    .eq("id", id)
    .eq("status", "guardada")
    .maybeSingle<{ area: string; insights: unknown }>();
  if (error) {
    if (error.code === "PGRST205") return MISSING;
    console.error("[cerebros] criterio", error);
    return { ok: false, error: "No se pudo leer el criterio." };
  }
  const insights = parseInsights(data?.insights);
  const current = insights.learnings[index];
  if (!data || !current || current !== String(seen ?? "").trim())
    return {
      ok: false,
      error:
        "Ese criterio cambió mientras tanto. Recargá la página y probá de nuevo.",
    };

  if (next) insights.learnings[index] = next;
  else insights.learnings.splice(index, 1);
  const { error: saveError } = await db
    .from(TABLE)
    .update({ insights, updated_at: new Date().toISOString() })
    .eq("id", id);
  if (saveError) {
    console.error("[cerebros] criterio", saveError);
    return {
      ok: false,
      error: next
        ? "No se pudo guardar el criterio."
        : "No se pudo borrar el criterio.",
    };
  }
  await revalidateArea(data.area);
  return { ok: true, error: null };
}

export async function updateBrainCriterion(
  id: string,
  index: number,
  seen: Learning,
  next: Learning,
): Promise<BrainResult> {
  const text = String(next ?? "")
    .trim()
    .slice(0, 1000);
  if (!text) return { ok: false, error: "Escribí el criterio." };
  return changeCriterion(id, index, seen, text);
}

export async function deleteBrainCriterion(
  id: string,
  index: number,
  seen: Learning,
): Promise<BrainResult> {
  return changeCriterion(id, index, seen, null);
}

// Agregar un criterio a mano desde "Criterios y aprendizajes" (pedido
// 2026-12-14). Va como una nota ya guardada, sin pasar por Claude: así tiene su
// fecha (la skill la usa para desempatar criterios que se contradicen) y se puede
// borrar desde Fuentes como cualquier otra.
const MANUAL_TITLE = "Cargado a mano";

export async function addBrainCriterion(
  area: string,
  text: string,
): Promise<BrainResult> {
  const session = await requireTeam();
  if (!session) return NO_ACCESS;
  if (!brainArea(area)) return { ok: false, error: "Esa área no existe." };
  const criterion = String(text ?? "")
    .trim()
    .slice(0, 1000);
  if (!criterion) return { ok: false, error: "Escribí el criterio." };

  const today = new Date().toLocaleDateString("en-CA", {
    timeZone: "America/Argentina/Buenos_Aires",
  });
  const insights: MeetingInsights = {
    learnings: [criterion],
    relevance: "alta",
    relevanceNote: "",
  };
  const { error } = await createAdminClient().from(TABLE).insert({
    area,
    status: "guardada",
    source: "nota",
    title: MANUAL_TITLE,
    met_on: today,
    participants: [],
    file_name: null,
    drive_ids: [],
    transcript: criterion,
    insights,
    created_by: session.user.id,
  });
  if (error) {
    if (error.code === "PGRST205") return MISSING;
    if (error.code === "23514")
      return {
        ok: false,
        error:
          "Falta correr docs/sql/2026-12-10-cerebros-documentos.sql en Supabase.",
      };
    console.error("[cerebros] agregar criterio", error);
    return { ok: false, error: "No se pudo guardar el criterio." };
  }
  await revalidateArea(area);
  return { ok: true, error: null };
}
