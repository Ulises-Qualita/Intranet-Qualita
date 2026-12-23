import { type NextRequest, NextResponse } from "next/server";
import { getAreaSession } from "@/lib/auth";
import { getClient } from "@/lib/data";
import { SELLERS_CLIENT, parseSellerChange, type SellerChange } from "@/lib/sellers";

// Vendedores de Disegno Milano (lib/sellers.ts): reenvía a n8n agregando el token,
// que no sale del server, y devuelve el mismo estado y JSON que contesta n8n.

const TIMEOUT_MS = 10_000;

const fail = (error: string, status: number) => NextResponse.json({ ok: false, error }, { status });

// Lo mismo que pide la pantalla: área clientes y ver a este cliente (RLS). Va con 401
// porque el 403 queda para el token rechazado por n8n.
async function allowed() {
  const [session, client] = await Promise.all([getAreaSession("clientes"), getClient(SELLERS_CLIENT)]);
  return !!session && !!client;
}

async function callN8n(change?: SellerChange) {
  const url = process.env.N8N_PANEL_URL;
  const token = process.env.N8N_PANEL_TOKEN;
  if (!url || !token) return fail("Falta configurar N8N_PANEL_URL o N8N_PANEL_TOKEN en el servidor.", 500);

  try {
    const res = await fetch(url, {
      method: change ? "POST" : "GET",
      headers: { "X-Panel-Token": token, ...(change && { "Content-Type": "application/json" }) },
      body: change && JSON.stringify(change),
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    // Con el token mal, n8n contesta 403 en texto plano, no en JSON.
    if (res.status === 403) return fail("n8n rechazó el token del panel.", 403);
    return NextResponse.json(await res.json(), { status: res.status, headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    // Sin respuesta, timeout o algo que no es JSON.
    console.error("[vendedores] n8n", e);
    return fail("No se pudo conectar con n8n. Probá de nuevo en un rato.", 502);
  }
}

export async function GET() {
  if (!(await allowed())) return fail("Sin acceso.", 401);
  return callN8n();
}

export async function POST(request: NextRequest) {
  if (!(await allowed())) return fail("Sin acceso.", 401);
  const parsed = parseSellerChange(await request.json().catch(() => null));
  if ("error" in parsed) return fail(parsed.error, 400);
  return callN8n(parsed.change);
}
