-- Esbirrillos con lógica (pedido 2026-12-18): un agente por área (cerebro) que
-- trabaja sobre un cliente, con memoria, conexiones propias (WordPress, MCP) y
-- aprobación humana de lo que escribe afuera. Ver .claude/rules/esbirrillos.md.
--
-- 1. intranet_esbirro_threads / _messages: charlas de cada persona con un
--    esbirro sobre un cliente (solo el texto de cada turno, como el agente).
-- 2. intranet_esbirro_memories: la memoria del esbirro por cliente (archivos de
--    la memory tool de Claude). La comparte todo el equipo que ve ese cliente.
-- 3. intranet_esbirro_connections: a qué está conectado cada esbirro en cada
--    cliente (WordPress por REST, servidor MCP). El secreto va cifrado.
-- 4. intranet_esbirro_actions: cambios que un esbirro quiere hacer afuera,
--    pendientes hasta que una persona los aprueba.
-- 5. 'esbirro' en el check de intranet_agent_usage.kind.
--
-- Memorias, conexiones y acciones: RLS activada sin políticas. La intranet las
-- lee y escribe con service_role después de validar que el usuario ve el cliente.
--
-- Correr en Supabase → SQL Editor, el archivo entero (proyecto compartido: solo
-- crea objetos con el prefijo intranet_).

-- 1. Charlas ---------------------------------------------------------------

create table if not exists public.intranet_esbirro_threads (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users(id) on delete cascade,
  esbirro     text not null,
  client_id   uuid not null references public.intranet_clients(id) on delete cascade,
  title       text not null default 'Nueva charla',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index if not exists intranet_esbirro_threads_user_idx
  on public.intranet_esbirro_threads (user_id, esbirro, client_id, updated_at desc);

create table if not exists public.intranet_esbirro_messages (
  id          uuid primary key default gen_random_uuid(),
  thread_id   uuid not null references public.intranet_esbirro_threads(id) on delete cascade,
  role        text not null check (role in ('user', 'assistant')),
  content     text not null,
  tools       jsonb not null default '[]'::jsonb,
  created_at  timestamptz not null default now()
);

create index if not exists intranet_esbirro_messages_thread_idx
  on public.intranet_esbirro_messages (thread_id, created_at);

alter table public.intranet_esbirro_threads enable row level security;
alter table public.intranet_esbirro_messages enable row level security;

drop policy if exists "intranet_esbirro_threads_own" on public.intranet_esbirro_threads;
create policy "intranet_esbirro_threads_own"
  on public.intranet_esbirro_threads for all
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- Además, solo sobre clientes visibles (misma regla que el resto de las tablas
-- con client_id, docs/sql/2026-10-20-clientes-asignados.sql).
drop policy if exists "intranet_esbirro_threads_visible" on public.intranet_esbirro_threads;
create policy "intranet_esbirro_threads_visible"
  on public.intranet_esbirro_threads as restrictive for all
  using (client_id = any((select public.intranet_visible_client_ids())::uuid[]))
  with check (client_id = any((select public.intranet_visible_client_ids())::uuid[]));

drop policy if exists "intranet_esbirro_messages_own" on public.intranet_esbirro_messages;
create policy "intranet_esbirro_messages_own"
  on public.intranet_esbirro_messages for all
  using (exists (select 1 from public.intranet_esbirro_threads t where t.id = thread_id and t.user_id = auth.uid()))
  with check (exists (select 1 from public.intranet_esbirro_threads t where t.id = thread_id and t.user_id = auth.uid()));

-- 2. Memoria -----------------------------------------------------------------

create table if not exists public.intranet_esbirro_memories (
  id          uuid primary key default gen_random_uuid(),
  esbirro     text not null,
  client_id   uuid not null references public.intranet_clients(id) on delete cascade,
  -- Ruta dentro de /memories, como la escribe Claude (p. ej. /memories/sitio.md).
  path        text not null,
  content     text not null default '',
  updated_by  uuid references auth.users(id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (esbirro, client_id, path)
);

alter table public.intranet_esbirro_memories enable row level security;

-- 3. Conexiones ---------------------------------------------------------------

create table if not exists public.intranet_esbirro_connections (
  id           uuid primary key default gen_random_uuid(),
  esbirro      text not null,
  client_id    uuid not null references public.intranet_clients(id) on delete cascade,
  kind         text not null check (kind in ('wordpress', 'mcp')),
  name         text not null,
  url          text not null,
  username     text,
  -- Contraseña de aplicación de WordPress o token del MCP, cifrado (AES-256-GCM).
  secret_enc   text,
  -- Lo último que se supo al probarla: herramientas del MCP, usuario de WordPress.
  info         jsonb not null default '{}'::jsonb,
  checked_at   timestamptz,
  check_error  text,
  created_by   uuid references auth.users(id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create index if not exists intranet_esbirro_connections_idx
  on public.intranet_esbirro_connections (client_id, esbirro);

-- Un WordPress por esbirro y cliente (sus herramientas no llevan nombre propio).
create unique index if not exists intranet_esbirro_connections_wp_idx
  on public.intranet_esbirro_connections (esbirro, client_id) where kind = 'wordpress';

alter table public.intranet_esbirro_connections enable row level security;

-- 4. Acciones con aprobación ----------------------------------------------

create table if not exists public.intranet_esbirro_actions (
  id             uuid primary key default gen_random_uuid(),
  thread_id      uuid references public.intranet_esbirro_threads(id) on delete set null,
  connection_id  uuid references public.intranet_esbirro_connections(id) on delete cascade,
  esbirro        text not null,
  client_id      uuid not null references public.intranet_clients(id) on delete cascade,
  tool           text not null,
  -- Lo que pidió Claude y un resumen legible para quien aprueba.
  input          jsonb not null default '{}'::jsonb,
  summary        text not null,
  status         text not null default 'pendiente'
                 check (status in ('pendiente', 'rechazada', 'hecha', 'fallida')),
  result         text,
  requested_by   uuid references auth.users(id) on delete set null,
  decided_by     uuid references auth.users(id) on delete set null,
  created_at     timestamptz not null default now(),
  decided_at     timestamptz
);

create index if not exists intranet_esbirro_actions_thread_idx
  on public.intranet_esbirro_actions (thread_id, created_at);

alter table public.intranet_esbirro_actions enable row level security;

-- 5. Consumo ------------------------------------------------------------------

alter table public.intranet_agent_usage
  drop constraint if exists intranet_agent_usage_kind_check;
alter table public.intranet_agent_usage
  add constraint intranet_agent_usage_kind_check
  check (kind in ('agente', 'reporte', 'analisis', 'marca', 'cerebro', 'conversaciones', 'listening', 'esbirro'));

notify pgrst, 'reload schema';
