---
paths:
  - "lib/meta*.ts"
  - "app/api/integraciones/meta/**"
  - "**/meta/**"
  - "lib/analysis/**"
  - "components/analysis/**"
  - "app/api/analisis/**"
---

# Meta

(Movido desde CLAUDE.md: se carga solo al trabajar con estos archivos.)
- Meta: se conecta por cliente con login de Facebook (`app/api/integraciones/meta/start` →
  `callback` → `/clientes/[slug]/meta/conectar` para elegir portfolio y cuenta publicitaria).
  El token de usuario de larga duración (~60 días) va en `intranet_integration_secrets`
  (provider `meta`) y `account_ref` guarda el `act_…`. Graph API en `lib/meta.ts`. Env:
  `META_APP_ID`, `META_APP_SECRET`, opcionales `META_LOGIN_CONFIG_ID`, `META_GRAPH_VERSION`.
- Estado del anuncio (pill, 2026-11-30): `intranet_meta_creatives.delivery_status`
  (`docs/sql/2026-11-30-meta-estado-anuncio.sql`), que el sync pisa para todos los
  anuncios (`saveAdStatuses`); valores y textos en `lib/ad-status.ts`. Los archivados
  se piden aparte; la API no lista los borrados (`DELETED` da Invalid parameter): uno
  guardado que ya no aparece queda `borrado`. `MetaAd.delivery` lo lleva a Campañas y
  anuncios, videos y CRM → Por anuncio; `status` sigue siendo activo / pausado (la
  tabla `intranet_meta_ads` tiene un check).
- **Analizar plataforma** (solapas META y GADS, solo equipo con área `meta`; lo de Google Ads está en `.claude/rules/google-ads.md`).
  **Desactivada por defecto**: la prende un admin en Administración → Funciones en
  prueba (`lib/features.ts`, fila `features` de `intranet_settings`, clave
  `platformAnalysis`; la franja, el endpoint, la pantalla y la acción lo chequean).
  Franja `components/analysis/analysis-bar.tsx` arriba de las métricas con el botón
  (`analyze-button.tsx`, modal con **solo los 3 pasos**: el razonamiento de Claude
  no se pide ni se muestra, salía en inglés y con doble scroll; a pedido) →
  `POST /api/analisis` → `lib/analysis/generate.ts`. Usa el **período elegido en la
  solapa**. `lib/analysis/meta-data.ts` lee **en vivo** (no se guarda) campañas,
  conjuntos (segmentación resumida, presupuesto, optimización, aprendizaje) y
  anuncios (texto, título, CTA) con su rendimiento del período, el anterior por
  campaña, la evolución semanal (desgaste) y cortes por edad/sexo, ubicación y
  dispositivo; si el usuario ve el CRM, las ventas por anuncio (`withMetaAdNames`).
  Tope de 60 anuncios (los de más gasto + los activos). Los detalles por id se piden
  filtrando `act_…/ads|adsets|campaigns` por `id IN`: **`?ids=` lo rechaza la API
  nueva**. `lib/analysis/ai.ts`: structured outputs; tarea `analisis` en
  `/admin/modelos` (sin esfuerzo elegido usa `high`), consumo `analisis`. Las
  recomendaciones que apuntan a un nombre que no existe en la cuenta se descartan
  (`checkTargets`). Si hay un análisis anterior, va en el contexto
  (`analisisAnterior`) para el seguimiento. Se guarda en
  `intranet_platform_analyses` / `intranet_platform_recommendations`
  (`docs/sql/2026-10-15-analisis-plataforma.sql`); la pantalla
  `/clientes/[slug]/meta/analisis` (`components/analysis/analysis-view.tsx`) muestra
  lectura, lo que funciona, la lista para tildar (hecha / descartada, con quién y
  cuándo; `components/analysis/actions.ts`) y los análisis anteriores (`?id=`).
- **Criterio de pauta** (Administración → `/admin/criterio`, 2026-11-12): textos
  escritos y archivos (PDF, Word, txt/md/csv, imágenes) por plataforma (Meta y Google
  Ads) que Claude recibe en cada análisis antes del contexto (`criteriaBlocks` de
  `lib/ad-criteria.ts`, como bloques `document`/`image`; tope de 15 MB de adjuntos),
  con la regla de seguirlo y decir cuándo los datos piden apartarse. Tabla
  `intranet_ad_criteria` + bucket privado `intranet-ad-criteria`
  (`docs/sql/2026-11-12-criterio-pauta.sql`). La subida va del navegador a Storage con
  URL firmada; después `criterionUploaded` extrae el texto de Word (`mammoth`) y de
  los de texto y lo guarda en `content` (Claude no lee .docx); PDF e imágenes se
  bajan y se mandan tal cual. Cada uno se puede pausar. Lo ve el área admin, lo
  cambia el rol admin (`app/(app)/admin/criteria-actions.ts`, UI en
  `criteria-admin.tsx`). La RLS deja leer también al área META, que corre el análisis.
