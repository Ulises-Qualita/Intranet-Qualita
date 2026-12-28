---
paths:
  - "lib/agent/**"
  - "components/agent/**"
  - "app/api/agente/**"
  - "**/agente/**"
  - "lib/ai-*.ts"
  - "**/gastos/**"
---

# Agente

(Movido desde CLAUDE.md: se carga solo al trabajar con estos archivos.)
- Agente: dos vistas del mismo componente (`components/agent/agent-conversation.tsx`)
  — la burbuja de `app/(app)/layout.tsx` y la pantalla completa `/agente`, que es
  también una solapa del sidebar (sin área propia: aparece con cualquiera
  habilitada). El botón de expandir pasa el hilo por `?hilo=`, que la página lee en
  el server. Backend: `POST /api/agente` con SSE. `ANTHROPIC_API_KEY` solo en el server; el modelo no recibe datos en el
  prompt, los pide con tools. `lib/agent/tools.ts` envuelve `lib/data.ts` y **la
  lista de tools es el control de acceso**: se arma por request con `canAccess`, así
  que un área sin habilitar no existe para el modelo (y adentro la RLS vuelve a
  validar porque leen con la sesión del usuario). `lib/agent/prompt.ts` (system
  prompt cacheado, estable en toda la conversación), `lib/agent/threads.ts`
  (historial en `intranet_agent_threads` / `intranet_agent_messages`, solo el texto
  de cada turno, nunca los resultados de las tools). Modelo y esfuerzo por uso
  (agente / reportes) los elige un admin en `/admin/modelos` (fila `ai` de
  `intranet_settings`; `lib/ai-models.ts` client-safe, `lib/ai-config.ts` server);
  sin elegir, `ANTHROPIC_MODEL` y si no `claude-opus-5-5` (Opus 5.6 se puede elegir). Solo modelos con thinking
  adaptativo y `effort` (Haiku 4.5 no). El loop cachea también los mensajes
  (`cache_control` arriba de todo) para que los resultados de tools reenviados en
  cada vuelta se cobren como lectura de caché; `crm_leads` tiene tope de 50. El render del chat soporta un
  markdown acotado (`components/agent/rich-text.tsx`): sin tablas, y el prompt lo
  dice. `lib/agent/usage.ts` registra tokens y costo estimado por consulta en
  `intranet_agent_usage` (precios por millón en una tabla del módulo; el costo se
  guarda ya convertido para que las filas viejas no cambien de valor), y alimenta
  `/admin/gastos`. La misma tabla registra todo el consumo de IA,
  separado por `kind` (`agente` | `reporte` | `analisis`…, lista en `USAGE_KINDS`;
  `docs/sql/2026-09-28-uso-por-tipo.sql`) con `recordUsage(kind, …)`.
  `/admin/gastos` es un bento (pedido 2026-12-16, `gastos/spend-bento.tsx`, clases
  `gx-*`): `getUsageHistory(12)` (`groupUsageByMonth`, meses en hora argentina)
  da los 12 meses por caso de uso y usuario; arriba el mes elegido (KPI hero) y
  los 12 meses, las barras por mes (tocar una elige el mes, en el cliente, sin
  `?mes=`: el `loading.tsx` del grupo vaciaría la pantalla), el ranking por caso
  de uso, una tarjeta por caso de uso con quién lo usó ese mes (`usersByKind`;
  pedido: por usuario como antes, no por mes; sin "Quién gastó" general) y
  **Esbirrillos** (los robots con el gasto del mes de `kind = 'esbirro'` y quién
  los usó; no tiene tarjeta de caso de uso aparte). Los modelos se eligen en `/admin/modelos`.
- Período y criterio del agente = los de las solapas. Las tools de Meta y CRM
  reciben `mes` (YYYY-MM), `desde`/`hasta` o `dias` (`periodFrom` en
  `lib/agent/tools.ts`, con `monthPeriod`/`customPeriod`/`lastDays` de
  `lib/period.ts`); sin nada, el mes actual. Antes solo había `dias` y "octubre"
  salía como los últimos 20 días (incluía el 30/9) y no coincidía con la solapa.
  `crm_leads` con estado `ganada` filtra por `saleDay` (fecha en que pasó a ganada,
  igual que `crmPeriod`) y cada ganada trae `ganada_el`; los demás estados, por
  creación. El prompt (`lib/agent/prompt.ts`, "Períodos y criterio del CRM") explica
  las dos fechas.
- Google Ads (2026-12-14; antes el agente decía que no tenía acceso): `gads_metricas` y
  `gads_campanas` por cliente, área `meta`, mismo período que Meta. Para preguntas de
  todo el estudio ("leads de todos los clientes, Meta y Google sumados"),
  `pauta_todos_los_clientes` lee los dos en dos consultas (`getAdsTotalsByClient` de
  `lib/data.ts`) en vez de dos llamadas por cliente. Criterio de la Vista general:
  leads = leads de Meta + conversiones de Google Ads. El gasto no se suma entre
  clientes (cada cuenta tiene su moneda).
