-- Esbirrillos: más herramientas en Conexiones (pedido 2026-12-28): Fireflies, Klaviyo,
-- Mailchimp, Framer, Miro y Slack.
--
-- Qué herramientas valen lo decide el catálogo de la intranet (lib/esbirros-shared.ts,
-- lo valida el server al guardar). Acá queda solo la forma del nombre, así sumar otra
-- más adelante no necesita SQL.
--
-- Correr en Supabase → SQL Editor, el archivo entero. Se puede correr más de una vez.

alter table public.intranet_esbirro_connections
  drop constraint if exists intranet_esbirro_connections_kind_check;

alter table public.intranet_esbirro_connections
  add constraint intranet_esbirro_connections_kind_check
  check (kind ~ '^[a-z0-9_]{2,30}$');

notify pgrst, 'reload schema';
