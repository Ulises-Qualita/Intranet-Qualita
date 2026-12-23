import { type NextRequest } from "next/server";
import { isTabHidden } from "@/lib/client-tabs";
import { getClientZone } from "@/lib/client-zone";
import { SELLERS_CLIENT } from "@/lib/sellers";
import { sellersError, sellersResponse } from "@/lib/sellers-api";

// Vendedores para la cuenta del cliente: ve y cambia (pedido 2026-12-23), solo con la
// solapa prendida. El layout no cubre a una ruta, así que se valida acá.
async function allowed() {
  const zone = await getClientZone();
  return zone?.client.slug === SELLERS_CLIENT && !isTabHidden(zone.client.hiddenTabs, "client", "vendedores");
}

export async function GET() {
  return (await allowed()) ? sellersResponse({ internal: false }) : sellersError("Sin acceso.", 401);
}

export async function POST(request: NextRequest) {
  return (await allowed()) ? sellersResponse({ request, internal: false }) : sellersError("Sin acceso.", 401);
}
