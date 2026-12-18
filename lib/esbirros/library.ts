// La biblioteca de skills del área de un esbirro (Cerebros → Biblioteca). Solo
// server, service_role. Al prompt va solo el índice (nombre + descripción); el
// esbirro lee la skill entera con la tool leer_skill cuando le sirve, así el
// prompt no crece con cada skill que se carga.
import type Anthropic from "@anthropic-ai/sdk";
import { readSkillContents } from "../skill-file";
import { SKILLS_BUCKET } from "../skills-shared";
import { createAdminClient, isMissingTable } from "../supabase/server";

export type LibrarySkill = { id: string; name: string; description: string | null; fileName: string; filePath: string };

export async function librarySkills(area: string): Promise<LibrarySkill[]> {
  const { data, error } = await createAdminClient()
    .from("intranet_skills")
    .select("id, name, description, file_name, file_path")
    .eq("area", area)
    .order("name")
    .returns<{ id: string; name: string; description: string | null; file_name: string; file_path: string }[]>();
  if (error) {
    if (!isMissingTable(error)) console.error("[esbirros] biblioteca", error);
    return [];
  }
  return (data ?? []).map((r) => ({ id: r.id, name: r.name, description: r.description, fileName: r.file_name, filePath: r.file_path }));
}

export const READ_SKILL_TOOL: Anthropic.Tool = {
  name: "leer_skill",
  description:
    "Lee una skill de la biblioteca de tu área (las que figuran en tu prompt). Sin archivo devuelve el SKILL.md y la lista de los demás archivos; con archivo, ese.",
  input_schema: {
    type: "object",
    properties: {
      nombre: { type: "string", description: "Nombre de la skill, como figura en la biblioteca." },
      archivo: { type: "string", description: "Otro archivo de la skill (ruta dentro del zip)." },
    },
    required: ["nombre"],
  },
};

const MAX_TEXT = 60_000;

export async function readLibrarySkill(skills: LibrarySkill[], input: Record<string, unknown>): Promise<string> {
  const name = String(input.nombre ?? "").trim().toLowerCase();
  const skill = skills.find((s) => s.name.toLowerCase() === name) ?? skills.find((s) => s.name.toLowerCase().includes(name));
  if (!name || !skill) return JSON.stringify({ error: `No hay una skill "${input.nombre}" en tu biblioteca. Las que hay: ${skills.map((s) => s.name).join(", ") || "ninguna"}.` });

  const { data, error } = await createAdminClient().storage.from(SKILLS_BUCKET).download(skill.filePath);
  if (error || !data) return JSON.stringify({ error: "No se pudo leer el archivo de la skill." });
  let contents;
  try {
    contents = readSkillContents(skill.fileName, Buffer.from(await data.arrayBuffer()));
  } catch {
    return JSON.stringify({ error: "El archivo de la skill no se puede leer." });
  }
  const wanted = typeof input.archivo === "string" && input.archivo.trim() ? input.archivo.trim() : null;
  const file = wanted ? contents.find((c) => c.path === wanted) : (contents.find((c) => /(^|\/)SKILL\.md$/i.test(c.path)) ?? contents[0]);
  if (!file) return JSON.stringify({ error: `La skill no tiene el archivo ${wanted}.` });
  return JSON.stringify({
    skill: skill.name,
    archivo: file.path,
    texto: file.text === null ? "(archivo binario, no se puede leer como texto)" : file.text.slice(0, MAX_TEXT),
    otros_archivos: contents.filter((c) => c !== file).map((c) => c.path),
  });
}
