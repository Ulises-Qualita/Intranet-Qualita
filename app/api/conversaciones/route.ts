import { type NextRequest, NextResponse } from "next/server";
import { getAreaSession } from "@/lib/auth";
import { getConversationTalks } from "@/lib/crm-conversations";
import { getCrmSecrets } from "@/lib/crm-sync";
import { getClient } from "@/lib/data";
import { type KommoMessage, KommoError, readKommoTalkMessages } from "@/lib/kommo";

// Mensajes de una conversación de la solapa Conversaciones, leídos en vivo de la
// Chats API de Kommo. ?cliente=<slug>&c=<id del lead | talk:<id>>. Solo equipo
// con el área crm; el cliente sale de getClient (RLS: solo los visibles) y los
// talks se validan contra los chats guardados de ese cliente.
export async function GET(request: NextRequest) {
  const slug = request.nextUrl.searchParams.get("cliente") ?? "";
  const key = request.nextUrl.searchParams.get("c") ?? "";

  const [session, client] = await Promise.all([getAreaSession("crm"), getClient(slug)]);
  if (!session) return NextResponse.json({ error: "Sin acceso." }, { status: 403 });
  if (!client) return NextResponse.json({ error: "No se encontró el cliente." }, { status: 404 });

  const secrets = await getCrmSecrets(client.id);
  if (secrets?.provider !== "kommo" || !secrets.kommo?.url || secrets.demo) {
    return NextResponse.json({ error: "Este cliente no tiene la Chats API de Kommo." }, { status: 400 });
  }

  const talks = await getConversationTalks(client.id, key);
  if (!talks.length) return NextResponse.json({ error: "No se encontró la conversación." }, { status: 404 });

  try {
    // De a uno: Kommo limita los pedidos por cuenta (lib/kommo.ts ya los espacia).
    const messages: KommoMessage[] = [];
    let truncated = false;
    for (const talk of talks) {
      const read = await readKommoTalkMessages(secrets.kommo, talk);
      messages.push(...read.messages);
      truncated ||= read.truncated;
    }
    messages.sort((a, b) => a.at.localeCompare(b.at));
    return NextResponse.json({ messages, truncated }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (e) {
    const message = e instanceof KommoError ? e.message : "No se pudo leer la conversación en Kommo.";
    if (!(e instanceof KommoError)) console.error("[conversaciones]", client.id, e);
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