- `crm_atencion` (solo Kommo): primera respuesta a leads nuevos (`chatStats`, igual
  que la solapa) y tiempo de respuesta por **vuelta** (`replyTurns`/`turnStats` de
  `lib/crm-chats.ts`: primer entrante después de una respuesta → siguiente
  saliente), con `agrupar` = etapa | responsable y `etapa_corte` (antes / después de
  que el lead entró a esa etapa). La etapa de cada mensaje sale del historial
  `intranet_crm_stage_events` (ver `.claude/rules/crm.md`); sin él, avisa que usa
  la etapa actual.
- `crm_tiempos_etapas` (Kommo y Odoo): cuánto estuvo cada oportunidad en cada etapa,
  desde la creación hasta el cierre. Con `lead` da el recorrido de una; si no, promedio,
  mediana y p90 por etapa. Cálculo en `lib/crm-stages.ts` (`leadJourneys`). Cierre =
  `won_at` (o primera etapa ganada) en ganadas; en perdidas y rechazadas, la entrada a
  la etapa final. "Rechazada" se reconoce por el nombre de la etapa (`isRejected`),
  porque los CRM las dejan abiertas. Lo posterior al cierre no suma, y los leads
  anteriores al historial quedan fuera de los tiempos por etapa.
- `crm_propiedades` (solo Odoo, 2026-12-11; pedido: "le pregunté sobre propiedades
  del CRM de Odoo y me dijo que no puede acceder"): del `lead_properties` solo se
  sincronizan Ticket y Anuncio, así que lee en vivo de Odoo. Sin `lead`, reparte
  los valores de cada propiedad entre las oportunidades que cuentan creadas en el
  período (las de `getLeads`), con ganadas/perdidas por valor según el estado de
  la intranet, y suma/promedio si es numérica (`readOdooLeadProperties`). Con
  `lead`, busca por nombre/empresa/contacto en todo Odoo y da la ficha completa
  (`searchOdooLeads`, pide `fields_get` antes porque los campos cambian entre
  versiones; sin teléfono ni mail).
- `gads_metricas` (área meta), `web_metricas` (Clarity) y `seo_busquedas` (Search
  Console), área clientes (2026-12-11): lo de las solapas GADS, WEB y SEO. Clarity
  se lee por días hacia atrás y se corta al período; Search Console en vivo
  (`getSearchConsoleReport`, cacheado). `toolsFor(profile, onlyClient)` arma la
  lista para el chat de Conversaciones: sin las del estudio y con el cliente fijo.
- Interfaz del chat (`agent-store.tsx`): el envío se traba con un ref (`sending`),
  no con `busy`, que llegaba tarde y dejaba mandar dos veces; el SSE tolera `\r\n`,
  un evento ilegible y el último evento sin línea en blanco; si el stream termina
  sin `done`/`error` se avisa que la respuesta se cortó. El server separa con un
  párrafo el texto de cada vuelta del loop (antes quedaba pegado) y no rompe si el
  navegador se desconectó.
- Ventanita del chat (pedido 2026-12-15: "se rompe el layout, se corta el texto"):
  `.agent-body` lleva `overflow-wrap: anywhere` (los nombres de anuncios tipo
  `ATP_COC_A01_D07_…` no tienen dónde cortar y salían del panel, que tiene
  `overflow: hidden`); el panel tiene **alto fijo** (`height`, no `max-height`) para
  no crecer a saltos mientras llega la respuesta; el scroll sigue la respuesta
  según si se estaba abajo **antes** de que creciera (`stick`, actualizado en
  `onScroll`; medirlo después dejaba el final cortado bajo el campo cuando llegaba
  un bloque largo). `RichText` muestra una tabla de markdown como lista
  ("**primera celda**: título valor · …"), `---` como línea y saca el `>` de las citas.
- Arranque con cliente y período (pedido 2026-12-11: "que antes de la primera
  pregunta te haga elegir en unas pills sobre qué cliente y qué período"): en una
  conversación nueva, `ScopePicker` (`agent-conversation.tsx`) muestra pills con
  los clientes (+ "Todos los clientes"; sin área clientes no hay fila y queda en
  todos) y los últimos tres meses (`agentOptions` en `lib/agent/suggestions.ts`,
  armado en el server). Hasta elegir las dos el campo está deshabilitado. Lo
  elegido es `scope` del store, viaja con cada pregunta y `/api/agente` lo valida
  (cliente visible, mes no futuro) y lo agrega como un bloque de texto antes de la
  pregunta (`scopeNote`): no va al prompt del sistema (se rompería la caché) ni se
  guarda en el historial, así que una conversación retomada no lo tiene. Las
  sugerencias salen de lo elegido (`agentSuggestions(cliente, access, n)`).
  Empezada la charla, `.agent-scope-bar` lo muestra bajo la cabecera; para
  cambiarlo, consulta nueva (o "Cambiar" antes de la primera pregunta).
