-- Detalle de las cotizaciones pendientes de la planilla (ni confirmadas ni
-- rechazadas), para "Ver pendientes" de la Vista general del equipo: de quién es,
-- qué anotó el vendedor y qué lead del CRM le corresponde.
--
-- Va aparte de intranet_crm_quotes porque esa la lee también la cuenta del cliente,
-- y las notas de los vendedores son internas: esta tabla no tiene política para
-- cuentas de clientes. El teléfono no se guarda (solo se usa para cruzar).
--
-- Correr después de 2026-12-22-cotizaciones-planilla.sql, en Supabase → SQL Editor,
-- el archivo entero. Se puede volver a correr. Solo toca objetos intranet_.

create table if not exists public.intranet_crm_quote_details (
  client_id        uuid not null references public.intranet_clients(id) on delete cascade,
  -- El quote de intranet_crm_quotes.
  quote            text not null,
  customer         text,
  -- Columna "Respuesta del Cliente" de la planilla.
  note             text,
  -- Lead del CRM (external_id de intranet_leads); null si no se encontró.
  lead_external_id text,
  primary key (client_id, quote)
);

alter table public.intranet_crm_quote_details enable row level security;

-- Lectura: solo el equipo con el área CRM (o admin). Escribe el sync con service_role.
drop policy if exists "intranet_crm_quote_details_team" on public.intranet_crm_quote_details;
create policy "intranet_crm_quote_details_team"
  on public.intranet_crm_quote_details for select to authenticated
  using (
    exists (
      select 1 from public.intranet_profiles p
      where p.id = auth.uid() and p.active
        and (p.role = 'admin' or coalesce((p.areas ->> 'crm')::boolean, false))
    )
  );

-- Solo los clientes asignados (docs/sql/2026-10-20-clientes-asignados.sql).
drop policy if exists "intranet_crm_quote_details_assigned" on public.intranet_crm_quote_details;
create policy "intranet_crm_quote_details_assigned"
  on public.intranet_crm_quote_details as restrictive for all to authenticated
  using (client_id = any((select public.intranet_visible_client_ids())::uuid[]))
  with check (client_id = any((select public.intranet_visible_client_ids())::uuid[]));

notify pgrst, 'reload schema';
