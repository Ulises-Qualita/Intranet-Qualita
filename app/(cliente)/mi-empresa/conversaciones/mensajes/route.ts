import { type NextRequest, NextResponse } from "next/server";
import { isTabHidden } from "@/lib/client-tabs";
import { getClientZone } from "@/lib/client-zone";
import { conversationMessagesResponse } from "@/lib/conversation-messages";

// Mensajes de una conversación para la cuenta del cliente (?c=<id del lead |
// talk:<id>>): siempre de su empresa, y solo si el equipo le prendió la solapa.
export async function GET(request: NextRequest) {
  const zone = await getClientZone();
  if (!zone || !zone.client.conn.crm || isTabHidden(zone.client.hiddenTabs, "client", "conversaciones")) {
    return NextResponse.json({ error: "Sin acceso." }, { status: 403 });
  }
  return conversationMessagesResponse(zone.client.id, request.nextUrl.searchParams.get("c") ?? "", true);
}
