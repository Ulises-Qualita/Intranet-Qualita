// Guarda el texto de los chats de Kommo (intranet_crm_messages). Solo server.
//
// Kommo da los mensajes por conversación (talk), del más nuevo al más viejo, con
// la Chats API (readKommoTalkMessages de lib/kommo.ts). Qué conversaciones leer
// sale de los eventos de chat ya sincronizados (lib/crm-chat-sync.ts): las que
// tienen algún mensaje posterior a lo último leído (intranet_crm_pending_talks,
// docs/sql/2026-12-10-conversaciones.sql). De cada una se piden páginas hasta
// llegar a lo ya guardado.
//
// Cada conversación es al menos un pedido a Kommo (7 por segundo como mucho), así
// que trabaja con un tiempo límite y sigue en la próxima corrida: el cron le da
// unos segundos y el análisis de la solapa Conversaciones, más (antes de analizar
// completa lo que falte del período).
import { type KommoCredentials, KommoError, type KommoMessage, KommoTalkForbidden, networkCause, readKommoTalkMessages } from "./kommo";
import { createAdminClient, isMissingTable } from "./supabase/server";

// Lo mismo que los eventos de chat (KEEP_DAYS de lib/crm-chat-sync.ts).
const KEEP_DAYS = 90;
// Se vuelve a pedir un rato antes de lo último leído, por si algo llegó tarde.
const OVERLAP_MS = 10 * 60_000;
// Conversaciones por consulta de pendientes.
const PENDING_BATCH = 200;
const BATCH = 500;
// Conversaciones pedidas a Kommo a la vez, y cada cuántas se guarda.
const TALK_PARALLEL = 5;
const FLUSH_TALKS = 25;

export type MessageSyncResult = {
  ok: boolean;
  talks: number;
  messages: number;
  // Conversaciones que Kommo no deja leer (403 "Not enough rights"): se saltean.
  forbidden: number;
  // Quedaron conversaciones sin leer (se acabó el tiempo).
  pending: boolean;
  // Falta correr el SQL o la cuenta no tiene la Chats API: no es un error del sync.
  skipped?: "missing_table" | "no_access";
  error?: string;
};

type PendingTalk = { talk_id: number; lead_id: string | null; last_at: string; synced_at: string | null };

const toRow = (clientId: string, leadId: string | null, m: KommoMessage) => ({
  client_id: clientId,
  message_id: m.id,
  talk_id: m.talkId,
  lead_id: leadId,
  incoming: m.incoming,
  kind: m.kind,
  author: m.author,
  author_type: m.authorType,
  text: m.text,
  attachment: m.attachment,
  at: m.at,
});

