-- Conversaciones de los chats del CRM (Kommo, Chats API) y su análisis con Claude.
--
-- 1. intranet_crm_messages: el TEXTO de cada mensaje (a diferencia de
--    intranet_crm_chat_events, que no lo tiene). Lo carga lib/crm-message-sync.ts
--    por conversación (talk), solo de los clientes con la Chats API activa.
-- 2. intranet_crm_talks: hasta cuándo se leyó cada conversación, para pedir a
--    Kommo solo las que tuvieron mensajes nuevos.
-- 3. intranet_crm_pending_talks(): las conversaciones con mensajes sin leer.
-- 4. intranet_conversation_criteria: el criterio de cada cliente para el
--    análisis (se edita en la solapa Conversaciones).
-- 5. intranet_conversation_analyses: los análisis guardados.
-- 6. Consumo de IA: nuevo tipo 'conversaciones'.
--
-- Todo es del equipo: la cuenta del cliente no tiene políticas (no lo ve). Se
-- suman a las políticas restrictivas de clientes asignados
-- (2026-10-20-clientes-asignados.sql). Lo de más de 90 días se borra en el sync,
-- igual que los eventos de chat.
--
-- Correr en Supabase → SQL Editor (proyecto compartido; solo crea objetos con el
-- prefijo intranet_).

-- ---------- 1. Mensajes ----------

create table if not exists public.intranet_crm_messages (
  client_id   uuid not null references public.intranet_clients(id) on delete cascade,
  -- Id del mensaje en Kommo (uuid): el sync puede volver a leer una conversación.
  message_id  text not null,
  talk_id     bigint not null,
  -- Lead del chat (id del CRM); null si es de un contacto sin lead.
  lead_id     text,
  -- true = lo escribió el cliente; false = salió de la empresa.
  incoming    boolean not null,
  -- text, picture, voice, audio, video, file, sticker, location…
  kind        text not null default 'text',
  -- Como lo informa Kommo: el contacto, un usuario, "WhatsApp Business" (bot)…
  author      text,
  author_type text,
  text        text not null default '',
  -- { type, link, name } si trae un adjunto.
  attachment  jsonb,
  at          timestamptz not null,
  primary key (client_id, message_id)
);

create index if not exists intranet_crm_messages_client_at_idx
  on public.intranet_crm_messages (client_id, at desc);
create index if not exists intranet_crm_messages_client_talk_idx
  on public.intranet_crm_messages (client_id, talk_id, at);

alter table public.intranet_crm_messages enable row level security;

drop policy if exists "intranet_crm_messages_select" on public.intranet_crm_messages;
create policy "intranet_crm_messages_select"
  on public.intranet_crm_messages for select
  using (exists (select 1 from public.intranet_profiles p where p.id = auth.uid() and p.active));

-- ---------- 2. Conversaciones leídas ----------

create table if not exists public.intranet_crm_talks (
  client_id  uuid not null references public.intranet_clients(id) on delete cascade,
  talk_id    bigint not null,
  -- Último mensaje ya leído de Kommo. Hay mensajes nuevos si algún evento de
  -- chat de ese talk es posterior.
  synced_at  timestamptz not null,
  primary key (client_id, talk_id)
);

alter table public.intranet_crm_talks enable row level security;
-- Sin políticas: solo la usa el sync, con service_role.

-- ---------- 3. Conversaciones con mensajes sin leer ----------

-- Las de más actividad reciente primero. Solo la llama el sync (service_role).
create or replace function public.intranet_crm_pending_talks(
  p_client uuid,
  p_from timestamptz,
  p_to timestamptz,
  p_limit integer
)
returns table (talk_id bigint, lead_id text, last_at timestamptz, synced_at timestamptz)
language sql
stable
set search_path = public
as $$
  select e.talk_id, max(e.lead_id), max(e.at), t.synced_at
  from public.intranet_crm_chat_events e
  left join public.intranet_crm_talks t on t.client_id = e.client_id and t.talk_id = e.talk_id
  where e.client_id = p_client and e.at >= p_from and e.at <= p_to
  group by e.talk_id, t.synced_at
  having t.synced_at is null or max(e.at) > t.synced_at
  order by max(e.at) desc
  limit p_limit
$$;

