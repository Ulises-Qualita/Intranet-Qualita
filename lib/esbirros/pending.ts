// Un pedido largo no entra en una sola llamada al server (tope de 5 minutos en
// Vercel): cuando se acerca al límite, el trabajo queda guardado en la charla y el
// navegador pide seguir (evento "continue" → POST con resume). También se guarda en cada
// paso (status "running"), para que al volver a entrar se vea que sigue trabajando y
// no se pierda si el server corta. Solo server, con la
// sesión del usuario (RLS: solo sus charlas).
//
// Va como texto y no como jsonb: jsonb reordena las claves y Claude rechaza un
// razonamiento devuelto si la conversación no es idéntica.
import { createHash } from "node:crypto";
import type Anthropic from "@anthropic-ai/sdk";
import type { EsbirroWork } from "../esbirros-shared";
import { createClient } from "../supabase/server";

export type PendingWork = {
  status: "running" | "paused";
  // Cuándo arrancó esta pasada: una función no vive más de 300 s, así que un
  // "running" más viejo es un trabajo que se cortó y se puede retomar.
  startedAt: number;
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

const ALIVE_MS = 310_000;
// Lo que quedó a medias hace más de una hora no se retoma solo: se ofrece.
const FRESH_MS = 60 * 60_000;

export function workStatus(w: Pick<PendingWork, "status" | "startedAt">, now = Date.now()): EsbirroWork["status"] {
  const age = now - w.startedAt;
  if (w.status === "running" && age < ALIVE_MS) return "running";
  return age < FRESH_MS ? "paused" : "old";
}

// false = no se pudo guardar (falta la columna: docs/sql/2026-12-28-esbirros-pedidos-largos.sql).
export async function savePending(threadId: string, work: PendingWork): Promise<boolean> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("intranet_esbirro_threads")
    .update({ pending: JSON.stringify(work), updated_at: new Date().toISOString() })
    .eq("id", threadId)
    .select("id");
  if (error) console.error("[esbirros] savePending", error);
  return !error && !!data?.length;
}

async function readRow(threadId: string, esbirro: string, clientId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(threadId)) return null;
  const supabase = await createClient();
  const { data } = await supabase
    .from("intranet_esbirro_threads")
    .select("pending, updated_at")
    .eq("id", threadId)
    .eq("esbirro", esbirro)
    .eq("client_id", clientId)
    .maybeSingle<{ pending: string | null; updated_at: string }>();
  if (!data?.pending) return null;
  try {
    return { work: JSON.parse(data.pending) as PendingWork, updatedAt: data.updated_at };
  } catch {
    return null;
  }
}

// Lo que ve el chat al entrar: si sigue trabajando y lo que lleva escrito.
export async function getWork(threadId: string, esbirro: string, clientId: string): Promise<EsbirroWork | null> {
  const row = await readRow(threadId, esbirro, clientId);
  return row ? { status: workStatus(row.work), answer: row.work.answer } : null;
}

// Toma lo pendiente para seguirlo. "busy" = lo está haciendo otra llamada. El update
// condicionado a updated_at hace que solo una se lo quede (dos pestañas a la vez).
export async function takePending(threadId: string, esbirro: string, clientId: string): Promise<PendingWork | "busy" | null> {
  const row = await readRow(threadId, esbirro, clientId);
  if (!row) return null;
  if (workStatus(row.work) === "running") return "busy";
  const work: PendingWork = { ...row.work, status: "running", startedAt: Date.now() };
  const supabase = await createClient();
  const { data: claimed } = await supabase
    .from("intranet_esbirro_threads")
    .update({ pending: JSON.stringify(work), updated_at: new Date().toISOString() })
    .eq("id", threadId)
    .eq("updated_at", row.updatedAt)
    .select("id");
  return claimed?.length ? work : "busy";
}

export async function clearPending(threadId: string) {
  const supabase = await createClient();
  await supabase.from("intranet_esbirro_threads").update({ pending: null }).eq("id", threadId).not("pending", "is", null);
}
