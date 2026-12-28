-- Esbirrillos: conexiones por inicio de sesión (pedido 2026-12-28), además de
-- token y usuario/contraseña. Empieza con Notion y Metricool.
--
-- oauth_enc: accesos y datos para renovarlos, cifrados (AES-256-GCM, como
-- secret_enc). oauth_refreshing_at: turno para renovar, porque el permiso de
-- renovación suele servir una sola vez y dos llamadas juntas lo romperían.
-- La tabla sigue sin políticas: solo la usa el server.
--
-- Correr en Supabase → SQL Editor, el archivo entero. Se puede correr más de una vez.

alter table public.intranet_esbirro_connections
  add column if not exists oauth_enc text,
  add column if not exists oauth_refreshing_at timestamptz;

notify pgrst, 'reload schema';
