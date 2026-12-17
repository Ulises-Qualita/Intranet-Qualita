-- Social Listening: tasa de confusión de servicio (pedido 2026-12-17).
--
-- 1. intranet_conversation_criteria: qué servicios ofrece el cliente y cuáles no
--    (se cargan en el mismo modal del criterio, solapa Conversaciones).
-- 2. intranet_service_checks: qué entendió cada lead, según Claude. Una fila por
--    lead; guarda la conclusión y una cita corta, no la conversación.
-- 3. Consumo de IA: nuevo tipo 'listening'.
--
-- Todo es del equipo: la cuenta del cliente no tiene políticas.
-- Correr en Supabase → SQL Editor (proyecto compartido; solo toca objetos con el
-- prefijo intranet_).

-- ---------- 1. Servicios del cliente ----------

alter table public.intranet_conversation_criteria
  add column if not exists services text not null default '',
  add column if not exists not_offered text not null default '';

-- ---------- 2. Resultado por lead ----------

create table if not exists public.intranet_service_checks (
  client_id      uuid not null references public.intranet_clients(id) on delete cascade,
  -- intranet_leads.external_id (id del lead en el CRM).
  lead_id        text not null,
  verdict        text not null check (verdict in ('entendio', 'confundido', 'sin_definir', 'no_consulta', 'sin_chat')),
  -- Qué pidió, en pocas palabras ("albañilería").
  requested      text not null default '',
  -- Cita textual corta del cliente.
  evidence       text not null default '',
  -- Mensajes que se leyeron: si el lead sin definir escribe más, se vuelve a leer.
  messages       integer not null default 0,
  -- Servicios con los que se evaluó: si cambian, el resultado deja de contar.
  criterion_hash text not null,
  model          text,
  analyzed_at    timestamptz not null default now(),
  primary key (client_id, lead_id)
);

alter table public.intranet_service_checks enable row level security;

-- Equipo con el área CRM (o admin), que es quien ve la solapa.
drop policy if exists "intranet_service_checks_team" on public.intranet_service_checks;
create policy "intranet_service_checks_team"
  on public.intranet_service_checks for all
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

-- Clientes asignados (restrictiva, como el resto).
drop policy if exists "intranet_service_checks_assigned" on public.intranet_service_checks;
create policy "intranet_service_checks_assigned"
  on public.intranet_service_checks as restrictive for all to authenticated
  using (client_id = any((select public.intranet_visible_client_ids())::uuid[]))
  with check (client_id = any((select public.intranet_visible_client_ids())::uuid[]));

-- ---------- 3. Consumo de IA ----------

alter table public.intranet_agent_usage
  drop constraint if exists intranet_agent_usage_kind_check;
alter table public.intranet_agent_usage
  add constraint intranet_agent_usage_kind_check
  check (kind in ('agente', 'reporte', 'analisis', 'marca', 'cerebro', 'conversaciones', 'listening'));

notify pgrst, 'reload schema';
