---
paths:
  - "lib/search-console*.ts"
  - "**/seo/**"
  - "docs/sql/*search-console*"
---

# Google Search Console (solapa SEO)

- Solapa SEO (`/clientes/[slug]/seo`, área `clientes`, **solo equipo**: no está en
  `client-zone.ts` ni en `/mi-empresa`; en `CLIENT_TABS` va con `client: null`).
  Desde el 2026-11-27 usa **Google Search Console**; SE Ranking se dejó de usar
  (pedido del usuario) y se borró `lib/seranking.ts`. Las filas viejas con provider
  `seranking` quedan en la base, la app ya no las lee.
- Conexión: la cuenta de servicio de `lib/google.ts`, scope
  `https://www.googleapis.com/auth/webmasters.readonly`. Con
  `GOOGLE_SEARCH_CONSOLE_USER` impersona a ese usuario (delegación de dominio, el
  scope tiene que estar en admin.google.com junto a los demás); sin esa variable
  actúa como sí misma (`googleAccessToken(null, …)`) y hay que sumar su email como
  usuario en cada propiedad. Además la API "Google Search Console API" tiene que
  estar habilitada en el proyecto de Cloud de las credenciales (si no, 403
  `SERVICE_DISABLED`, con mensaje propio en `searchConsoleErrorMessage`).
- Cada cliente se vincula a una propiedad: provider `search_console`,
  `account_ref` = `siteUrl` tal cual lo da la API (`sc-domain:ejemplo.com` o
  `https://www.ejemplo.com/`), elegida en `/clientes/[slug]/seo/conectar`
  (`connectSearchConsoleSite` valida que esté en la cuenta; se preselecciona la que
  coincide con `client.website`). Migración del CHECK de `provider`:
  `docs/sql/2026-11-27-search-console-provider.sql`.
- Datos (`getSearchConsoleReport`, cacheado 3 h con `GSC_TAG`, que descarta el
  botón Actualizar): usa el **período del encabezado** (`/seo` está en
  `PERIOD_TABS`; sin `loading.tsx`). Se pide `dataState: "all"` y el período se
  corta en el último día con datos, para compararlo contra los mismos días del
  período anterior (`previousPeriod` del período cortado). Totales y posición
  promedio salen de las filas por día (posición ponderada por impresiones). Además:
  búsquedas (1000) y páginas (500) del período y del anterior (para el cambio de
  posición), dispositivos, países (alfa-3, `countryName`) y sitemaps (si fallan,
  la solapa sigue). Search Console guarda 16 meses.
- IA (pedido 2026-12-18): sección "En las respuestas con IA de Google" (`aiReport`,
  `report.ai`), con `scope: "generativeAi"` del Search Analytics API: AI Overviews y
  AI Mode juntos (no se separan), clics, impresiones y CTR **sin posición**, datos
  desde `GSC_AI_START` (2026-05-18). Por día y páginas (250), más la
  parte de las impresiones del sitio que fueron en IA. Si falla, `ai` = null y la
  solapa sigue; `GscTable` con `ai` oculta Posición, Cambio y filtros. **No se puede
  agrupar por búsqueda** (400 "cannot be grouped by QUERY", probado 2026-12-18).
- En local hace falta `GOOGLE_SEARCH_CONSOLE_USER` en `.env.local` (p. ej. el mismo
  de `GOOGLE_ANALYTICS_USER`): sin eso la cuenta de servicio no ve ninguna propiedad.
- Gráficos por día (2026-12-18, "¿por qué caen a 0 hoy?"): terminan antes de
  `report.incompleteFrom`, el `metadata.firstIncompleteDate` que da la API con
  `dataState: "all"` (o hoy si no viene). Los totales siguen contando esos días.
  En META, GADS y GA4 se corta en ayer con `pastDays` de `lib/format.ts`; WEB no,
  porque la foto de Clarity de hoy son las últimas 24 h, completas.
- Las búsquedas anónimas no vienen por consulta: la suma de la tabla es menor que
  el total; la vista muestra qué parte de los clics falta si es ≥ 5 %.
