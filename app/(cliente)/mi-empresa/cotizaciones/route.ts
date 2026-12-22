import { type NextRequest, NextResponse } from "next/server";
import { getClientZone } from "@/lib/client-zone";
import { pendingQuotesResponse } from "@/lib/pending-quotes-response";
import { readPeriod } from "@/lib/period";

// "Ver pendientes" para la cuenta del cliente: siempre las de su empresa (no recibe
// de qué cliente), en el período de la pantalla.
export async function GET(request: NextRequest) {
  const zone = await getClientZone();
  if (!zone || !zone.client.conn.crm) return NextResponse.json({ error: "Sin acceso." }, { status: 403 });
  return pendingQuotesResponse(zone.client.id, readPeriod(Object.fromEntries(request.nextUrl.searchParams)), true);
}
