"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { getInternalClient } from "@/lib/data";
import { SkillFileError, readSkillContents, readSkillFile } from "@/lib/skill-file";
import { teamSession } from "@/lib/skills";
import {
  SKILLS_BUCKET,
  SKILL_DESCRIPTION_MAX,
  SKILL_MAX,
  SKILL_MAX_LABEL,
  type SkillContent,
  isSkillArea,
  isSkillFile,
} from "@/lib/skills-shared";
import { createAdminClient, isMissingTable } from "@/lib/supabase/server";

// Skills: cualquiera del equipo carga y descarga; actualizar y borrar, quien la
// cargó o un admin. El archivo va del navegador a Storage con una URL firmada.

export type SkillResult = { ok: true; error: null } | { ok: false; error: string };

const no = (error: string) => ({ ok: false as const, error });
const NO_ACCESS = "No tenés acceso a los cerebros.";
const bucket = () => createAdminClient().storage.from(SKILLS_BUCKET);

type Row = { id: string; area: string; name: string; description: string | null; file_path: string; version: number; created_by: string | null };

async function editable(id: string) {
  const session = await teamSession();
  if (!session || !/^[0-9a-f-]{36}$/i.test(String(id))) return null;
  const { data } = await createAdminClient()
    .from("intranet_skills")
    .select("id, area, name, description, file_path, version, created_by")
    .eq("id", id)
    .maybeSingle<Row>();
  if (!data) return null;
  return session.profile?.role === "admin" || data.created_by === session.user.id ? data : null;
}

async function revalidateLibrary() {
  const internal = await getInternalClient();
  if (internal) revalidatePath(`/clientes/${internal.slug}/cerebros`, "layout");
}

export async function createSkillUpload(
  area: string,
  file: { name: string; size: number },
): Promise<{ ok: true; path: string; token: string } | { ok: false; error: string }> {
  if (!(await teamSession())) return no(NO_ACCESS);
  if (!isSkillArea(area)) return no("Elegí un área.");
  if (!isSkillFile(String(file?.name ?? ""))) return no("Subí un .md, .zip o .skill.");
  if (!(file.size > 0) || file.size > SKILL_MAX) return no(`El archivo está vacío o pasa los ${SKILL_MAX_LABEL}.`);
  const { data, error } = await bucket().createSignedUploadUrl(`${area}/${randomUUID()}`);
  if (error || !data) {
    console.error("[skills] url firmada", error);
    return no("No se pudo preparar la subida. ¿Se corrió docs/sql/2026-11-30-skills.sql?");
  }
  return { ok: true, path: data.path, token: data.token };
}

// Con el archivo ya en Storage: lee su nombre y descripción del SKILL.md y lo guarda.
// `id`: actualizar esa skill (versión nueva, mismo nombre); si no, se crea.
export async function skillUploaded(input: {
  id?: string;
  area: string;
  path: string;
  fileName: string;
  description?: string;
}): Promise<SkillResult> {
  const session = await teamSession();
  if (!session) return no(NO_ACCESS);
  const path = String(input.path ?? "");
  const match = /^([a-z]+)\/[0-9a-f-]{36}$/.exec(path);
  const fileName = String(input.fileName ?? "").slice(0, 200);
  if (!match || match[1] !== input.area || !isSkillArea(input.area) || !isSkillFile(fileName)) return no("Archivo inválido.");

  const db = createAdminClient();
  // Un path que ya es de otra skill no se puede volver a usar (ni borrar si algo falla).
  const { data: used, error: usedError } = await db.from("intranet_skills").select("id").eq("file_path", path).limit(1);
  if (usedError) return no(isMissingTable(usedError) ? "Falta correr docs/sql/2026-11-30-skills.sql en Supabase." : "No se pudo guardar la skill.");
  if (used?.length) return no("Archivo inválido.");

  const fail = async (error: string) => {
    await bucket().remove([path]);
    return no(error);
  };
  const { data: blob, error: downloadError } = await bucket().download(path);
  if (downloadError || !blob) return no("No se encontró el archivo subido.");
  if (blob.size > SKILL_MAX) return fail(`El archivo pasa los ${SKILL_MAX_LABEL}.`);

  let read: { name: string | null; description: string | null };
  try {
    read = readSkillFile(fileName, Buffer.from(await blob.arrayBuffer()));
  } catch (e) {
    if (!(e instanceof SkillFileError)) console.error("[skills] leer", e);
    return fail(e instanceof SkillFileError ? e.message : "No se pudo leer el archivo.");
  }
  const typed = String(input.description ?? "").trim();
  const description = (typed || read.description)?.slice(0, SKILL_DESCRIPTION_MAX) ?? null;
  const file = { file_name: fileName, file_path: path, size: blob.size, updated_at: new Date().toISOString() };

  if (input.id) {
    const row = await editable(input.id);
    if (!row || row.area !== input.area) return fail("No podés actualizar esta skill.");
    const { error } = await db
      .from("intranet_skills")
      .update({ ...file, description: description ?? row.description, version: row.version + 1 })
      .eq("id", row.id);
    if (error) {
      console.error("[skills] actualizar", error);
      return fail("No se pudo actualizar la skill.");
    }
    await bucket().remove([row.file_path]);
  } else {
    const name = (read.name ?? fileName.replace(/\.[^.]+$/, "")).trim().slice(0, 120);
    if (!read.name && /^skill$/i.test(name)) return fail("El SKILL.md no dice cómo se llama: agregale name en el encabezado o renombrá el archivo.");
    const { error } = await db.from("intranet_skills").insert({ area: input.area, name, description, ...file, created_by: session.user.id });
    if (error) {
      if (error.code === "23505") return fail(`Ya hay una skill "${name}" en esta área. Para cargar otra versión, usá Actualizar.`);
      console.error("[skills] crear", error);
      return fail("No se pudo guardar la skill.");
    }
  }
  await revalidateLibrary();
  return { ok: true, error: null };
}

// Lo que hay adentro de la skill, para leerla en el modal.
export async function readSkill(id: string): Promise<{ ok: true; files: SkillContent[] } | { ok: false; error: string }> {
  if (!(await teamSession())) return no(NO_ACCESS);
  if (!/^[0-9a-f-]{36}$/i.test(String(id))) return no("Esa skill ya no existe.");
  const { data } = await createAdminClient()
    .from("intranet_skills")
    .select("file_path, file_name")
    .eq("id", id)
    .maybeSingle<{ file_path: string; file_name: string }>();
  if (!data) return no("Esa skill ya no existe.");
  const { data: blob, error } = await bucket().download(data.file_path);
  if (error || !blob) return no("No se pudo abrir el archivo de la skill.");
  try {
    return { ok: true, files: readSkillContents(data.file_name, Buffer.from(await blob.arrayBuffer())) };
  } catch (e) {
    if (!(e instanceof SkillFileError)) console.error("[skills] abrir", e);
    return no(e instanceof SkillFileError ? e.message : "No se pudo leer la skill.");
  }
}

export async function deleteSkill(id: string): Promise<SkillResult> {
  const row = await editable(id);
  if (!row) return no("Solo quien la cargó o un administrador puede borrarla.");
  const { error } = await createAdminClient().from("intranet_skills").delete().eq("id", row.id);
  if (error) {
    console.error("[skills] borrar", error);
    return no("No se pudo borrar la skill.");
  }
  await bucket().remove([row.file_path]);
  await revalidateLibrary();
  return { ok: true, error: null };
}
