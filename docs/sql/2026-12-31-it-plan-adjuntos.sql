-- Plan de acción de IT (/it): links y archivos adjuntos de cada ticket.
-- Ver .claude/rules/it.md. Va después de 2026-12-24-it-plan-fechas.sql.
--
-- 1. Dos columnas nuevas; ninguna fila se borra ni cambia:
--      links  [{ "id": "…", "url": "https://…" }]
--      files  [{ "id": "…", "name": "informe.pdf", "size": 12345 }]
-- 2. Bucket privado intranet-it-files (20 MB por archivo); cada objeto se llama como
--    el id del archivo. Sin políticas: se sube y se baja con URLs firmadas que da el
--    server después de validar que la persona es del equipo (perfil activo).
--
-- Correr en Supabase → SQL Editor, el archivo entero. Se puede volver a correr.

begin;

alter table public.intranet_it_plan
  add column if not exists links jsonb not null default '[]'::jsonb,
  add column if not exists files jsonb not null default '[]'::jsonb;

alter table public.intranet_it_plan drop constraint if exists intranet_it_plan_attachments_check;
alter table public.intranet_it_plan add constraint intranet_it_plan_attachments_check
  check (jsonb_typeof(links) = 'array' and jsonb_typeof(files) = 'array');

insert into storage.buckets (id, name, public, file_size_limit)
values ('intranet-it-files', 'intranet-it-files', false, 20971520)
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit;

commit;

notify pgrst, 'reload schema';
