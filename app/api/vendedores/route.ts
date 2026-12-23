import { type NextRequest } from "next/server";
import { getAreaSession } from "@/lib/auth";
import { getClient } from "@/lib/data";
import { SELLERS_CLIENT } from "@/lib/sellers";
import { sellersError, sellersResponse } from "@/lib/sellers-api";

// Vendedores de Disegno Milano para el equipo: lo mismo que pide la pantalla, área
// clientes y ver a este cliente (RLS). Sin acceso va 401, porque el 403 queda para
// el token rechazado por n8n.
async function allowed() {
  const [session, client] = await Promise.all([getAreaSession("clientes"), getClient(SELLERS_CLIENT)]);
  return !!session && !!client;
}

export async function GET() {
  return (await allowed()) ? sellersResponse({ internal: true }) : sellersError("Sin acceso.", 401);
}

export async function POST(request: NextRequest) {
  return (await allowed()) ? sellersResponse({ request, internal: true }) : sellersError("Sin acceso.", 401);
}
