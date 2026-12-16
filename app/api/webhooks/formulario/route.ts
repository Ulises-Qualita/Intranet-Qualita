import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { type FormSubmission, parseSubmission } from "@/lib/form-submissions";
import { createAdminClient, isMissingTable } from "@/lib/supabase/server";

// Envíos del formulario web de un cliente, desde n8n (pedido 2026-12-16; ver
// lib/form-submissions.ts y docs/sql/2026-12-16-envios-formulario.sql). n8n lo
// llama al final del workflow, cuando ya sabe si encontró el lead en el CRM.
//
//   POST /api/webhooks/formulario
//   Authorization: Bearer ${FORM_WEBHOOK_SECRET}
//   { "cliente": "arteplac", "id": "<eventId>", "fecha": "2026-12-16T13:02:03Z",
//     "showroom": "Canning", "pageUrl": "https://…?utm_source=…&utm_term=…",
//     "utm_source": "ig", "utm_medium": "…", "ad_name": "…",
//     "kommo_lead_id": "29545716" | null }
//
// También acepta { "cliente": …, "envios": [ … ] } (hasta 500). Nada personal: lo
// que no lee parseSubmission se descarta. El mismo id vuelve a escribir el envío
// (una re-ejecución que encontró el lead lo completa).
export const dynamic = "force-dynamic";

const MAX_BATCH = 500;

function authorized(request: NextRequest) {
  const secret = process.env.FORM_WEBHOOK_SECRET;
  if (!secret) return null;
  // Comparación en tiempo constante, como el cron.
  const given = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export async function POST(request: NextRequest) {
  const ok = authorized(request);
  if (ok === null) return NextResponse.json({ error: "Falta FORM_WEBHOOK_SECRET" }, { status: 500 });
  if (!ok) return NextResponse.json({ error: "No autorizado" }, { status: 401 });

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "El cuerpo tiene que ser JSON" }, { status: 400 });
  }
  if (!body || typeof body !== "object") return NextResponse.json({ error: "El cuerpo tiene que ser un objeto" }, { status: 400 });

  const slug = typeof body.cliente === "string" ? body.cliente.trim() : "";
  if (!slug) return NextResponse.json({ error: "Falta el cliente (slug de la intranet)" }, { status: 400 });

  const items = Array.isArray(body.envios) ? body.envios : [body];
  if (!items.length || items.length > MAX_BATCH)
    return NextResponse.json({ error: `Entre 1 y ${MAX_BATCH} envíos por llamada` }, { status: 400 });

  const rows: FormSubmission[] = [];
  for (const [i, item] of items.entries()) {
    const parsed = item && typeof item === "object" ? parseSubmission(item as Record<string, unknown>) : { error: "No es un objeto" };
    if ("error" in parsed) return NextResponse.json({ error: `Envío ${i + 1}: ${parsed.error}` }, { status: 400 });
    rows.push(parsed);
  }

  const db = createAdminClient();
  const { data: client, error: clientError } = await db
    .from("intranet_clients")
    .select("id")
    .eq("slug", slug)
    .maybeSingle<{ id: string }>();
  if (clientError) return NextResponse.json({ error: "No se pudo leer el cliente" }, { status: 500 });
  if (!client) return NextResponse.json({ error: `No existe el cliente "${slug}"` }, { status: 404 });

  const now = new Date().toISOString();
  const { error } = await db
    .from("intranet_form_submissions")
    .upsert(
      rows.map((r) => ({ ...r, client_id: client.id, updated_at: now })),
      { onConflict: "client_id,ref" },
    );
  if (error) {
    console.error("[formulario]", slug, error.message);
    return NextResponse.json(
      { error: isMissingTable(error) ? "Falta la tabla intranet_form_submissions" : "No se pudo guardar" },
      { status: 500 },
    );
  }
  return NextResponse.json({ ok: true, guardados: rows.length });
}
