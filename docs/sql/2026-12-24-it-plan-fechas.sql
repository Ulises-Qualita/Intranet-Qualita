-- Plan de acción de IT (/it): fechas para el Gantt, hitos y el estado "En prueba".
-- Ver .claude/rules/it.md. Va después de 2026-12-23-it-plan.sql, que crea la tabla.
--
-- Solo agrega: ninguna fila se borra ni cambia. `due_date` sigue siendo la misma
-- columna; la pantalla ahora la muestra como "Entrega".
--   start_date  inicio
--   end_date    fin previsto (de ahí a la entrega es margen o prueba)
--   milestones  hitos: [{ "id": "…", "name": "…", "date": "2026-12-30", "done": false }]
--   status      suma 'testing' (En prueba)
--
-- Correr en Supabase → SQL Editor, el archivo entero. Se puede volver a correr.

begin;

alter table public.intranet_it_plan
  add column if not exists start_date date,
  add column if not exists end_date   date,
  add column if not exists milestones jsonb not null default '[]'::jsonb;

alter table public.intranet_it_plan drop constraint if exists intranet_it_plan_status_check;
alter table public.intranet_it_plan add constraint intranet_it_plan_status_check
  check (status in ('todo', 'doing', 'testing', 'blocked', 'done'));

alter table public.intranet_it_plan drop constraint if exists intranet_it_plan_milestones_check;
alter table public.intranet_it_plan add constraint intranet_it_plan_milestones_check
  check (jsonb_typeof(milestones) = 'array');

-- Inicio <= fin previsto <= entrega. Una fecha vacía no se compara (null pasa).
alter table public.intranet_it_plan drop constraint if exists intranet_it_plan_dates_check;
alter table public.intranet_it_plan add constraint intranet_it_plan_dates_check
  check (start_date <= end_date and end_date <= due_date and start_date <= due_date);

-- La RLS no cambia: todo el equipo activo. Se repite por si acá quedó la política
-- de la primera versión, que era solo para administradores.
alter table public.intranet_it_plan enable row level security;
drop policy if exists "intranet_it_plan_admin" on public.intranet_it_plan;
drop policy if exists "intranet_it_plan_team" on public.intranet_it_plan;
create policy "intranet_it_plan_team"
  on public.intranet_it_plan for all to authenticated
  using ((select public.intranet_is_active()))
  with check ((select public.intranet_is_active()));

commit;

notify pgrst, 'reload schema';
