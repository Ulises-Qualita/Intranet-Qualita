import { type NextRequest, NextResponse } from "next/server";
import { getAreaSession } from "@/lib/auth";
import { conversationMessagesResponse } from "@/lib/conversation-messages";
import { getClient } from "@/lib/data";

// Mensajes de una conversación de la solapa Conversaciones (equipo con el área
// crm). ?cliente=<slug>&c=<id del lead | talk:<id>>. El cliente sale de getClient
// (RLS: solo los visibles). La cuenta del cliente usa
// /mi-empresa/conversaciones/mensajes (proxy.ts no la deja salir de /mi-empresa).
export async function GET(request: NextRequest) {
  const slug = request.nextUrl.searchParams.get("cliente") ?? "";
  const key = request.nextUrl.searchParams.get("c") ?? "";

  const [session, client] = await Promise.all([getAreaSession("crm"), getClient(slug)]);
  if (!session) return NextResponse.json({ error: "Sin acceso." }, { status: 403 });
  if (!client) return NextResponse.json({ error: "No se encontró el cliente." }, { status: 404 });
  return conversationMessagesResponse(client.id, key);
}
