import { type NextRequest, NextResponse } from "next/server";
import { getAreaSession } from "@/lib/auth";
import { getClient } from "@/lib/data";
import { getPendingQuotes } from "@/lib/pending-quotes";
import { readPeriod } from "@/lib/period";

// Cotizaciones pendientes del período ("Ver pendientes" de la Vista general).
// ?cliente=<slug> y el período de la pantalla. Solo equipo con el área crm: las
// notas de los vendedores son internas (proxy.ts no deja salir a la cuenta del
// cliente de /mi-empresa). El cliente sale de getClient (RLS: solo los visibles).
export async function GET(request: NextRequest) {
  const query = Object.fromEntries(request.nextUrl.searchParams);
  const [session, client] = await Promise.all([getAreaSession("crm"), getClient(query.cliente ?? "")]);
  if (!session) return NextResponse.json({ error: "Sin acceso." }, { status: 403 });
  if (!client) return NextResponse.json({ error: "No se encontró el cliente." }, { status: 404 });

  try {
    const quotes = await getPendingQuotes(client.id, readPeriod(query));
    if (typeof quotes === "string") {
      const error =
        quotes === "no-table"
          ? "Falta correr docs/sql/2026-12-22-cotizaciones-pendientes.sql en Supabase y volver a sincronizar el CRM."
          : "Los nombres y los leads de estas cotizaciones todavía no se leyeron de la planilla: se cargan en la próxima sincronización del CRM.";
      return NextResponse.json({ error }, { status: 409 });
    }
    return NextResponse.json({ quotes }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (e) {
    console.error("[cotizaciones]", client.id, e);
    return NextResponse.json({ error: "No se pudieron leer las cotizaciones pendientes." }, { status: 500 });
  }
}
