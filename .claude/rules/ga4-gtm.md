---
paths:
  - "lib/ga4.ts"
  - "lib/gtm.ts"
  - "**/ga4/**"
  - "**/gtm/**"
  - "**/google-picker.tsx"
  - "docs/sql/*ga4*"
---

# GA4 (solapa de Web) y GTM (solapa de Tracking)

- Pedido 2026-12-16: "en tracking quiero agregar 2 solapas, GTM y GA4, conectados con
  ambas plataformas". `/clientes/[slug]/ga4` y `/gtm`, área `clientes`, **solo
  equipo** (`client: null` en `CLIENT_TABS`), desde el 2026-12-17
  (pedido) GA4 va en el grupo Web, después de SEO, y GTM en Tracking, a la derecha de CRM.
- Conexión: cuenta de servicio de `lib/google.ts` actuando como
  `GOOGLE_ANALYTICS_USER` (ulises@; también en Vercel), scopes
  `analytics.readonly` y `tagmanager.readonly` en la delegación de admin.google.com.
  APIs habilitadas: Analytics Data, Analytics Admin y Tag Manager.
- Cada cliente se vincula en `ga4/conectar` y `gtm/conectar` (`GooglePicker` de
  `clientes/[id]/google-picker.tsx`, preselección por dominio/nombre con
  `google-match.ts`): provider `ga4` (`properties/123`) y `gtm`
  (`accounts/1/containers/2`). CHECK de provider:
  `docs/sql/2026-12-16-ga4-gtm-provider.sql`.
- GA4 (`lib/ga4.ts`, 1 h con `GA4_TAG`): período del encabezado (`/ga4` en
  `PERIOD_TABS`), cortado hoy si termina en el futuro, contra `previousPeriod`. Dos
  `batchRunReports`: totales (sesiones, usuarios, nuevos, interacción, eventos
  clave, vistas, duración), por día, canales, fuente/medio, páginas de destino,
  dispositivos y eventos clave por nombre. `fetchGa4Report` sin caché sirve para
  scripts (unstable_cache no anda fuera de Next).
- GTM (`lib/gtm.ts`, 1 h con `GTM_TAG`): no depende del período. Versión en vivo
  (`versions:live`, 404 = nunca publicado), etiquetas con sus activadores (los
  integrados por id: `BUILT_IN_TRIGGERS`), IDs de medición (G-/AW-/GT-) de las
  etiquetas activas, y cambios sin publicar de cada espacio de trabajo. La API tiene
  poca cuota: las listas se piden de a una y la de contenedores se guarda 6 h.
- Al 2026-12-16: Arteplac tiene dos propiedades GA4 sin datos; su contenedor en uso
  (GTM-NJ3BFQGN) no tiene etiqueta de GA4 (solo Ads y Meta) y el viejo
  (GTM-KCG7R8V) está todo pausado. La vista GTM avisa cuando no hay etiqueta de
  Google activa.
