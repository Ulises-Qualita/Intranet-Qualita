-- Biblioteca de skills del equipo (/skills, entrada "Skills" de la sidebar): cada
-- skill es un archivo (.md, .zip o .skill) cargado en un área. Ver .claude/rules/skills.md.
--
-- 1. intranet_skills: una fila por skill; version sube de a uno al actualizar el archivo.
-- 2. Bucket privado intranet-skills (20 MB por archivo), objetos <area>/<uuid>.
--
-- RLS activada sin políticas: la intranet la lee y escribe con service_role después
-- de validar la sesión del equipo (perfil activo). Las cuentas de clientes no llegan.
--
-- Correr en Supabase → SQL Editor, el archivo entero (proyecto compartido: solo
-- crea objetos con el prefijo intranet_ / intranet-).

create table if not exists public.intranet_skills (
  id           uuid primary key default gen_random_uuid(),
  area         text not null,
  name         text not null,
  description  text,
  file_name    text not null,
  file_path    text not null,
  size         bigint not null,
  version      integer not null default 1,
  created_by   uuid references auth.users(id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

-- Una skill por nombre en cada área: una versión nueva se carga con "Actualizar".
create unique index if not exists intranet_skills_area_name_idx
  on public.intranet_skills (area, lower(name));

alter table public.intranet_skills enable row level security;

insert into storage.buckets (id, name, public, file_size_limit)
values ('intranet-skills', 'intranet-skills', false, 20971520)
on conflict (id) do update set file_size_limit = excluded.file_size_limit;

notify pgrst, 'reload schema';
