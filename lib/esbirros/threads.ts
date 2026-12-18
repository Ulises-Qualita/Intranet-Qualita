// Charlas con los esbirros (intranet_esbirro_threads / _messages). Solo server,
// con la sesión del usuario: la RLS deja ver solo las propias y de clientes
// visibles. Como en el agente, se guarda solo el texto de cada turno.
import type { EsbirroMessage } from "../esbirros-shared";
import { createClient, isMissingTable } from "../supabase/server";

const HISTORY_TURNS = 20;

type ThreadRow = { id: string; title: string; updated_at: string };

const titleFrom = (q: string) => {
  const clean = q.replace(/\s+/g, " ").trim();
  return clean.length <= 60 ? clean || "Nueva charla" : `${clean.slice(0, 57)}…`;
};

// La última charla de esta persona con este esbirro sobre este cliente.
export async function latestThread(esbirro: string, clientId: string): Promise<ThreadRow | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("intranet_esbirro_threads")
    .select("id, title, updated_at")
    .eq("esbirro", esbirro)
    .eq("client_id", clientId)
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle<ThreadRow>();
  if (error && !isMissingTable(error)) throw error;
  return data ?? null;
}

// Retoma la charla (si es propia, del mismo esbirro y cliente) o abre una nueva.
// null si falta la tabla: se charla igual, sin guardar.
export async function openThread(threadId: string | null, esbirro: string, clientId: string, question: string, userId: string) {
  const supabase = await createClient();
  if (threadId && /^[0-9a-f-]{36}$/i.test(threadId)) {
    const { data, error } = await supabase
      .from("intranet_esbirro_threads")
      .update({ updated_at: new Date().toISOString() })
      .eq("id", threadId)
      .eq("esbirro", esbirro)
      .eq("client_id", clientId)
      .select("id, title, updated_at")
      .maybeSingle<ThreadRow>();
    if (error && !isMissingTable(error)) throw error;
    if (data) return data;
  }
  const { data, error } = await supabase
    .from("intranet_esbirro_threads")
    .insert({ user_id: userId, esbirro, client_id: clientId, title: titleFrom(question) })
    .select("id, title, updated_at")
    .single<ThreadRow>();
  if (error) {
    if (isMissingTable(error)) return null;
    throw error;
  }
  return data;
}

export async function getMessages(threadId: string): Promise<EsbirroMessage[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("intranet_esbirro_messages")
    .select("role, content, created_at")
    .eq("thread_id", threadId)
    .order("created_at", { ascending: true })
    .returns<{ role: "user" | "assistant"; content: string; created_at: string }[]>();
  if (error) {
    if (isMissingTable(error)) return [];
    throw error;
  }
  return (data ?? []).map((m) => ({ role: m.role, content: m.content, createdAt: m.created_at }));
}

export async function saveMessage(threadId: string, role: "user" | "assistant", content: string, tools: { name: string }[] = []) {
  const supabase = await createClient();
  const { error } = await supabase.from("intranet_esbirro_messages").insert({ thread_id: threadId, role, content, tools });
  if (error && !isMissingTable(error)) throw error;
}

// Para el modelo: últimos turnos, solo texto, arrancando por uno del usuario y
// juntando los seguidos del mismo rol (una aprobación se guarda como turno del
// usuario y puede quedar pegada a otro).
export async function history(threadId: string) {
  const recent = (await getMessages(threadId)).filter((m) => m.content.trim()).slice(-HISTORY_TURNS);
  const first = recent.findIndex((m) => m.role === "user");
  const out: { role: "user" | "assistant"; content: string }[] = [];
  for (const m of first === -1 ? [] : recent.slice(first)) {
    const last = out[out.length - 1];
    if (last?.role === m.role) last.content += `\n\n${m.content}`;
    else out.push({ role: m.role, content: m.content });
  }
  return out;
}
