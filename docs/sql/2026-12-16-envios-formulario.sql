-- Envíos del formulario web de un cliente, que manda n8n (pedido 2026-12-16).
--
-- 1. intranet_form_submissions: un envío por fila, con los parámetros de campaña
--    de la URL y el lead del CRM que n8n completó (null = no lo encontró: la
--    persona no mandó el WhatsApp). Sin nombre, teléfono ni mail. Lo escribe
--    POST /api/webhooks/formulario con service_role; el equipo lo lee.
--    Lo usan la columna "No envió WhatsApp" de "Leads por anuncio y etapa"
--    (solapa META) y el sync del CRM, que corrige el anuncio del lead por el id
--    del conjunto (utm_term): Meta completa {{ad.name}} con el nombre que tenía
--    el anuncio al duplicarse, el id del conjunto no cambia.
-- 2. intranet_meta_ads.adset_external_id: el conjunto de cada anuncio, para ese
--    cruce. Lo carga el sync de Meta.
--
-- Correr en Supabase → SQL Editor (proyecto compartido; solo crea objetos con el
-- prefijo intranet_).

-- ---------- 1. Envíos del formulario ----------

create table if not exists public.intranet_form_submissions (
  client_id    uuid not null references public.intranet_clients(id) on delete cascade,
  -- Id del envío que manda n8n (eventId del formulario): una re-ejecución del
  -- mismo envío lo actualiza en vez de duplicarlo.
  ref          text not null,
  submitted_at timestamptz not null,
  showroom     text,
  utm_source   text,
  utm_medium   text,
  utm_campaign text,
  -- Nombre del conjunto ({{adset.name}}).
  utm_content  text,
  -- Id del conjunto en los anuncios de Meta (o la palabra clave en Google).
  utm_term     text,
  ad_name      text,
  -- Ruta de la página, sin la query.
  page_path    text,
  -- Lead del CRM que se completó; null si n8n no lo encontró.
  crm_lead_id  text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  primary key (client_id, ref)
);

create index if not exists intranet_form_submissions_client_at_idx
  on public.intranet_form_submissions (client_id, submitted_at desc);

alter table public.intranet_form_submissions enable row level security;

-- Solo el equipo. Las escrituras van con service_role (sin política).
drop policy if exists "intranet_form_submissions_select" on public.intranet_form_submissions;
create policy "intranet_form_submissions_select"
  on public.intranet_form_submissions for select
  using (exists (select 1 from public.intranet_profiles p where p.id = auth.uid() and p.active));

-- Clientes asignados (restrictiva, como el resto: 2026-10-20-clientes-asignados.sql).
drop policy if exists "intranet_form_submissions_assigned" on public.intranet_form_submissions;
create policy "intranet_form_submissions_assigned"
  on public.intranet_form_submissions as restrictive for all to authenticated
  using (client_id = any((select public.intranet_visible_client_ids())::uuid[]))
  with check (client_id = any((select public.intranet_visible_client_ids())::uuid[]));

-- ---------- 2. Conjunto de cada anuncio de Meta ----------

alter table public.intranet_meta_ads add column if not exists adset_external_id text;

create index if not exists intranet_meta_ads_client_adset_idx
  on public.intranet_meta_ads (client_id, adset_external_id);

notify pgrst, 'reload schema';
