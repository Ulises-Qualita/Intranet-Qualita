-- Cotizaciones de la planilla de ventas del cliente (lib/sales-sheet.ts), para la
-- Vista general: cuántas se hicieron en el período y por cuánto.
--
-- Una fila por cotización de la pestaña "Cotizaciones", confirmada o no. Las
-- escribe el sync del CRM junto con las ventas. No se guarda el nombre del cliente
-- ni las respuestas: solo lo que hace falta para las métricas.
--
-- Correr en Supabase → SQL Editor, el archivo entero (proyecto compartido: solo
-- crea objetos con el prefijo intranet_). Se puede volver a correr.

create table if not exists public.intranet_crm_quotes (
  client_id    uuid not null references public.intranet_clients(id) on delete cascade,
  -- Número de cotización de la planilla ("5180"); "fila-N" si no lo tiene.
  quote        text not null,
  quoted_on    date not null,
  -- 'confirmed' (Confirmado = Sí), 'rejected' (Rechazado) u 'open' (lo demás).
  status       text not null check (status in ('confirmed', 'rejected', 'open')),
  -- Precio estimado inicial; una cotización puede tener una parte en cada moneda.
  amount_ars   numeric,
  amount_usd   numeric,
  -- Número de proyecto si se confirmó: el project de intranet_crm_sales.
  project      text,
  -- Tipo de mueble, vendedor y vía de contacto, como los cargan en la planilla.
  kind         text,
  seller       text,
  channel      text,
  primary key (client_id, quote)
);

create index if not exists intranet_crm_quotes_client_date_idx
  on public.intranet_crm_quotes (client_id, quoted_on desc);

alter table public.intranet_crm_quotes enable row level security;

-- Lectura: igual que intranet_crm_sales. La escritura la hace el sync con service_role.
drop policy if exists "intranet_crm_quotes_team" on public.intranet_crm_quotes;
create policy "intranet_crm_quotes_team"
  on public.intranet_crm_quotes for select to authenticated
  using (
    exists (
      select 1 from public.intranet_profiles p
      where p.id = auth.uid() and p.active
        and (p.role = 'admin' or coalesce((p.areas ->> 'crm')::boolean, false))
    )
  );

drop policy if exists "intranet_crm_quotes_client_user" on public.intranet_crm_quotes;
create policy "intranet_crm_quotes_client_user"
  on public.intranet_crm_quotes for select to authenticated
  using (client_id = public.intranet_my_client_id());

-- Solo los clientes asignados (docs/sql/2026-10-20-clientes-asignados.sql).
drop policy if exists "intranet_crm_quotes_assigned" on public.intranet_crm_quotes;
create policy "intranet_crm_quotes_assigned"
  on public.intranet_crm_quotes as restrictive for all to authenticated
  using (client_id = any((select public.intranet_visible_client_ids())::uuid[]))
  with check (client_id = any((select public.intranet_visible_client_ids())::uuid[]));

notify pgrst, 'reload schema';
