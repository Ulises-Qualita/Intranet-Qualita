-- Esbirrillos: las conexiones pasan a ser del cliente (pedido 2026-12-18: "que
-- las conexiones sean sí o sí por cliente") y las usan los esbirros que se
-- marquen (columna esbirros), en vez de una conexión por esbirro.
-- Todas hablan MCP: kind dice qué herramienta es ('wordpress' = el MCP Adapter
-- del sitio, 'mcp' = MCP personalizado). Con usuario, la credencial va como
-- Basic (contraseña de aplicación de WordPress); sin usuario, como Bearer.
--
-- Correr después de docs/sql/2026-12-18-esbirrillos.sql, en Supabase → SQL
-- Editor, el archivo entero. Se puede correr más de una vez.

alter table public.intranet_esbirro_connections
  add column if not exists esbirros text[] not null default '{}';

do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'intranet_esbirro_connections' and column_name = 'esbirro'
  ) then
    update public.intranet_esbirro_connections
      set esbirros = array[esbirro]
      where cardinality(esbirros) = 0 and esbirro is not null;
  end if;
end $$;

drop index if exists public.intranet_esbirro_connections_wp_idx;
drop index if exists public.intranet_esbirro_connections_idx;
alter table public.intranet_esbirro_connections drop column if exists esbirro;

create index if not exists intranet_esbirro_connections_client_idx
  on public.intranet_esbirro_connections (client_id, created_at);

-- Los WordPress que se habían cargado por la API REST pasan al MCP Adapter: la
-- misma contraseña de aplicación sirve. Quedan sin probar hasta el próximo "Probar".
update public.intranet_esbirro_connections
  set url = rtrim(url, '/') || '/wp-json/mcp/mcp-adapter-default-server',
      info = '{}'::jsonb,
      checked_at = null,
      check_error = null
  where kind = 'wordpress' and url not like '%/wp-json/%' and url not like '%rest_route=%';
