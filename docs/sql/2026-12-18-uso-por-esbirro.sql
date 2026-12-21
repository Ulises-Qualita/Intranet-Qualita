-- Gastos de IA por esbirro (pedido 2026-12-18: "¿ya podemos ver cuánto gastó
-- cada esbirro?"). intranet_agent_usage guarda qué esbirro respondió cada pedido
-- (solo en las filas con kind = 'esbirro'). Las anteriores quedan sin esbirro y
-- en Administración → Gastos figuran como "Sin identificar".
--
-- Correr en Supabase → SQL Editor. Se puede correr más de una vez.

alter table public.intranet_agent_usage
  add column if not exists esbirro text;

notify pgrst, 'reload schema';