revoke all on function public.intranet_crm_pending_talks(uuid, timestamptz, timestamptz, integer) from public, anon, authenticated;
grant execute on function public.intranet_crm_pending_talks(uuid, timestamptz, timestamptz, integer) to service_role;

-- ---------- 4. Criterio por cliente ----------

create table if not exists public.intranet_conversation_criteria (
  client_id   uuid primary key references public.intranet_clients(id) on delete cascade,
  text        text not null default '',
  updated_by  uuid references auth.users(id) on delete set null,
  updated_at  timestamptz not null default now()
);

alter table public.intranet_conversation_criteria enable row level security;

-- Equipo con el área CRM (o admin), que es quien ve la solapa.
drop policy if exists "intranet_conversation_criteria_team" on public.intranet_conversation_criteria;
create policy "intranet_conversation_criteria_team"
  on public.intranet_conversation_criteria for all
  using (
    exists (
      select 1 from public.intranet_profiles p
      where p.id = auth.uid() and p.active
        and (p.role = 'admin' or coalesce((p.areas ->> 'crm')::boolean, false))
    )
  )
  with check (
    exists (
      select 1 from public.intranet_profiles p
      where p.id = auth.uid() and p.active
        and (p.role = 'admin' or coalesce((p.areas ->> 'crm')::boolean, false))
    )
  );

-- ---------- 5. Análisis guardados ----------

create table if not exists public.intranet_conversation_analyses (
  id             uuid primary key default gen_random_uuid(),
  client_id      uuid not null references public.intranet_clients(id) on delete cascade,
  since          date not null,
  until          date not null,
  -- "noviembre de 2026", "del 3 al 17 de noviembre"…
  period_label   text not null,
  -- Filtros de la solapa al analizar ({ owner, query, waiting }); {} = todo el período.
  filters        jsonb not null default '{}'::jsonb,
  -- El foco de esta corrida y el criterio del cliente tal como estaban.
  focus          text not null default '',
  criterion      text not null default '',
  -- Conversaciones que cumplían el filtro y cuántas se leyeron.
  conversations  integer not null,
  analyzed       integer not null,
  messages       integer not null,
  -- El informe de Claude (lib/conversation-analysis.ts, ConversationReport).
  result         jsonb not null,
  model          text,
  created_by     uuid references auth.users(id) on delete set null,
  created_at     timestamptz not null default now()
);

create index if not exists intranet_conversation_analyses_client_idx
  on public.intranet_conversation_analyses (client_id, created_at desc);

alter table public.intranet_conversation_analyses enable row level security;

drop policy if exists "intranet_conversation_analyses_team" on public.intranet_conversation_analyses;
create policy "intranet_conversation_analyses_team"
  on public.intranet_conversation_analyses for all
  using (
    exists (
      select 1 from public.intranet_profiles p
      where p.id = auth.uid() and p.active
        and (p.role = 'admin' or coalesce((p.areas ->> 'crm')::boolean, false))
    )
  )
  with check (
    exists (
      select 1 from public.intranet_profiles p
      where p.id = auth.uid() and p.active
        and (p.role = 'admin' or coalesce((p.areas ->> 'crm')::boolean, false))
    )
  );

-- ---------- Clientes asignados (restrictiva, como el resto) ----------

do $$
declare
  t text;
begin
  foreach t in array array[
    'intranet_crm_messages',
    'intranet_crm_talks',
    'intranet_conversation_criteria',
    'intranet_conversation_analyses'
  ] loop
    execute format('drop policy if exists %I on public.%I', t || '_assigned', t);
    execute format(
      'create policy %I on public.%I as restrictive for all to authenticated
         using (client_id = any((select public.intranet_visible_client_ids())::uuid[]))
         with check (client_id = any((select public.intranet_visible_client_ids())::uuid[]))',
      t || '_assigned', t
    );
  end loop;
end;
$$;

-- ---------- 6. Consumo de IA ----------

alter table public.intranet_agent_usage
  drop constraint if exists intranet_agent_usage_kind_check;
alter table public.intranet_agent_usage
  add constraint intranet_agent_usage_kind_check
  check (kind in ('agente', 'reporte', 'analisis', 'marca', 'cerebro', 'conversaciones'));

notify pgrst, 'reload schema';
