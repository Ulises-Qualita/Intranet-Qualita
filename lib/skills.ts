// Biblioteca de skills (solapa Biblioteca de Cerebros). Solo server: usa service_role, así que se llama
// después de validar la sesión del equipo (teamSession).
import { getAreaSession, type Session } from "./auth";
import { getTeam } from "./data";
import type { Skill } from "./skills-shared";
import { createAdminClient, isMissingTable } from "./supabase/server";

// Vive dentro de Cerebros: pide lo mismo, cuenta activa con el área clientes.
export async function teamSession(): Promise<Session | null> {
  const session = await getAreaSession("clientes");
  return session?.profile?.active ? session : null;
}

type Row = {
  id: string;
  area: string;
  name: string;
  description: string | null;
  file_name: string;
  size: number;
  version: number;
  created_by: string | null;
  updated_at: string;
};

// null = falta correr docs/sql/2026-11-30-skills.sql.
export async function getSkills(session: Session): Promise<Skill[] | null> {
  const [{ data, error }, team] = await Promise.all([
    createAdminClient()
      .from("intranet_skills")
      .select("id, area, name, description, file_name, size, version, created_by, updated_at")
      .order("name")
      .returns<Row[]>(),
    getTeam().catch(() => []),
  ]);
  if (error) {
    if (isMissingTable(error)) return null;
    throw error;
  }
  const names = new Map(team.map((m) => [m.id, m.name]));
  const admin = session.profile?.role === "admin";
  return (data ?? []).map((r) => ({
    id: r.id,
    area: r.area,
    name: r.name,
    description: r.description,
    fileName: r.file_name,
    size: Number(r.size),
    version: r.version,
    author: (r.created_by && names.get(r.created_by)) || null,
    updatedAt: r.updated_at,
    canEdit: admin || r.created_by === session.user.id,
  }));
}
