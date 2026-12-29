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
  El de Tracking se llama **Bit, Especialista IT** (pedido 2026-12-28; antes "Track");
  la clave sigue siendo `tracking` y el cerebro, Tracking.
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
  `CONNECTION_TOOLS`: catálogo de herramientas para conectar; tipos y eventos del SSE). `app/(app)/esbirrillos/esbirros.ts`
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
    hasta 40 vueltas), `GET` la última charla con sus acciones. Modelo y esfuerzo:
    tarea `esbirro` en `/admin/modelos`; consumo `kind = 'esbirro'` (sin thread_id:
    esa columna apunta a los hilos del agente).
  - Pedidos largos (2026-12-28: "La respuesta se cortó antes de terminar", copiando un
    flujo de n8n de 60 nodos): Vercel mata la función al llegar a `maxDuration` sin avisar. La ruta
    para antes (`SOFT_MS` / `HARD_MS`), guarda el avance en
    `intranet_esbirro_threads.pending` (`lib/esbirros/pending.ts`,
    `docs/sql/2026-12-28-esbirros-pedidos-largos.sql`; texto, no jsonb) y manda
    `continue`; el navegador vuelve a pedir con `resume`, hasta 4 pasadas (Vercel Pro desde 2026-12-28: `maxDuration` 800, el máximo; al cambiarlo, mover también `SOFT_MS`, `HARD_MS` y `ALIVE_MS`). Al seguir va
    el mismo prompt y los mismos mensajes: Opus 5.6 rechaza un historial editado. Una
    Salir del chat no lo frena (`after`): `pending` se guarda en cada paso y `GET`
    devuelve `work` (`running`: el chat mira cada 5 s; `paused`: lo sigue; `old`, más
    de 1 h: botón "Seguir"). Un pedido sin respuesta muestra "Volver a intentar"
    (`retry`). Pedido 2026-12-28: "cuando volví a entrar solo veía mi pedido". Una
    lectura MCP se corta a 200.000 caracteres **diciéndolo** (antes, 60.000 y callado).
