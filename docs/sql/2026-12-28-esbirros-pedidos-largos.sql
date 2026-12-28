-- Esbirrillos: pedidos que tardan más que el tope de una llamada (5 minutos).
-- Lo que lleva hecho queda en la charla y sigue solo en otra pasada. Es texto y no
-- jsonb a propósito: jsonb reordena las claves (lib/esbirros/pending.ts).
--
-- Correr en Supabase → SQL Editor. Se puede correr más de una vez.

alter table public.intranet_esbirro_threads
  add column if not exists pending text;

notify pgrst, 'reload schema';
