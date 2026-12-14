-- Solapas Tiempos de respuesta, Ciclo de venta y Conversaciones para la cuenta
-- del cliente (pedido 2026-12-14: "deben poder activarse para el cliente").
-- Leen el historial de chats y de etapas del CRM, que hasta ahora solo veía el
-- equipo. La cuenta del cliente lee solo las filas de su empresa (como
-- intranet_leads, docs/sql/2026-09-25-cuentas-clientes.sql). Las solapas arrancan
-- apagadas para el cliente: el equipo las prende en "Editar cliente" → Solapas.
-- SEO no necesita nada: sale en vivo de Search Console.

drop policy if exists "intranet_crm_chat_events_client_user" on public.intranet_crm_chat_events;
create policy "intranet_crm_chat_events_client_user"
  on public.intranet_crm_chat_events for select to authenticated
  using (client_id = public.intranet_my_client_id());

drop policy if exists "intranet_crm_stage_events_client_user" on public.intranet_crm_stage_events;
create policy "intranet_crm_stage_events_client_user"
  on public.intranet_crm_stage_events for select to authenticated
  using (client_id = public.intranet_my_client_id());

notify pgrst, 'reload schema';
