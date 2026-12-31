import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { PLAN_BUCKET, type PlanFile, isUuid } from "@/lib/it-plan";
import { createAdminClient, createClient } from "@/lib/supabase/server";

// Archivo adjunto a un ticket de IT (solo equipo): redirige a una URL firmada de un
// minuto. El ticket se busca con la sesión de la persona (RLS). Los PDF y las imágenes
// se abren en la pestaña; el resto se descarga.
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session?.profile?.active) return new Response("Sin acceso", { status: 403 });
  const { id } = await params;
  if (!isUuid(id)) return new Response("Archivo no encontrado", { status: 404 });
  const { data } = await (await createClient())
    .from("intranet_it_plan")
    .select("files")
    .contains("files", JSON.stringify([{ id }]))
    .limit(1)
    .returns<{ files: PlanFile[] }[]>();
  const file = data?.[0]?.files.find((f) => f.id === id);
  if (!file) return new Response("Archivo no encontrado", { status: 404 });
  const inline = /\.(pdf|png|jpe?g|webp|gif)$/i.test(file.name);
  const { data: signed } = await createAdminClient()
    .storage.from(PLAN_BUCKET)
    .createSignedUrl(id, 60, inline ? undefined : { download: file.name });
  if (!signed) return new Response("No se pudo abrir el archivo", { status: 502 });
  const response = NextResponse.redirect(signed.signedUrl);
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}