export async function syncKommoMessages(
  clientId: string,
  creds: KommoCredentials,
  {
    budgetMs,
    from,
    to,
    onProgress,
  }: {
    budgetMs: number;
    // Solo conversaciones con mensajes en esta franja (por defecto, los últimos KEEP_DAYS).
    from?: Date;
    to?: Date;
    // Leídas y total de pendientes, a medida que avanza.
    onProgress?: (done: number, total: number) => void;
  },
): Promise<MessageSyncResult> {
  const db = createAdminClient();
  const started = Date.now();
  const since = (from ?? new Date(started - KEEP_DAYS * 86_400_000)).toISOString();
  const until = (to ?? new Date(started + 60_000)).toISOString();
  let talks = 0;
  let messages = 0;
  let forbidden = 0;

  // Las ya leídas dejan de estar pendientes: se pide de a tandas hasta que no quede ninguna.
  const nextPending = async () => {
    const { data, error } = await db.rpc("intranet_crm_pending_talks", {
      p_client: clientId,
      p_from: since,
      p_to: until,
      p_limit: PENDING_BATCH,
    });
    if (error) throw error;
    return (data ?? []) as PendingTalk[];
  };

  // Lo leído se guarda de a tandas (FLUSH_TALKS conversaciones): primero los
  // mensajes y después la marca de leída, así un corte no deja una conversación
  // marcada sin sus mensajes.
  let rowsBuffer: ReturnType<typeof toRow>[] = [];
  let marksBuffer: { client_id: string; talk_id: number; synced_at: string }[] = [];
  // Un corte de red al guardar se reintenta (el upsert por id no duplica).
  const save = async (write: () => PromiseLike<{ error: { message: string; code?: string } | null }>) => {
    for (let attempt = 0; ; attempt++) {
      try {
        const { error } = await write();
        if (error) throw error;
        return;
      } catch (e) {
        const network = e instanceof TypeError || /fetch failed/i.test((e as { message?: string })?.message ?? "");
        if (!network) throw e;
        if (attempt >= 3) throw new Error(`No se pudo guardar en Supabase (${networkCause(e)}).`);
        await new Promise((resolve) => setTimeout(resolve, 1000 * 2 ** attempt));
      }
    }
  };
  const flush = async () => {
    const rows = rowsBuffer;
    const marks = marksBuffer;
    rowsBuffer = [];
    marksBuffer = [];
    for (let i = 0; i < rows.length; i += BATCH) {
      await save(() => db.from("intranet_crm_messages").upsert(rows.slice(i, i + BATCH), { onConflict: "client_id,message_id" }));
    }
    if (marks.length) await save(() => db.from("intranet_crm_talks").upsert(marks, { onConflict: "client_id,talk_id" }));
  };

  // Una conversación: sus mensajes nuevos (o ninguno si Kommo no deja leerla).
  const readTalk = async (talk: PendingTalk) => {
    const known = talk.synced_at ? Date.parse(talk.synced_at) - OVERLAP_MS : undefined;
    const read = await readKommoTalkMessages(creds, talk.talk_id, 4, known).catch((e) => {
      // Sin permisos sobre esa conversación (en Arteplac, leads que ya no existen):
      // se marca como leída hasta su próximo mensaje y se sigue.
      if (e instanceof KommoTalkForbidden) return null;
      throw e;
    });
    if (!read) {
      forbidden++;
      marksBuffer.push({ client_id: clientId, talk_id: talk.talk_id, synced_at: talk.last_at });
    } else {
      const newest = read.messages.reduce((max, m) => Math.max(max, Date.parse(m.at)), Date.parse(talk.last_at));
      rowsBuffer.push(...read.messages.map((m) => toRow(clientId, talk.lead_id, m)));
      marksBuffer.push({ client_id: clientId, talk_id: talk.talk_id, synced_at: new Date(newest).toISOString() });
      messages += read.messages.length;
    }
    talks++;
  };

  try {
    let batch = await nextPending();
    let total = batch.length;
    onProgress?.(0, total);

    while (batch.length) {
      // TALK_PARALLEL conversaciones a la vez: lib/kommo.ts ya espacia los pedidos
      // de la cuenta (7 por segundo), así se aprovecha el margen en vez de esperar
      // la ida y vuelta de cada una.
      for (let i = 0; i < batch.length; i += FLUSH_TALKS) {
        if (Date.now() - started > budgetMs) {
          await flush();
          return { ok: true, talks, messages, forbidden, pending: true };
        }
        const chunk = batch.slice(i, i + FLUSH_TALKS);
        let next = 0;
        await Promise.all(
          Array.from({ length: TALK_PARALLEL }, async () => {
            while (next < chunk.length) {
              const talk = chunk[next++];
              await readTalk(talk);
              onProgress?.(talks, total);
            }
          }),
        );
        await flush();
      }
      if (batch.length < PENDING_BATCH) break;
      batch = await nextPending();
      total = talks + batch.length;
    }

    // Lo de más de KEEP_DAYS, como los eventos de chat.
    const cutoff = new Date(started - KEEP_DAYS * 86_400_000).toISOString();
    // Es limpieza: si falla, se hace en la próxima corrida.
    await Promise.all([
      db.from("intranet_crm_messages").delete().eq("client_id", clientId).lt("at", cutoff),
      db.from("intranet_crm_talks").delete().eq("client_id", clientId).lt("synced_at", cutoff),
    ]).then(
      (results) => results.forEach((r) => r.error && console.error("[crm] mensajes poda", clientId, r.error.message)),
      (e) => console.error("[crm] mensajes poda", clientId, networkCause(e)),
    );

    return { ok: true, talks, messages, forbidden, pending: false };
  } catch (e) {
    // PGRST202: PostgREST no encuentra la función (falta correr el SQL).
    if (isMissingTable(e as { code?: string }) || (e as { code?: string })?.code === "PGRST202") {
      return { ok: true, talks, messages, forbidden, pending: false, skipped: "missing_table" };
    }
    if (e instanceof KommoError && /Chats API/.test(e.message)) return { ok: true, talks, messages, forbidden, pending: false, skipped: "no_access" };
    const raw = e instanceof Error ? e.message : ((e as { message?: string })?.message ?? "");
    // Un "fetch failed" suelto no dice nada: se suma el motivo (ECONNRESET, timeout…).
    const message = /fetch failed/i.test(raw) ? `${raw} (${networkCause(e)})` : raw || "No se pudieron leer los mensajes.";
    console.error("[crm] mensajes", clientId, message);
    return { ok: false, talks, messages, forbidden, pending: true, error: message };
  }
}
