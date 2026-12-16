-- Habilita los proveedores 'ga4' y 'gtm' en las tablas de integraciones
-- (solapas GA4 y GTM de Tracking, pedido 2026-12-16).
--
-- Cada cliente se vincula a su propiedad de Google Analytics 4 (provider 'ga4',
-- account_ref = 'properties/123456789') y a su contenedor de Google Tag Manager
-- (provider 'gtm', account_ref = 'accounts/111/containers/222'), elegidos de la
-- lista en la pantalla "Conectar" de cada solapa. Las dos tablas tienen un CHECK
-- sobre `provider`: sin esto, vincular falla con 23514 (check_violation).
--
-- Misma lista que 2026-11-27-search-console-provider.sql más 'ga4' y 'gtm'. Debe
-- coincidir con INTEGRATIONS en lib/integrations.ts.
--
-- Correr en Supabase → SQL Editor.

do $$
declare
  tabla text;
  restriccion text;
begin
  foreach tabla in array array['intranet_client_integrations', 'intranet_integration_secrets'] loop
    for restriccion in
      select con.conname
      from pg_constraint con
      join pg_class rel on rel.oid = con.conrelid
      join pg_namespace ns on ns.oid = rel.relnamespace
      where ns.nspname = 'public'
        and rel.relname = tabla
        and con.contype = 'c'
        and pg_get_constraintdef(con.oid) ilike '%provider%'
    loop
      execute format('alter table public.%I drop constraint %I', tabla, restriccion);
    end loop;

    execute format(
      'alter table public.%I add constraint %I check (provider in (''meta'', ''google_ads'', ''notion'', ''crm'', ''clarity'', ''drive'', ''seranking'', ''search_console'', ''whatsapp'', ''ga4'', ''gtm''))',
      tabla,
      tabla || '_provider_check'
    );
  end loop;
end $$;

-- Refrescar el schema cache de PostgREST.
notify pgrst, 'reload schema';
