import { NextResponse } from "next/server";
import { teamSession } from "@/lib/skills";
import { SKILLS_BUCKET } from "@/lib/skills-shared";
import { createAdminClient } from "@/lib/supabase/server";

// Descarga de una skill (solo equipo): redirige a una URL firmada de un minuto.
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await teamSession())) return new Response("Sin acceso", { status: 403 });
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response("Skill no encontrada", { status: 404 });
  const db = createAdminClient();
  const { data } = await db.from("intranet_skills").select("file_path, file_name").eq("id", id).maybeSingle<{ file_path: string; file_name: string }>();
  if (!data) return new Response("Skill no encontrada", { status: 404 });
  const { data: signed } = await db.storage.from(SKILLS_BUCKET).createSignedUrl(data.file_path, 60, { download: data.file_name });
  if (!signed) return new Response("No se pudo descargar la skill", { status: 502 });
  const response = NextResponse.redirect(signed.signedUrl);
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}
