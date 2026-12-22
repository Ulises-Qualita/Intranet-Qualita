// Respuesta de "Ver pendientes", compartida por el equipo (/api/cotizaciones) y la
// cuenta del cliente (/mi-empresa/cotizaciones). Quien llama ya validó el acceso.
import { NextResponse } from "next/server";
import { getPendingQuotes } from "./pending-quotes";
import type { Period } from "./period";

// `forClient`: lee con service_role (clientId tiene que venir de getClientZone) y no
// muestra los detalles de instalación, que son del equipo.
export async function pendingQuotesResponse(clientId: string, period: Period, forClient = false) {
  try {
    const quotes = await getPendingQuotes(clientId, period, forClient);
    if (typeof quotes === "string") {
      const error = forClient
        ? "Las cotizaciones pendientes todavía se están cargando. Probá de nuevo más tarde."
        : quotes === "no-table"
          ? "Falta correr docs/sql/2026-12-22-cotizaciones-pendientes.sql en Supabase y volver a sincronizar el CRM."
          : "Los nombres y los leads de estas cotizaciones todavía no se leyeron de la planilla: se cargan en la próxima sincronización del CRM.";
      return NextResponse.json({ error }, { status: 409 });
    }
    return NextResponse.json({ quotes }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (e) {
    console.error("[cotizaciones]", clientId, e);
    return NextResponse.json({ error: "No se pudieron leer las cotizaciones pendientes." }, { status: 500 });
  }
}
