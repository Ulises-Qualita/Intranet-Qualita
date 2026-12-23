-- Plan de acción de IT (/it): el tablero manual del desarrollo de la propia
-- intranet. No se relaciona con los clientes ni con Notion. Ver .claude/rules/it.md.
--
-- Una fila por tarjeta. Los pasos van en la misma fila (jsonb), en orden:
-- [{ "id": "…", "text": "…", "done": false }]. Los valores de status y priority
-- son los de lib/tasks.ts (todo | doing | blocked | done).
--
-- RLS: leen y escriben solo los administradores activos. La intranet usa la sesión
-- de la persona, no service_role. intranet_is_active() viene de 2026-09-18-foro.sql.
--
-- Correr en Supabase → SQL Editor, el archivo entero (proyecto compartido: solo
-- crea objetos con el prefijo intranet_).

create table if not exists public.intranet_it_plan (
  id           uuid primary key default gen_random_uuid(),
  title        text not null check (char_length(title) between 1 and 160),
  description  text check (char_length(description) <= 4000),
  status       text not null default 'todo' check (status in ('todo', 'doing', 'blocked', 'done')),
  priority     text not null default 'media' check (priority in ('alta', 'media', 'baja')),
  assignee_id  uuid references public.intranet_profiles(id) on delete set null,
  due_date     date,
  steps        jsonb not null default '[]'::jsonb check (jsonb_typeof(steps) = 'array'),
  created_by   uuid references auth.users(id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

alter table public.intranet_it_plan enable row level security;

drop policy if exists "intranet_it_plan_admin" on public.intranet_it_plan;
create policy "intranet_it_plan_admin"
  on public.intranet_it_plan for all to authenticated
  using ((select public.intranet_is_admin()) and (select public.intranet_is_active()))
  with check ((select public.intranet_is_admin()) and (select public.intranet_is_active()));

notify pgrst, 'reload schema';