- **Qualita también es un cliente** de los esbirros (pedido 2026-12-22: "que esté
  Qualita, con el contexto de Qualita, y poder conectarle herramientas"): las
  listas del chat y de Conexiones usan `getClientsWithStudio()` (`lib/data.ts`:
  los activos con el panel interno primero), y también `visibleClient`. Lo ve todo
  el equipo, como el panel interno. El prompt cambia con `client.internal`
  (`studioBlock` en `prompt.ts`: trabajo para el estudio, sin datos de clientes).
  `findClient` de `lib/agent/tools.ts` acepta el interno solo por slug o nombre
  exactos (no figura en la lista de clientes del error).
- Conexiones (`/esbirrillos/conexiones`, layout con solapas Esbirros / Conexiones
  como Administración; las páginas no dibujan Topbar). **Siempre de un cliente**
  (pedido 2026-12-18: "sí o sí por cliente", "elegir herramientas con sus logos,
  empecemos con WordPress, que lo conecto por MCP, y MCP personalizado para
  cualquier herramienta"): la pantalla arranca con el cliente (`?cliente=slug`,
  sin nada el primero; no hay "todos"), después "Conectado en {cliente}" (una
  tarjeta por conexión con su logo, estado, herramientas y los robots de los
  esbirros que la usan como interruptores, `setConnectionEsbirros`), el catálogo
  "Conectar una herramienta" y, plegado, lo que cada esbirro ya tiene (cerebro,
  biblioteca, fuentes de la intranet). Una conexión la usan los esbirros que tiene
  en `esbirros text[]` (al menos uno; WordPress propone Webo y Seoby).
  Hace falta `docs/sql/2026-12-18-esbirros-conexiones-por-cliente.sql` (saca la
  columna `esbirro`; sin eso la pantalla lo avisa: 42703). Tabla
  `intranet_esbirro_connections` (service_role, la escribe cualquiera que vea el
  cliente: `clientScope` de `access.ts`). Credencial cifrada con `lib/secret-box.ts`
  (AES-256-GCM; clave `ESBIRROS_SECRETS_KEY` o derivada de la service_role) y
  nunca vuelve al navegador. URLs: solo https públicas (`safe-url.ts`).
  - Catálogo `CONNECTION_TOOLS` (`lib/esbirros-shared.ts`), logos en
    `conexiones/tool-logo.tsx` (paths de simple-icons). Una herramienta nueva: sumarla
    ahí, su logo y el valor en el check de `kind`.
  - Herramientas por área (pedido 2026-12-28: "herramientas básicas de cada una de las
    áreas"): WordPress (Webo, Seoby), n8n (Bit), Metricool (Redi), Meta Ads (Pautín),
    Semrush y Ahrefs (Seoby), Notion (Estratego, Brandy). Hace falta
    `docs/sql/2026-12-28-esbirros-herramientas.sql` (check de `kind`; pasa a `n8n` las
    que se cargaron como MCP personalizado). `endpoint` = servidor único: no se pide la
    URL y el server la fija (`connectionUrl`), así la clave no va a otro lado. `header`:
    Metricool usa `X-Mc-Auth` y Semrush `Authorization: Apikey`. n8n espera 120 s.
  - **Conectar tiene que ser fácil para gente no técnica** (pedido 2026-12-28: "de la forma
    más fácil posible… y si se pueden dar varias opciones mejor"): el formulario empieza por
    *cómo* conectarla (`connectionWays`, de la más fácil a la más técnica), sin decir
    "autenticación", "token" ni "URL"; nombre y esbirros van plegados, ya resueltos. Formas:
    `login` (ir a la herramienta y volver), `auto` (Otra herramienta: `detectAuth` se fija
    cómo se entra), usuario o clave a mano, y `ask` (mensaje para el equipo, con link
    `?conectar=herramienta`, o para el cliente, `invite`: que nos dé acceso, nunca claves).
    A la vuelta, `?login=` y `?con=` dicen cómo salió y ofrecen otra forma.
  - WordPress con `login` (`lib/esbirros/wp-site.ts`): no es OAuth sino su pantalla
    `authorize-application.php`, que crea la contraseña de aplicación y vuelve con ella al
    mismo callback. Encuentra el sitio con o sin https/www, y si falta el MCP Adapter
    (WordPress 6.9+) da el link para instalarlo. Solo desde https: en local no anda.
  - **Inicio de sesión** (pedido 2026-12-28; auth `oauth`, `lib/esbirros/oauth.ts`):
    Notion, Metricool, n8n (cada instancia es su propio servidor; probado que registra en
    2.28 y 2.31), Semrush, Ahrefs y cualquier MCP que lo ofrezca. OAuth con PKCE y registro automático de la app, descubierto desde
    el `endpoint` del catálogo. `startLogin` guarda el pedido cifrado en una cookie
    (`oauth-cookie.ts`) y `/api/esbirrillos/conexiones/callback` valida state, persona y
    emisor, y crea la conexión. Accesos en `oauth_enc` (`docs/sql/2026-12-28-esbirros-login.sql`);
    `withAuth` los renueva solo, de a una llamada por vez (`oauth_refreshing_at`), y si ya
    no se puede deja la conexión caída con "Volver a iniciar sesión". Con login, Metricool
    va con `Authorization: Bearer`, no `X-Mc-Auth`. Para sumar otra: `"oauth"` en `auths` y
    `loginSteps`.
  - **Canva es personal** (pedido 2026-12-29; `ConnectionTool.personal`): su política prohíbe que
    un asistente compartido use la cuenta de otra persona. La conexión es de `created_by`, una
    por persona, vale con cualquier cliente (`mineOrClient`) y solo la ve, edita y usa su dueño
    (`canUseConnection` en la lista, el agente, las aprobaciones y las acciones). No se guarda
    nada de ahí en la memoria, que es del equipo (`PERSONAL_NOTE` del prompt). App "Qualita
    Intranet" del portal de Canva (pública, en borrador; Outside Canva → Canva MCP) con
    `CANVA_CLIENT_ID` / `CANVA_CLIENT_SECRET`; sin eso figura "Pendiente".
  - Illustrator (MCP local del programa) y Figma (su MCP solo
    acepta clientes aprobados; lista de espera) están en `PENDING_TOOLS`
    como "Pendiente". LinkedIn también está ahí (sin MCP oficial), pero con `instead`: su
    tarjeta dice "Conectar" y abre el formulario de Metricool con el nombre de LinkedIn y
    una línea que lo explica. Logos en `tool-logo.tsx`: ninguna va con la inicial.
  - Fireflies, Klaviyo, Mailchimp, Framer, Miro y Slack (pedido 2026-12-28). Hace falta
    `docs/sql/2026-12-28-esbirros-mas-herramientas.sql`: el check de `kind` pasa a mirar
    solo la forma, así una herramienta nueva ya no necesita SQL. Slack no deja registrarse
    solo: app creada a mano (`docs/slack-app-manifest.json`, y prender Agents → Slack MCP
    Server) con `SLACK_CLIENT_ID` / `SLACK_CLIENT_SECRET` en Vercel (`own-app.ts`,
    `ConnectionTool.app`); sin eso figura "Pendiente".
  - Buscador y filtros del catálogo (pedido 2026-12-28): texto y tema (`TOOL_CATEGORIES`),
    con `matchesTool`; el desplegable de esbirros se quitó (pedido 2026-12-29), pero escribir su nombre los encuentra. Una herramienta nueva lleva `category` y `keywords` con las
    palabras que usaría alguien no técnico. "Otra herramienta" se ve siempre.
  - **Todas hablan MCP** (`mcp.ts`): cliente propio Streamable HTTP (initialize →
    tools/list / tools/call, JSON o SSE), no el conector MCP de la API, para poder
    frenar lo que escribe. Negocia la versión (`PROTOCOLS`, de la más nueva a la más
    vieja: el MCP Adapter de WordPress acepta solo revisiones exactas). Auth: sin
    nada, token (Bearer) o usuario + contraseña (Basic: con `username` guardado).
    "Probar" guarda servidor y herramientas en `info`; la charla usa esa lista. **Leer corre
    solo; guardar, publicar o borrar se aprueba** (pedido 2026-12-21: "que sea
    amigable, que no pida permiso para todo"; `lib/esbirros/review.ts`). Decide, en
    orden: la regla de un admin (`info.rules`, `setToolRule`), el `readOnlyHint` del
    servidor y, si no declara nada, el nombre (`looksReadOnly`: get, list, search…
    sin ningún verbo que escriba). Ante la duda, pide. "Corre sola" se pierde si
    cambia la URL o la herramienta (`keepRules`). `execute-ability` de WordPress lee
    y escribe: en cada uso se le pregunta al sitio (`get-ability-info`) si esa
    acción solo lee (`abilityReadsOnly`). Nombres `wp_<nombre>__<tool>` (WordPress)
    o `mcp_<nombre>__<tool>`.
  - **WordPress**: plugin oficial MCP Adapter del sitio, con usuario + contraseña de
    aplicación. Se carga la dirección del sitio y se arma el endpoint
    (`wordpressMcpUrl`: `/wp-json/mcp/mcp-adapter-default-server`; si ya es un
    endpoint, queda). La integración por REST (`wordpress.ts`, `wp_buscar`…) se sacó.
- Aprobaciones (`actions.ts`, `intranet_esbirro_actions`): la tool que pide aprobación no
  se ejecuta; queda `pendiente`, el chat muestra la tarjeta con Aprobar / Rechazar
  y `POST /api/esbirrillos/acciones` la corre (update condicionado a `pendiente`,
  así no corre dos veces) con la conexión guardada. Lo que pasó se guarda en la
  charla como turno del usuario para el próximo pedido. La puede decidir
  cualquiera del equipo que vea el cliente. La tarjeta muestra **todo** lo que se
  manda (`reviewFields` en `lib/esbirros/review.ts`; el HTML como texto, con "Ver
  código"): nunca cortarlo. No muestra cómo estaba antes.
- Cartel "en desarrollo" (pedido 2026-12-18: "en el administrador poneme un turn
  on/off"): función `esbirrosWip` de `lib/features.ts`, interruptor en
  Administración → Usuarios y accesos → Funciones en prueba (solo rol admin;
  sin guardar = apagado). Prendido, `esbirrillos/layout.tsx` tapa las dos solapas
  (velo `.esb-wip` sobre `.esb-wip-under`, atenuado e `inert`) y `esbirroScope`
  devuelve null: chat, memoria, aprobaciones y conexiones nuevas no atienden
  (`PAUSED`, 503 en el chat y las aprobaciones). **No alcanza a los admins**
  (2026-12-21): los usan normalmente para probarlos. Layout y rutas preguntan a
  `esbirrosPaused()` (`access.ts`), nunca a `featureEnabled` directo.
- Cliente y esbirro van en la URL (`?cliente=slug&esbirro=clave`, pedido 2026-12-28: "voy
  a conexiones y se me va a la de Qualita, no al cliente con el que trabajo"):
  `EsbTabs` los lleva a las dos solapas; con los dos, `/esbirrillos` abre el chat. El
  botón "Herramientas" del chat (`/api/esbirrillos/herramientas`) muestra lo que ese
  esbirro tiene en ese cliente: conexiones, fuentes de la intranet y biblioteca.
- UI: carrusel y ficha como antes. En el chat: respuesta con `RichText`, qué está haciendo ("Consultando
  Search Console", "Revisando su memoria"…, nunca el nombre de la tool), saludo
  armado por la interfaz con sus `DOES` como sugerencias, Memoria y Nueva charla en
  la cabecera. En `/admin/gastos`, la tarjeta Esbirrillos muestra el gasto del mes
  **por robot** (pedido 2026-12-18): `intranet_agent_usage.esbirro`
  (`docs/sql/2026-12-18-uso-por-esbirro.sql`; `recordUsage` lo manda como sexto
  parámetro y, sin la columna, guarda sin él), agrupado en `byEsbirro` del mes
  (`""` = pedidos de antes, "sin identificar"), y quién los usó.
- Pendiente: cerebro por cliente; GA4 / GTM y Social Listening no tienen tools en
  el agente todavía, así que los esbirros tampoco.
