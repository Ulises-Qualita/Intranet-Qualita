-- El perfil del equipo se crea solo para altas con Google (2026-12-09, revisión
-- de seguridad).
--
-- Auth tiene habilitado el registro con mail y contraseña (lo usan las cuentas de
-- clientes), y cualquiera puede llamarlo con la anon key, que es pública. El
-- trigger le creaba un perfil activo, con todas las áreas menos admin, a
-- cualquier registro con un mail @qualita.studio, aunque nadie fuera dueño de
-- ese mail. Ahora exige además que el alta venga de Google. La app hace el mismo
-- chequeo (isStaffClaims en lib/auth-shared.ts, en proxy.ts, getSession y
-- /auth/callback), así que esto es la segunda barrera.
--
-- addMember (/admin) crea el usuario con service_role y hace su propio upsert
-- del perfil: no depende del trigger.
--
-- Correr en Supabase → SQL Editor. Solo reemplaza la función propia de la
-- intranet (sufijo _intranet); el trigger existente la sigue llamando.

create or replace function public.handle_new_user_intranet()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if lower(coalesce(new.email, '')) like '%@qualita.studio'
     and coalesce(new.raw_app_meta_data ->> 'provider', '') = 'google' then
    insert into public.intranet_profiles (id, email, full_name, role, areas, active)
    values (
      new.id,
      new.email,
      coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name'),
      'member',
      '{"inicio": true, "equipo": true, "clientes": true, "meta": true, "crm": true, "tareas": true}'::jsonb,
      true
    )
    on conflict (id) do nothing;
  end if;
  return new;
end;
$$;

-- Control: cuentas @qualita.studio que no entraron nunca con Google (no debería
-- haber ninguna; el 2026-12-09 no había).
--
-- select u.email, u.created_at, u.raw_app_meta_data
--   from auth.users u
--  where lower(u.email) like '%@qualita.studio'
--    and not (u.raw_app_meta_data -> 'providers') ? 'google';
