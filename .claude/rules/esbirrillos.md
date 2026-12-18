---
paths:
  - "**/esbirrillos/**"
  - "lib/esbirros/**"
  - "lib/esbirros-shared.ts"
---

# Esbirrillos

- Solapa de la sidebar debajo de Reuniones (`/esbirrillos`, `area: null`: la ve
  todo el equipo; ícono `robot`; activa también en `/esbirrillos/*`). Ahí no se
  muestra la burbuja del agente (`components/agent/agent-chat.tsx`). Pedido
  2026-12-15: un chat donde cada "esbirro" es un agente por área ("Especialista
  SEO", "Especialista WEB"…) que actúa con el criterio del **Cerebro** de esa área.
- **Con lógica desde 2026-12-18** (pedido: "agentes con memoria que tengan el
  contexto y criterio de cada cerebro de área y también el contexto de cada
  cliente para pedirle tareas"; después: "que también tengan acceso a toda la
  biblioteca de skills de su área" y "que cada esbirro tenga conectadas sus
  herramientas, por ejemplo el de web al WordPress del cliente vía MCP o API, con
  una solapa donde muestre a qué está conectado y donde se pueda conectar").
  **No se usó el Claude Agent SDK**: es Claude Code como librería (proceso con
  disco y herramientas propias) y en Vercel encaja mal. Es el mismo loop del
  Agente (Messages API + tools + SSE), con otro prompt, otras tools y memoria.
- Hace falta `docs/sql/2026-12-18-esbirrillos.sql` (charlas, memoria, conexiones,
  acciones y `esbirro` en el check de consumo). Sin él, el chat anda sin guardar
  y Conexiones / Memoria lo avisan.
- Catálogo (client-safe): `lib/esbirros-shared.ts` (`ESBIRROS`: apodo, color y
  `DOES`, ahora tareas que sí puede hacer; `INTRANET_TOOLS` por área;
  `CONNECTION_KINDS`; tipos y eventos del SSE). `app/(app)/esbirrillos/esbirros.ts`
  lo reexporta. `robot.tsx`: el robot en SVG con cosas de su área.
- Server (`lib/esbirros/`):
  - `access.ts`: `esbirroScope(esbirro, clientId)` = perfil activo + esbirro válido
    + cliente que ve la persona (`getClients`, RLS). Todo lo que usa service_role
    (memoria, conexiones, acciones) pasa antes por acá.
  - `agent.ts` (`buildEsbirro`): prompt (`prompt.ts`) + tools en orden estable:
    las de `lib/agent/tools.ts` del área (`toolsFor(profile, { slug })`, cliente
    fijo y cruzado con las áreas de la persona), `leer_skill`, las de sus
    conexiones y la memory tool (`memory_20250818`).
  - Criterio en el prompt: la skill principal del cerebro (`getBrainSkill`); sin
    skill, los criterios guardados (alta primero, `criteriaBlock`); sin nada, lo dice.
  - Biblioteca (`library.ts`): al prompt va solo el índice (nombre + descripción)
    de `intranet_skills` del área; `leer_skill` baja el archivo de Storage y
    devuelve el SKILL.md (u otro archivo del zip).
  - Memoria (`memory-fs.ts` lógica pura sobre un Map, `memory.ts` Supabase): un
    juego de archivos `/memories/...` por esbirro **y cliente**, compartido por todo
    el equipo. En el chat, "Memoria" la muestra entera y deja borrar archivos
    (`/api/esbirrillos/memoria`).
  - Charlas (`threads.ts`, sesión + RLS): `intranet_esbirro_threads/_messages`, solo
    texto, últimos 20 turnos. Al entrar a un esbirro se retoma la última charla con
    ese cliente; "Nueva charla" empieza otra.
  - Ruta `POST /api/esbirrillos` (SSE: thread, tool, text, action, done, error;
    hasta 14 vueltas), `GET` la última charla con sus acciones. Modelo y esfuerzo:
    tarea `esbirro` en `/admin/modelos`; consumo `kind = 'esbirro'` (sin thread_id:
    esa columna apunta a los hilos del agente).
- Conexiones (`/esbirrillos/conexiones`, layout con solapas Esbirros / Conexiones
  como Administración; las páginas no dibujan Topbar): una tarjeta por esbirro con
  su base (skill del cerebro, cantidad de skills de la biblioteca, fuentes de la
  intranet) y sus conexiones por cliente, con filtro de cliente, Probar / Editar /
  Borrar y "Conectar". Tabla `intranet_esbirro_connections` (service_role, la
  escribe cualquiera que vea el cliente). Secreto cifrado con `lib/secret-box.ts`
  (AES-256-GCM; clave `ESBIRROS_SECRETS_KEY` o derivada de la service_role) y
  nunca vuelve al navegador. URLs: solo https públicas (`safe-url.ts`, sin IPs
  privadas ni redirecciones a otro host).
  - **WordPress** (`wordpress.ts`): REST `wp-json` con usuario + contraseña de
    aplicación, uno por esbirro y cliente. `wp_buscar`, `wp_leer` corren solos;
    `wp_editar`, `wp_crear_borrador` (siempre borrador) piden aprobación.
  - **MCP** (`mcp.ts`): cliente propio Streamable HTTP (initialize → tools/list /
    tools/call, respuesta JSON o SSE), no el conector MCP de la API, para poder
    frenar lo que escribe. "Probar" guarda la lista de herramientas en `info`; la
    charla usa esa lista (sin abrir sesión por turno). Sin `readOnlyHint` = escribe
    = aprobación. Nombres `mcp_<nombre>__<tool>`.
- Aprobaciones (`actions.ts`, `intranet_esbirro_actions`): la tool que escribe no
  se ejecuta; queda `pendiente`, el chat muestra la tarjeta con Aprobar / Rechazar
  y `POST /api/esbirrillos/acciones` la corre (update condicionado a `pendiente`,
  así no corre dos veces) con la conexión guardada. Lo que pasó se guarda en la
  charla como turno del usuario para el próximo pedido. La puede decidir
  cualquiera del equipo que vea el cliente.
- Cartel "en desarrollo" (pedido 2026-12-18: "en el administrador poneme un turn
  on/off"): función `esbirrosWip` de `lib/features.ts`, interruptor en
  Administración → Usuarios y accesos → Funciones en prueba (solo rol admin;
  sin guardar = apagado). Prendido, `esbirrillos/layout.tsx` tapa las dos solapas
  (velo `.esb-wip` sobre `.esb-wip-under`, atenuado e `inert`) y `esbirroScope`
  devuelve null: chat, memoria, aprobaciones y conexiones nuevas no atienden
  (`PAUSED`, 503 en el chat y las aprobaciones).
- UI: carrusel y ficha como antes. En el chat: respuesta con `RichText`, qué está haciendo ("Consultando
  Search Console", "Revisando su memoria"…, nunca el nombre de la tool), saludo
  armado por la interfaz con sus `DOES` como sugerencias, Memoria y Nueva charla en
  la cabecera. En `/admin/gastos`, la tarjeta Esbirrillos muestra el gasto del mes
  (`byKind.esbirro`) y quién los usó.
- Pendiente: cerebro por cliente; GA4 / GTM y Social Listening no tienen tools en
  el agente todavía, así que los esbirros tampoco.
