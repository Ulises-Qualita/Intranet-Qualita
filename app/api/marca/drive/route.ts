import { revalidatePath } from "next/cache";
import { type NextRequest } from "next/server";
import { getAreaSession } from "@/lib/auth";
import { syncBrandDrive } from "@/lib/brand-drive";
import { BRAND_SLOTS, type BrandDriveChoice } from "@/lib/brand-shared";
import { getClient } from "@/lib/data";
import { DriveError, driveConfigured } from "@/lib/drive";
import { isMissingTable } from "@/lib/supabase/server";

// Recorrer las carpetas y clasificar las imágenes puede llevar un par de minutos.
export const maxDuration = 300;

// Guarda la carpeta de Drive del manual (`root`, o cada parte en `slots`) y trae sus
// archivos; sin ninguna, vuelve a traer las ya elegidas ("Actualizar desde Drive"). Solo equipo con el área Clientes.
export async function POST(request: NextRequest) {
  const session = await getAreaSession("clientes");
  if (!session) return Response.json({ ok: false, error: "Sin acceso." }, { status: 403 });
  const body = (await request.json().catch(() => null)) as { client?: string; root?: unknown; slots?: Record<string, { id?: unknown } | null> } | null;
  const client = body?.client ? await getClient(body.client) : null;
  if (!client) return Response.json({ ok: false, error: "Cliente no encontrado." }, { status: 404 });
  if (!driveConfigured()) return Response.json({ ok: false, error: "Drive no está configurado." }, { status: 400 });

  let choice: BrandDriveChoice | null = null;
  if (typeof body?.root === "string") choice = { root: { id: body.root, name: "" }, slots: {} };
  else if (body?.slots) {
    choice = { root: null, slots: {} };
    for (const { id } of BRAND_SLOTS) {
      const ref = body.slots[id]?.id;
      if (typeof ref === "string") choice.slots[id] = { id: ref, name: "" };
    }
  }
  try {
    const result = await syncBrandDrive(client.id, session.user.id, choice);
    revalidatePath(`/clientes/${client.slug}/marca`);
    return Response.json({ ok: true, ...result });
  } catch (e) {
    console.error("[marca] drive", client.slug, e);
    const error = isMissingTable(e as { code?: string })
      ? "Falta crear las tablas del manual (docs/sql/2026-11-12-manual-de-marca.sql)."
      : e instanceof DriveError
        ? e.message
        : "No se pudieron traer los archivos de Drive.";
    return Response.json({ ok: false, error }, { status: 422 });
  }
}
