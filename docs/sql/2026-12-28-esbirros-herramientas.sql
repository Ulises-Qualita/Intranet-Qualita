-- Esbirrillos: más herramientas en el catálogo de Conexiones (pedido 2026-12-28):
-- n8n, Metricool, Meta Ads, Semrush, Ahrefs y Notion, además de WordPress y MCP
-- personalizado.
--
-- Correr después de docs/sql/2026-12-18-esbirros-conexiones-por-cliente.sql, en
-- Supabase → SQL Editor, el archivo entero. Se puede correr más de una vez.

alter table public.intranet_esbirro_connections
  drop constraint if exists intranet_esbirro_connections_kind_check;

alter table public.intranet_esbirro_connections
  add constraint intranet_esbirro_connections_kind_check
  check (kind in ('wordpress', 'n8n', 'metricool', 'meta_ads', 'semrush', 'ahrefs', 'notion', 'mcp'));

-- Los n8n que se cargaron como MCP personalizado pasan a su tarjeta. No cambia nada
-- más: siguen con su token, sus esbirros y sus permisos.
update public.intranet_esbirro_connections
  set kind = 'n8n'
  where kind = 'mcp' and url like '%/mcp-server/http' and username is null and secret_enc is not null;
