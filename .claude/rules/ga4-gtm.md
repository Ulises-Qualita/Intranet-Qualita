---
paths:
  - "lib/ga4.ts"
  - "lib/gtm.ts"
  - "lib/measurement.ts"
  - "components/checks.tsx"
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
  `PERIOD_TABS`), cortado hoy si termina en el futuro, contra `previousPeriod`.
  Desde el 2026-12-17 (pedido: "data interesante y útil de cada plataforma"): KPIs,
  "Para revisar", sesiones por día, de la visita al contacto, canales, ciudades,
  campañas (los IDs de Google Ads pasan al nombre de `getGadsCampaigns`), fuente /
  medio, páginas de entrada (`landingPage` sin query), más vistas, eventos,
  dispositivos, primera visita o no y día × hora (desde 100 sesiones y 7 días). Personas en el
  sitio ahora: `getGa4Active`, 1 min.
- **Contactos** = sesiones con un evento de contacto (`contactEvents` de
  `lib/measurement.ts`): los eventos clave con datos o, si no hay, los que por el
  nombre son uno (generate_lead, whatsapp_click…; form_start no). Motivo: ningún
  cliente tenía eventos clave con datos y el KPI daba siempre 0. Se sabe qué eventos
  son después de leer la lista, por eso hay una segunda tanda de informes.
- Lógica pura y avisos en `lib/measurement.ts` (tests/unit/measurement.test.ts), con
  `Checks` (`components/checks.tsx`). GA4: sin contactos, contacto sin marcar como
  clave, sesiones con campaña en "Redes (orgánico)" o "Sin asignar" (los anuncios de
  Meta mandan utm_medium = ubicación, que GA4 no toma como pago), vistas previas de
  Framer / Hostinger y datos desde una fecha posterior al período. GTM: ID del
  contenedor contra la propiedad vinculada (`findGa4Property` dice cuál es la
  correcta), si llegan datos (7 días), conversión que no llega a una plataforma
  instalada, destino cargado dos veces, vinculador y etiquetas sin activador.
- GTM (`lib/gtm.ts`, 1 h con `GTM_TAG`): no depende del período. Versión en vivo
  (`versions:live`, 404 = nunca publicado), etiquetas con sus activadores (los
  integrados por id: `BUILT_IN_TRIGGERS`), plataforma, IDs y evento de cada
  etiqueta (`describeTag`; los destinos nuevos son tipo `dest_ga` / `dest_aw`), y cambios sin publicar de cada espacio de trabajo. La API tiene
  poca cuota: las listas se piden de a una y la de contenedores se guarda 6 h.
- Al 2026-12-17 Arteplac está vinculado a la propiedad vieja (258326807, sin datos); el
  contenedor GTM-NJ3BFQGN manda a 570845298 (G-S4LGF9RLWH). Las conversiones de
  Arteplac, Amarante y Silvana no llegan a GA4 desde GTM.
- En local hace falta `GOOGLE_ANALYTICS_USER` en `.env.local`: sin eso la API responde
  403 / 404 en todas las propiedades y contenedores.
