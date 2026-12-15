import { NextResponse } from "next/server";
import { getConversationTalks } from "./crm-conversations";
import { getCrmSecrets } from "./crm-sync";
import { type KommoMessage, KommoError, readKommoTalkMessages } from "./kommo";

// Mensajes de una conversación de la solapa Conversaciones, leídos en vivo de la
// Chats API de Kommo (key = id del lead o talk:<id>). Lo comparten la ruta del
// equipo (/api/conversaciones) y la de la cuenta del cliente
// (/mi-empresa/conversaciones/mensajes): cada una valida antes quién pide y de
// qué cliente. Los talks se validan contra los chats guardados de ese cliente.
// `server`: la cuenta del cliente (lee los chats con service_role, ver getConversationTalks).
export async function conversationMessagesResponse(clientId: string, key: string, server = false) {
  const secrets = await getCrmSecrets(clientId);
  if (secrets?.provider !== "kommo" || !secrets.kommo?.url || secrets.demo) {
    return NextResponse.json({ error: "Este cliente no tiene la Chats API de Kommo." }, { status: 400 });
  }

  const talks = await getConversationTalks(clientId, key, server);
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
    if (!(e instanceof KommoError)) console.error("[conversaciones]", clientId, e);
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
