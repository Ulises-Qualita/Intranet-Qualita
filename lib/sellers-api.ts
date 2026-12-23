// Llamada al panel de vendedores de n8n (lib/sellers.ts). Solo server: agrega el
// token, que no sale de acá. La usan la ruta del equipo (app/api/vendedores) y la de
// la cuenta del cliente (/mi-empresa/vendedores/datos); cada una valida el acceso.
import { NextResponse } from "next/server";
import { parseSellerChange, type SellerChange } from "./sellers";

const TIMEOUT_MS = 10_000;

export const sellersError = (error: string, status: number) => NextResponse.json({ ok: false, error }, { status });

// Devuelve el mismo estado y JSON que contesta n8n.
async function callN8n(change?: SellerChange) {
  const url = process.env.N8N_PANEL_URL;
  const token = process.env.N8N_PANEL_TOKEN;
  if (!url || !token) return sellersError("Falta configurar N8N_PANEL_URL o N8N_PANEL_TOKEN en el servidor.", 500);

  try {
    const res = await fetch(url, {
      method: change ? "POST" : "GET",
      headers: { "X-Panel-Token": token, ...(change && { "Content-Type": "application/json" }) },
      body: change && JSON.stringify(change),
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    // Con el token mal, n8n contesta 403 en texto plano, no en JSON.
    if (res.status === 403) return sellersError("n8n rechazó el token del panel.", 403);
    return NextResponse.json(await res.json(), { status: res.status, headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    // Sin respuesta, timeout o algo que no es JSON.
    console.error("[vendedores] n8n", e);
    return sellersError("No se pudo conectar con n8n. Probá de nuevo en un rato.", 502);
  }
}

// `request`: el POST con el cambio; sin él, la lista. `internal`: false para la
// cuenta del cliente, que ve los rechazos de un cambio pero no los errores técnicos.
export async function sellersResponse({ request, internal }: { request?: Request; internal: boolean }) {
  let change: SellerChange | undefined;
  if (request) {
    const parsed = parseSellerChange(await request.json().catch(() => null));
    if ("error" in parsed) return sellersError(parsed.error, 400);
    change = parsed.change;
  }
  const res = await callN8n(change);
  if (internal || res.ok) return res;
  const body = (await res.clone().json()) as { error?: unknown };
  if ([400, 404, 409].includes(res.status) && typeof body.error === "string") return res;
  console.error("[vendedores] cuenta del cliente", res.status, body);
  return sellersError("No pudimos conectarnos en este momento. Probá de nuevo en un rato; si sigue, avisale a tu equipo de Qualita.", 502);
}