- **Videos con mejor rendimiento** (solapa META, debajo de "Campañas y anuncios";
  pedido para Arteplac): la misma card de videos de la solapa CRM (`TopVideos` con
  `by="sales"`), con `topMetaVideos` de `lib/data.ts`. Hasta 3: primero los videos
  con ventas atribuidas en el CRM (ganadas por fecha de venta, `crmPeriod(...).ads`
  + `withMetaAdNames`), por ventas, facturado y menor gasto; los lugares que quedan
  se completan con los de mejor CPL de Meta, sin repetir (pedido: que no quede un
  solo video). Las ventas entran si el cliente tiene CRM y quien mira lo ve
  (`seesCrm`: área `crm` en el equipo; en `/mi-empresa`, que la solapa CRM no esté
  oculta para el cliente); si no, la card va solo por CPL y sin ventas ni facturado.
  La card "Videos con mejor rendimiento" de la solapa CRM usa el mismo criterio
  (antes iba por oportunidades del CRM, `topVideoAds`, que se borró); el texto de
  la aclaración sale de `topVideosHint` (`crm/top-videos.tsx`).
  Un anuncio con ventas en el período pero **sin entrega en él** (el lead entró
  antes y el anuncio ya se apagó) no viene en `getMetaCampaigns(range)`:
  `soldAdsOutsidePeriod` (`lib/data.ts`) lo busca en lo guardado de Meta hasta el fin
  del período (por la variante final, WEB02/RTG02) y lo suma a los videos y al cruce
  de nombres, con gasto, leads e impresiones en 0. Caso: Arteplac, lead 26323592,
  venta del 3/12 por `..._PTOMADERO_RTG02`, sin gasto desde el 17/11.
- **Leads por anuncio y etapa** (solapa META, al final; pedido 2026-12-15, reemplazó
  a "Gasto diario en anuncios", que queda solo si no hay CRM o quien mira no lo ve,
  `withSales`): los leads del CRM **creados en el período** (`crmPeriod(...).leads`)
  por anuncio, con el nombre de Meta (`metaAdResolver` de `lib/data.ts`, el cruce de
  `withMetaAdNames` lead por lead), según la etapa en la que están **hoy**
  (`lib/ad-stages.ts`, `ad-stage-table.tsx`). Columnas: Leads en el CRM, Avanzó (ganada o
  etapa de `advanced_stages`), En proceso (el resto; las de `bot_stages` dicen
  "bot"), No contesta (etapa que se llama así) y Filtrados (perdida por el CRM,
  `lost_stages` o "filtrad…"), con % sobre la fila y el detalle por etapa.
  `advanced_stages` se elige en `/crm/conectar` → "Leads por anuncio"; sin elegir,
  desde la primera etapa que se llama como un avance (reunión, cotiz…, seguimiento,
  calificado, presentación, propuesta) hasta el final, sin pérdidas ni internas.
  Un anuncio del CRM que no está entre los de Meta del período va igual, marcado
  "Sin entrega en Meta en el período" (se apagó antes, o el nombre no es de Meta),
  salvo que el lead venga de Google. Los leads de origen Meta sin anuncio (o con
  `{{ad.name}}`, el parámetro de la URL sin completar) van en una fila aparte abajo. Clases `as-*` (no `ad-*`, ver abajo).
  Columna **"No envió WhatsApp"** (2026-12-16): envíos del formulario del período
  sin lead en el CRM (`intranet_form_submissions` con `crm_lead_id` null, ver
  `.claude/rules/crm.md`), por el anuncio del conjunto (`submissionAd`); los de
  Meta sin anuncio van a la fila de abajo y los de Google u orgánicos no se
  cuentan. Aparece solo si el cliente tiene envíos en el período. No suma a
  "Leads en el CRM" ni a los %. Se lee con service_role (`lib/form-submissions-db.ts`)
  después de validar el cliente. No es "Meta − tabla": esa resta mezcla la
  atribución de 7 días de Meta y los envíos que cayeron en leads viejos.
- **Nombres de clase CSS y bloqueadores de anuncios** (2026-12-10): los bloqueadores
  (listas tipo EasyList) ocultan con `display: none` clases como `ad-row` y `ads-card`.
  Pasó en producción: las campañas "no se abrían" porque las filas de anuncios estaban
  ocultas. No usar `ad`, `ads`, `banner`, `sponsor` ni `promo` como palabra en un nombre de
  clase; hoy son `camp-child` (filas de anuncios en la tabla de META) y `by-piece-card`
  (card "Por anuncio" del CRM).
