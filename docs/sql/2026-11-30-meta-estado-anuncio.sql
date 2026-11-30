-- Estado actual de cada anuncio de Meta (activo, pausado, archivado, borrado…),
-- para la pill de las tablas de anuncios y los videos. Va acá (una fila por anuncio,
-- pisada en cada sync) y no en intranet_meta_ads, que tiene una fila por día con
-- entrega y deja el estado congelado en el último día.
--
-- Correr en Supabase → SQL Editor. Hasta que se corra, la app sigue mostrando
-- Activo / Pausado como antes. Valores: lib/ad-status.ts.

alter table public.intranet_meta_creatives
  add column if not exists delivery_status text;

notify pgrst, 'reload schema';
