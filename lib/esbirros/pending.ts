// Un pedido largo no entra en una sola llamada al server (tope de 5 minutos en
// Vercel): cuando se acerca al límite, el trabajo queda guardado en la charla y el
// navegador pide seguir (evento "continue" → POST con resume). Solo server, con la
// sesión del usuario (RLS: solo sus charlas).
//
// Va como texto y no como jsonb: jsonb reordena las claves y Claude rechaza un
// razonamiento devuelto si la conversación no es idéntica.
import { createHash } from "node:crypto";
import type Anthropic from "@anthropic-ai/sdk";
import { createClient } from "../supabase/server";

export type PendingWork = {
  messages: Anthropic.MessageParam[];
  answer: string;
  used: { name: string }[];
  iteration: number;
  segment: number;
  // El prompt con el que empezó, y la huella de modelo + prompt + herramientas.
  system: string;
  print: string;
};

export const fingerprint = (model: string, system: string, tools: unknown) =>
  createHash("sha256").update(JSON.stringify([model, system, tools])).digest("hex");

// Si cambió el modelo o las herramientas entre una pasada y otra, el razonamiento
// guardado ya no vale: se saca (lo dicho y lo consultado quedan).
export function withoutThinking(messages: Anthropic.MessageParam[]): Anthropic.MessageParam[] {
  return messages.map((m) =>
    m.role === "assistant" && Array.isArray(m.content)
      ? { ...m, content: m.content.filter((b) => b.type !== "thinking" && b.type !== "redacted_thinking") }
      : m,
  );
}

// false = no se pudo guardar (falta la columna: docs/sql/2026-12-28-esbirros-pedidos-largos.sql).
export async function savePending(threadId: string, work: PendingWork): Promise<boolean> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("intranet_esbirro_threads").update({ pending: JSON.stringify(work) }).eq("id", threadId).select("id");
  if (error) console.error("[esbirros] savePending", error);
  return !error && !!data?.length;
}

// Lee lo pendiente y lo borra. El update condicionado hace que solo una llamada lo
// tome: dos pestañas no siguen el mismo trabajo a la vez.
export async function takePending(threadId: string, esbirro: string, clientId: string): Promise<PendingWork | null> {
  if (!/^[0-9a-f-]{36}$/i.test(threadId)) return null;
  const supabase = await createClient();
  const { data } = await supabase
    .from("intranet_esbirro_threads")
    .select("pending")
    .eq("id", threadId)
    .eq("esbirro", esbirro)
    .eq("client_id", clientId)
    .maybeSingle<{ pending: string | null }>();
  if (!data?.pending) return null;
  const { data: claimed } = await supabase.from("intranet_esbirro_threads").update({ pending: null }).eq("id", threadId).not("pending", "is", null).select("id");
  if (!claimed?.length) return null;
  try {
    return JSON.parse(data.pending) as PendingWork;
  } catch {
    return null;
  }
}

// Un pedido nuevo descarta lo que haya quedado a medias.
export async function clearPending(threadId: string) {
  const supabase = await createClient();
  await supabase.from("intranet_esbirro_threads").update({ pending: null }).eq("id", threadId).not("pending", "is", null);
}
