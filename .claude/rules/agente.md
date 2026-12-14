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
  (agente / reportes) los elige un admin en `/admin/gastos` (fila `ai` de
  `intranet_settings`; `lib/ai-models.ts` client-safe, `lib/ai-config.ts` server);
  sin elegir, `ANTHROPIC_MODEL` y si no `claude-opus-5-5`. Solo modelos con thinking
  adaptativo y `effort` (Haiku 4.5 no). El loop cachea también los mensajes
  (`cache_control` arriba de todo) para que los resultados de tools reenviados en
  cada vuelta se cobren como lectura de caché; `crm_leads` tiene tope de 50. El render del chat soporta un
  markdown acotado (`components/agent/rich-text.tsx`): sin tablas, y el prompt lo
  dice. `lib/agent/usage.ts` registra tokens y costo estimado por consulta en
  `intranet_agent_usage` (precios por millón en una tabla del módulo; el costo se
  guarda ya convertido para que las filas viejas no cambien de valor), y alimenta
  las cards de gasto de `/admin/gastos`. La misma tabla registra todo el consumo de IA,
  separado por `kind` (`agente` | `reporte` | `analisis`, lista en `USAGE_KINDS`;
  `docs/sql/2026-09-28-uso-por-tipo.sql`): `recordUsage(kind, …)` y `getAiUsage()`,
  y `/admin/gastos` muestra un bloque por tipo.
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
