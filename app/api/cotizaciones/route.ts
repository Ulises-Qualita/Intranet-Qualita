import { type NextRequest, NextResponse } from "next/server";
import { getAreaSession } from "@/lib/auth";
import { getClient } from "@/lib/data";
import { pendingQuotesResponse } from "@/lib/pending-quotes-response";
import { readPeriod } from "@/lib/period";

// Cotizaciones pendientes del período ("Ver pendientes" de la Vista general).
// ?cliente=<slug> y el período de la pantalla. Equipo con el área crm; la cuenta del
// cliente usa /mi-empresa/cotizaciones. El cliente sale de getClient (RLS: solo los
// visibles).
export async function GET(request: NextRequest) {
  const query = Object.fromEntries(request.nextUrl.searchParams);
  const [session, client] = await Promise.all([getAreaSession("crm"), getClient(query.cliente ?? "")]);
  if (!session) return NextResponse.json({ error: "Sin acceso." }, { status: 403 });
  if (!client) return NextResponse.json({ error: "No se encontró el cliente." }, { status: 404 });
  return pendingQuotesResponse(client.id, readPeriod(query));
}
