"use server";

import { revalidatePath } from "next/cache";
import { getAreaSession } from "@/lib/auth";
import {
  BrainMeetingsError,
  STAGES_SETTINGS_KEY,
  getAllBrainStages,
  getRecordedMeetings,
} from "@/lib/brain-meetings";
import {
  type BrainStage,
  MAX_STAGES,
  parseStages,
  type Importance,
  isImportance,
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
  // Texto e importancia van de a pares: se filtran juntos.
  const pairs = insights.learnings
    .map((l, i) => ({
      text: l.slice(0, 1000),
      importance: insights.importance[i],
      stage: insights.stage[i],
    }))
    .filter((p) => p.text)
    .slice(0, 60);
  insights.learnings = pairs.map((p) => p.text);
  insights.importance = pairs.map((p) => p.importance);
  insights.stage = pairs.map((p) => p.stage);
  insights.position = pairs.map(() => null);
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
  next: {
    text?: Learning;
    importance?: Importance;
    // undefined = no cambia; null = sin etapa.
    stage?: string | null;
  } | null,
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

  if (next) {
    if (next.text) insights.learnings[index] = next.text;
    if (next.importance) insights.importance[index] = next.importance;
    // Al cambiar de etapa va al final de la nueva (pierde su lugar a mano).
    if (next.stage !== undefined && next.stage !== insights.stage[index]) {
      insights.stage[index] = next.stage;
      insights.position[index] = null;
    }
  } else {
    insights.learnings.splice(index, 1);
    insights.importance.splice(index, 1);
    insights.stage.splice(index, 1);
    insights.position.splice(index, 1);
  }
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
  importance?: Importance,
  stage?: string | null,
): Promise<BrainResult> {
  const text = String(next ?? "")
    .trim()
    .slice(0, 1000);
  if (!text) return { ok: false, error: "Escribí el criterio." };
  return changeCriterion(id, index, seen, {
    text,
    importance: isImportance(importance) ? importance : undefined,
    stage: stage === undefined ? undefined : stageId(stage),
  });
}

const stageId = (v: unknown) =>
  typeof v === "string" && v.trim() ? v.trim().slice(0, 40) : null;

// Pasar un criterio a otra etapa (o a "Sin etapa" con null).
export async function setBrainCriterionStage(
  id: string,
  index: number,
  seen: Learning,
  stage: string | null,
): Promise<BrainResult> {
  return changeCriterion(id, index, seen, { stage: stageId(stage) });
}

// Orden a mano dentro de una etapa (pedido 2026-12-14: "que se ordenen a mano"):
// la pantalla manda los criterios de la etapa en el orden nuevo y cada uno
// guarda su lugar. Los criterios viven en sus fuentes: se actualiza cada fuente
// tocada, confirmando que cada criterio siga siendo el que se veía.
//
// Con `stage` (un id o null), además los pasa a todos a esa etapa: así se suelta
// un criterio arrastrado de otra etapa en un lugar exacto, en una sola acción.
export async function reorderBrainCriteria(
  items: { id: string; index: number; seen: Learning }[],
  stage?: string | null,
): Promise<BrainResult> {
  const target = stage === undefined ? undefined : stageId(stage);
  if (!(await requireTeam())) return NO_ACCESS;
  const list = (Array.isArray(items) ? items : []).slice(0, 500);
  const byRow = new Map<string, { index: number; seen: string; position: number }[]>();
  list.forEach((item, position) => {
    const id = String(item?.id ?? "");
    if (!id || !Number.isInteger(item.index)) return;
    const row = byRow.get(id) ?? [];
    row.push({ index: item.index, seen: String(item.seen ?? "").trim(), position });
    byRow.set(id, row);
  });
  if (!byRow.size) return { ok: true, error: null };

  const db = createAdminClient();
  const { data, error } = await db
    .from(TABLE)
    .select("id, area, insights")
    .in("id", [...byRow.keys()])
    .eq("status", "guardada")
    .returns<{ id: string; area: string; insights: unknown }[]>();
  if (error) {
    if (error.code === "PGRST205") return MISSING;
    console.error("[cerebros] ordenar", error);
    return { ok: false, error: "No se pudo leer los criterios." };
  }
  const changed = "Los criterios cambiaron mientras tanto. Recargá la página y probá de nuevo.";
  if ((data ?? []).length !== byRow.size) return { ok: false, error: changed };

  const updates = [];
  for (const row of data ?? []) {
    const insights = parseInsights(row.insights);
    for (const item of byRow.get(row.id) ?? []) {
      if (insights.learnings[item.index] !== item.seen) return { ok: false, error: changed };
      insights.position[item.index] = item.position;
      if (target !== undefined) insights.stage[item.index] = target;
    }
    updates.push({ id: row.id, area: row.area, insights });
  }
  for (const u of updates) {
    const { error: saveError } = await db
      .from(TABLE)
      .update({ insights: u.insights, updated_at: new Date().toISOString() })
      .eq("id", u.id);
    if (saveError) {
      console.error("[cerebros] ordenar", saveError);
      return { ok: false, error: "No se pudo guardar el orden." };
    }
  }
  await revalidateArea(updates[0].area);
  return { ok: true, error: null };
}

// Etapas del proceso de un área (las carga el equipo en el cerebro). Se guardan
// en intranet_settings (fila brain_stages) con service_role después de validar
// equipo, como el resto de los cerebros. Borrar una etapa deja sus criterios en
// "Sin etapa".
export async function saveBrainStages(
  area: string,
  stages: BrainStage[],
): Promise<BrainResult> {
  if (!(await requireTeam())) return NO_ACCESS;
  if (!brainArea(area)?.stages)
    return { ok: false, error: "Esta área no tiene etapas." };
  const clean = parseStages(stages);
  if (clean.length !== (Array.isArray(stages) ? stages.length : 0))
    return { ok: false, error: "Cada etapa necesita un nombre." };
  if (clean.length > MAX_STAGES)
    return { ok: false, error: `Hasta ${MAX_STAGES} etapas.` };
  if (new Set(clean.map((s) => s.id)).size !== clean.length)
    return { ok: false, error: "Hay etapas repetidas. Recargá la página." };

  const all = await getAllBrainStages();
  const { error } = await createAdminClient()
    .from("intranet_settings")
    .upsert({
      key: STAGES_SETTINGS_KEY,
      value: { ...all, [area]: clean },
      updated_at: new Date().toISOString(),
    });
  if (error) {
    if (error.code === "PGRST205")
      return {
        ok: false,
        error: "Falta correr docs/sql/2026-09-17-intranet-settings.sql en Supabase.",
      };
    console.error("[cerebros] etapas", error);
    return { ok: false, error: "No se pudieron guardar las etapas." };
  }
  await revalidateArea(area);
  return { ok: true, error: null };
}

// Cambiar solo la importancia de un criterio (para ordenarlos por importancia).
export async function setBrainCriterionImportance(
  id: string,
  index: number,
  seen: Learning,
  importance: Importance,
): Promise<BrainResult> {
  if (!isImportance(importance))
    return { ok: false, error: "Elegí alta, media o baja." };
  return changeCriterion(id, index, seen, { importance });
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
  importance: Importance = "media",
  stage: string | null = null,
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
    importance: [isImportance(importance) ? importance : "media"],
    stage: [stageId(stage)],
    position: [null],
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
