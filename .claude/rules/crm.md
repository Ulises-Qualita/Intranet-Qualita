---
paths:
  - "lib/crm*.ts"
  - "lib/kommo.ts"
  - "lib/odoo.ts"
  - "lib/sales-sheet.ts"
  - "**/crm/**"
  - "**/tiempos/**"
  - "**/ciclo/**"
  - "**/conversaciones/**"
---

# CRM

(Movido desde CLAUDE.md: se carga solo al trabajar con estos archivos.)
- **Una venta cuenta en el mes en que pasó a ganada, no en el que se creó el lead**
  (pedido del usuario: un lead de agosto que se gana en octubre es venta de octubre).
  `intranet_leads.won_at` (`docs/sql/2026-10-15-crm-won-at.sql`), cargado en el sync:
  Odoo → `getOdooWonDates` (`lib/odoo.ts`), la **primera** entrada a una etapa ganada
  según `mail.tracking.value` del campo `stage_id`, comparando por **id** de etapa
  (`new_value_integer`; por nombre se pierden registros viejos). Primera y no última
  porque después de la venta el lead sigue por etapas ganadas (En fábrica → En
  producción). Kommo → `closed_at` de las ganadas (y las cerradas se filtran por
  cierre, no por creación). Con planilla → la fecha de confirmación. Si no se sabe,
  `saleDay()` de `lib/data.ts` usa la creación. En `crmPeriod` las oportunidades
  van por creación y las ventas (`sold`: ganadas, tickets, facturación, ventas por
  origen, ganadas por vendedor / anuncio / etiqueta) por fecha de venta; la
  conversión sigue siendo de las creadas en el período. Lo usan la solapa CRM,
  Vista general, el agente y los reportes. `date_last_stage_update` **no** sirve
  para esto (es el último cambio, incluidos los movimientos entre etapas ganadas).
- Qué leads del CRM cuentan (contexto de Arteplac en `docs/contexto-kommo.md`): no todo
  lead es una consulta nueva. `crmExclusions` de `lib/crm-shared.ts` marca en el sync los
  que no cuentan y el motivo va a `intranet_leads.excluded`
  (`docs/sql/2026-10-02-crm-leads-base.sql`): `stage` (etapas excluidas, p. ej. "Equipo
  interno"), `before_start` (anteriores al día desde el que el registro es completo),
  `returning` (el contacto existía en el CRM más de un día antes que el lead: al conectar
  un WhatsApp, Kommo importa la agenda y cada cliente viejo que escribe nace como lead
  nuevo; se detecta con `contact_created_at`) y `duplicate` (mismo teléfono que un lead
  anterior; el teléfono no se guarda). `getLeads()` ya los deja afuera, así que vistas,
  agente y reportes quedan corregidos sin tocarlos. `getExcludedLeads()` da cuántos
  quedaron afuera y por qué; la solapa CRM ya no muestra ese aviso (se sacó a pedido). La fecha y las etapas se eligen por cliente en
  `/clientes/[slug]/crm/conectar` → "Qué leads se cuentan" (`since` y `excluded_stages`
  en los secrets del CRM). En Odoo solo aplican esas dos.
- Ventas desde planilla (Arteplac: la etapa CONFIRMADO y el "Presupuesto $" de Kommo no
  son confiables). Se conecta por cliente en `/clientes/[slug]/crm/conectar` → "Ventas
  desde una planilla" (`sales_sheet` en los secrets del CRM). `lib/sales-sheet.ts` lee
  con la **API de Sheets** como `GOOGLE_DRIVE_USER` (scope `drive`, el de la
  delegación; la API tiene que estar habilitada en el proyecto de Cloud de la cuenta
  de servicio) dos pestañas que se cruzan por número de proyecto: **Proyectos**
  (teléfono, Total valor pesos / USD) y **Cotizaciones** (Fecha confirmación de
  proyecto, Vendedor); columnas por encabezado. Corre dentro de `syncCrmClient`: guarda
  `intranet_crm_sales` (`docs/sql/2026-10-06-ventas-planilla.sql`) y cruza cada venta
  por teléfono y, si no hay, por nombre (`matchSales`, solo leads creados hasta la
  confirmación; el nombre del cliente contra el del contacto de Kommo o el del lead:
  todas las palabras del más corto, al menos dos, sin títulos, "Sole" = "Soledad"; si
  coinciden personas con distinto teléfono no cruza; `sales_stats.byName`) con su lead,
  que pasa a `won` con `amount` = pesos y `amount_usd` = dólares; con planilla, las
  etapas ganadas y los presupuestos del CRM no cuentan. **Una venta siempre cuenta como oportunidad**
  (pedido del usuario): `syncCrmClient` saca de `excluded` todo lead ganado, aunque sea
  `returning`, `duplicate` o `before_start`; si no, la venta quedaba en "Sin
  oportunidad en el CRM" sin origen ni anuncio. Un fallo va a
  `secrets.sales_error` y se siguen usando las ventas guardadas. **Pesos y dólares no
  se suman ni se convierten.** En la solapa CRM (`salesPeriod` de `lib/data.ts`) las
  ventas, la facturación y el ticket van por **fecha de confirmación** (por eso sí se
  comparan con el período anterior), y vendedores y ventas por origen salen de la
  planilla; en anuncios, videos y Vista general las oportunidades van por fecha del
  lead y las ganadas por `won_at` (= confirmación). El agente
  (`ventas_planilla` en `crm_resumen`) y los reportes la usan también.
- Anuncio del lead vs. Meta: el CRM puede guardar un nombre corto (Kommo de Arteplac:
  `TESTIMONIAL_WEB02` por `ATP_COC_A01_D07_TESTIMONIAL_VID_V01_WEB02`).
  `withMetaAdNames` (`lib/data.ts`) pasa cada anuncio del CRM al nombre de Meta antes de
  la tabla "Por anuncio" y los videos de la solapa CRM (y en `crm_resumen` del agente): exacto o con las partes en
  orden y la misma variante final; entre varios, el de más gasto. Los ids numéricos
  (Google Ads) quedan como están.
- Atención por chat en la solapa CRM (solo equipo, solo Kommo): `intranet_crm_chat_events`
  (`docs/sql/2026-10-01-crm-chats.sql`) guarda un registro por mensaje **sin el texto**,
  de la API de eventos de Kommo (`incoming_chat_message` / `outgoing_chat_message`).
  `lib/crm-chat-sync.ts` corre dentro de `syncCrmClient`: trae lo nuevo y completa
  hacia atrás hasta 30 días, 16 páginas por corrida (el cron tiene 60 s); un fallo ahí
  va a `secrets.chat_error`, no rompe el sync de oportunidades. `lib/crm-chats.ts`
  (`getChatEvents`, `chatStats`) arman el tiempo de la **primera respuesta por lead
  nuevo** del período (la card "Atención por chat" que lo mostraba se sacó de la
  solapa a pedido el 2026-11-02; sigue en el agente, `crm_atencion`; en la solapa
  queda solo "Tiempo de respuesta por etapa"; "Esperando respuesta" también se sacó) (del primer entrante al primer
  saliente posterior, solo leads que cuentan; mediana con reloj corrido, separada
  según el lead haya escrito dentro o fuera del horario de atención, `WORK_HOURS`:
  lunes a viernes de 9 a 18 y sábados de 10 a 13, confirmado por Arteplac; antes se
  asumía sin sábados y los sábados a la mañana bajaban la mediana "fuera de horario"), respondidos en 15 min, sin
  respuesta y conversaciones esperando. No se mide cada ida y vuelta: daba 4 minutos
  por el ping-pong de charlas ya empezadas. Se
  agrupa por el **responsable del lead** y no por quién escribió: en Arteplac casi
  todos los salientes llegan sin usuario (`created_by` 0, responden desde la app de
  WhatsApp). El texto de los mensajes existe en `GET /api/v4/talks/{id}/messages`,
  pero pide el add-on Chats API en la cuenta **y** un token generado con el alcance
  de historial de chats (un token de larga duración se queda con los alcances que
  tenía al generarse). Kommo da 403 con `Feature not available for current account`
  (sin add-on) o `Invalid scope` (token sin el alcance; no prueba que el add-on
  esté: Fesuma lo da sin tenerlo). `kommoChatAccess` (`lib/kommo.ts`)
  lo prueba en cada visita a la solapa Conversaciones, que sin acceso muestra
  "No activado" con el motivo. Activado solo en Arteplac (2026-12-10).
- Solapa **Conversaciones** (`clientes/[id]/conversaciones`, en `PERIOD_TABS`):
  lista de chats del período a la izquierda y el hilo a la derecha (en el celular,
  uno u otro). La lista sale de `intranet_crm_chat_events` (`getConversations` de
  `lib/crm-conversations.ts`): sin tabla nueva ni pedidos extra a Kommo; agrupa por
  **lead** (Kommo abre un talk nuevo al reanudar una charla y los mensajes vienen
  por talk: unos pocos leads tienen dos), con la etapa actual de `intranet_leads`
  (incluidos los excluidos) y "Esperando" = el último mensaje es del cliente. El
  texto **no se guarda**: `GET /api/conversaciones?cliente=&c=` lo lee en vivo
  (`readKommoTalkMessages`, hasta 1000 mensajes por talk, los más nuevos), después
  de validar que los talks son de ese cliente con la sesión (RLS). Los adjuntos
  (drive-g.kommo.com) se abren sin token: fotos, audios y video se muestran en el
  hilo. El autor "WhatsApp Business" (respuestas desde la app) no se muestra; el
  título de un "Lead #123" es el nombre de WhatsApp del contacto.
- Texto de los chats guardado (2026-12-10, pedido para analizarlos con Claude):
  `intranet_crm_messages` (`docs/sql/2026-12-10-conversaciones.sql`, solo equipo,
  90 días como los eventos). `lib/crm-message-sync.ts` lee de Kommo solo las
  conversaciones con eventos de chat posteriores a lo ya leído
  (`intranet_crm_talks.synced_at` + RPC `intranet_crm_pending_talks`, solo
  service_role) y de cada una pide páginas hasta llegar a lo guardado
  (`stopBefore` de `readKommoTalkMessages`). Trabaja con tiempo límite: 10 s por
  corrida dentro de `syncCrmClient` (`MESSAGE_BUDGET_MS`; el cron tiene 60 s para
  todo) y 100 s antes de un análisis. Sin Chats API se saltea solo; un fallo va a
  `secrets.message_error`. El hilo de la solapa se sigue leyendo en vivo.
- **"Analizar con Claude"** (solapa Conversaciones, área CRM): `POST
  /api/conversaciones/analisis` (SSE, 300 s) → `analyzeConversations` de
  `lib/conversation-analysis.ts`. Alcance: todo el período o lo filtrado en la
  lista (`lib/conversation-filters.ts`, el mismo filtro en el navegador y en el
  server). Primero completa de Kommo lo que falte del período; si no entra en
  100 s, corta y pide volver a analizar (no analiza a medias). Después Claude lee
  por tandas de ~110.000 caracteres (8 en paralelo, esfuerzo Medio) y anota
  patrones con los ids `C<n>` de cada conversación y citas, y una síntesis
  (esfuerzo Alto) arma el informe (`ConversationReport` de
  `lib/conversation-report.ts`): patrones con categoría, cuántas y cuáles
  conversaciones (la cuenta sale de los ids, no la estima Claude), citas que
  abren la conversación, "Ver las N conversaciones" (filtra la lista), por
  responsable y qué hacer. Se muestra como **tablero** (pedido 2026-12-10: "mucho
  texto"; `conversation-report-view.tsx`, clases `.cr-*`): titular de una oración +
  3-4 puntos clave, cifras (leídas, mensajes, esperando, patrones), repartos que
  pide el foco (p. ej. por canal de origen: barra apilada, cada segmento filtra la
  lista; la cuenta sale de los ids), patrones como barras que se despliegan, tabla
  por responsable y etapas actuales (cifras del CRM, no de Claude) y acciones en
  tarjetas con impacto. El esquema pide largos máximos por campo; si la síntesis
  viene incompleta (menos de 3 patrones o sin acciones) se pide una vez más. Los
  informes anteriores se ven con lo que tengan (un párrafo largo muestra la primera
  oración y "Leer todo"). "Por responsable", "Qué hacer" y "En qué etapa están hoy" se sacaron
  (pedido 2026-12-10; ya no se le piden a Claude). Los repartos que pide el foco
  ("Hasta dónde llega cada lead") se muestran como tabla **cruzada por canal**
  (`CrossBreakdown`): columnas = canales, % sobre el total de cada canal, "Sin
  clasificar" = lo que Claude no puso en ningún grupo; antes se mostraba el total
  de todos los canales y se leía como si fuera de uno. Los patrones tienen la
  barra partida por canal, el conteo por canal (cada uno filtra la lista) y el
  canal en cada cita; sale de las claves de `channels` del informe.
  **Por dónde llegan** (pedido 2026-12-10, 4 canales): lo calcula el código, no
  Claude (`lib/conversation-channels.ts`): el primer mensaje del cliente con el
  texto precargado de un link ("Me contacto desde la web…" → Formulario web, "...
  desde el perfil de Instagram" → Instagram, "... de Facebook" → Facebook), buscado
  en todo lo guardado y no solo en el período; sin precargado, un chat con origen
  `instagram_business` (mensaje directo de Instagram) cuenta como Instagram y el
  resto es WhatsApp directo. Las etapas excluidas del CRM y las que matchean
  "equipo interno"/"proveedor" van aparte. Claude recibe el canal en el
  encabezado de cada conversación. Arteplac, diciembre: 71 web, 35 Instagram (25
  DM + 10 precargado), 0 Facebook, 67 WhatsApp directo y 17 de "Equipo interno" aparte.
  El texto precargado de Facebook no se vio todavía: se asumió "Me contacto desde
  el perfil de Facebook". Una conversación de más de 14.000 caracteres va con
  principio y final. Recibe el **criterio del cliente** (texto libre por cliente,
  `intranet_conversation_criteria`, se edita en la solapa con "Criterio del
  cliente") y el **foco** de la corrida, que arranca con `DEFAULT_FOCUS` de
  `conversation-dialogs.tsx` (comparar los 4 canales; pedido 2026-12-10, igual para
  todos los clientes), editable en el modal y restaurado al volver a abrirlo. Se guarda en
  `intranet_conversation_analyses` (con el criterio y el foco tal como estaban) y
  se abre con `?analisis=<id>`; "Análisis anteriores" (botón de la barra) abre un
  modal con la lista al estilo del historial de Reportes (período, filtro, quién y
  cuándo, foco), con Ver y Borrar (`AnalysesButton`, `deleteConversationAnalysis`
  con la sesión y `ConfirmDialog`; si se borra el abierto, se cierra). Modelo y esfuerzo:
  tarea `conversaciones` en `/admin/gastos`; consumo `conversaciones`. Las
  llamadas usan `fallbacks: "default"` (beta `server-side-fallback-2026-07-01`).
- Historial de etapas (solo Kommo): `intranet_crm_stage_events`
  (`docs/sql/2026-10-22-crm-etapas.sql`), un registro por cambio de etapa
  (`lead_status_changed` de la API de eventos, nombres de etapa como en
  `intranet_leads.stage`). `lib/crm-stage-sync.ts` corre en `syncCrmClient` después de
  los chats: completa 95 días hacia atrás, 8 páginas por corrida, borra lo de más de
  180; un fallo va a `secrets.stage_error`. Los chats se conservan 90 días
  (`KEEP_DAYS` de `lib/crm-chat-sync.ts`). Lo usa `crm_atencion` del agente y la card
  "Tiempo de respuesta por etapa" de la sub-solapa **Tiempos de respuesta**
  (`clientes/[id]/tiempos`, `tiempos/chat-monitor.tsx`; estaba al final de la solapa
  CRM y se pasó ahí el 2026-12-04): `replyTurns` + `turnStats` agrupados por la etapa del lead
  **al momento de escribir**, en el orden del embudo (`stage_order`). Ahí cuenta cada
  vuelta (el cliente escribe, una o varias veces seguidas, hasta que le contestan),
  no solo la primera respuesta a leads nuevos.
- Sub-solapas de Tracking sacadas del CRM (2026-12-04, solo equipo, área `crm`,
  claves `tiempos` / `ciclo` / `conversaciones` en `CLIENT_TABS`, apagadas en el
  panel interno): **Tiempos de respuesta** (arriba; solo Kommo), **Ciclo de venta**
  (`clientes/[id]/ciclo`) y **Conversaciones** (texto de los chats vía Chats API de Kommo; ver arriba).
  Ciclo de venta usa `leadJourneys` / `timeByStage` de `lib/crm-stages.ts`, la misma
  cuenta que `crm_tiempos_etapas` del agente: KPIs de duración promedio de una
  venta (de la creación del lead a la fecha de venta), promedio hasta perderse y
  cerradas, y la tabla de tiempo promedio en cada etapa, **solo de las ventas
  concretadas en el período** (pedido 2026-12-04; no las perdidas ni las abiertas)
  con todo su recorrido en el historial (reloj corrido); la card lo aclara. Columnas:
  etapa y promedio con barra (sin "Pasaron", sacada a pedido). No muestra las etapas
  que atiende un bot (`bot_stages` en los secrets del CRM, por cliente; solo Arteplac
  tiene bot: Leads Entrantes, Primer contacto y Primer contacto (web)).
  **Siempre promedio sin valores atípicos** (pedido 2026-12-04): `typicalMean` de
  `lib/crm-stages.ts`, criterio de Tukey (afuera lo que está a más de 1,5 IQR de los
  cuartiles; con menos de 4 valores, todos), y duraciones con "días" / "horas"
  escritos enteros (`longDuration` de la página, no `duration`): desde un día, solo
  días, redondeando para arriba si sobran más de 12 horas (26 días 17 horas → 27 días).
  Tiempos y Ciclo recortan por período (`PERIOD_TABS`), sin `loading.tsx` propio.
  Perdidas: `lost_stages` en los secrets del CRM, elegidas en `/crm/conectar` → card "Ciclo
  de venta" (`StageChoice` + `setCrmStageList`, que guarda `lost_stages` o
  `bot_stages` sin releer el CRM). Sin elegir, las que
  matchean `DEFAULT_LOST` de `lib/crm-stages.ts` (rechazada, perdida, descartada, no
  califica). La oportunidad se cierra al entrar a una de ellas; una marcada perdida
  por el CRM en otra etapa, al entrar a esa última etapa. Arteplac (pedido
  2026-12-04): RECHAZADA, Filtrados, NO CONTESTA (y Venta Perdida); con eso
  noviembre pasa de 30 a 407 cerradas.
- Cruces a mano venta → lead: `sale_links` en los secrets del CRM (número de proyecto
  → `external_id` del lead), para ventas de la planilla sin teléfono cuyo nombre no
  coincide con el del CRM. `syncSales` los aplica por encima de `matchSales` si la
  venta y el lead siguen existiendo. Sin pantalla: se cargan en la base. Arteplac:
  `2026-5072` (Emma Dhillon, sin teléfono en la planilla) → `26054299` (contacto
  Satnam en Kommo).
- Leads sin origen: `noSourceLabel(provider)` de `lib/crm-shared.ts`, que se pasa a
  `crmPeriod` / `salesPeriod`. En Kommo se llaman **"WhatsApp directo"** (en
  Arteplac todo entra por WhatsApp; pedido del usuario), en Odoo siguen "Sin origen".
- "Oportunidades por origen" (solapa CRM): las filas **Meta** y **Google Ads** usan
  los leads que reporta cada plataforma en el período (leads de `intranet_meta_daily`
  = KPI de la solapa META; conversiones de `intranet_gads_daily` = solapa GADS), no
  las oportunidades del CRM con ese origen (pedido del usuario). `sourcesWithAdLeads`
  de `lib/data.ts`: solo nombres exactos (`Meta`, `Google Ads`…; "Instagram" suelto
  puede ser orgánico), suma la fila si el CRM no la tiene, recalcula el % sobre el
  total de la card. No se muestra cuántas había en el CRM (pedido). Pide el área META
  (`seesMeta`); sin ella o sin la integración, la fila queda como en el CRM. El KPI
  "Oportunidades", el embudo, el agente y los reportes siguen contando el CRM.
- Alias de anuncios: `ad_aliases` en los secrets del CRM (`{ from, to, since }`):
  `syncCrmClient` guarda en `intranet_leads.ad` el nombre `to` para los leads con
  anuncio `from` creados desde `since` (`aliasAd` en `lib/crm-sync.ts`). Sin
  pantalla: se cargan en la base. Arteplac: "AD 1 - Testimonio Depto PH" →
  `ATP_COC_A01_D07_TESTIMONIAL_VID_V01_WEB02` desde 2026-10-20. Ese día se
  editaron en bloque WEB02 y tres anuncios "AD 1" (pausados, 0 impresiones desde
  entonces) y desde ahí los clicks de WEB02 llegan a la web con `ad_name` = "AD 1 -
  Testimonio Depto PH" (WEB02 trajo 83 leads según Meta y ninguno con su nombre en
  el CRM). Puede pasar lo mismo con `..._WEB09` (duplicado de `..._WEB08`).
  Segundo alias (2026-11-30, elegido por el usuario): `ATP_COC_A1_REMODELACION-FUNCIONALIDAD_CASAJULIAN_V01_WEB08`
  → `ATP_COC_P01_D02_V01_WEB08` desde 2026-10-20. WEB08 es copia del WEB07 de Casa
  Julián y WEB09 copia de WEB08: puede llevarse leads o ventas de WEB09.
- Ventas fuera del CRM: `sales_off` en los secrets del CRM (`salesOutsideCrm()` de
  `lib/crm-sync.ts`; sin efecto si hay `sales_sheet`). Se activa en
  `/clientes/[slug]/crm/conectar` → "Qué cuenta como venta ganada" → "Las ventas no
  se registran en este CRM" (`setCrmSalesOff`). El sync guarda como `open` lo que el
  CRM marca ganado y sin monto; la solapa CRM muestra Ganadas / tickets / ventas por
  origen como pendientes y saca esas columnas de vendedores y anuncios; Vista
  general, agente y reportes lo toman como "sin dato" (no 0). Amarante lo tuvo
  del 2026-11-26 al 2026-12-03; ahora usa `won_by_amount` (abajo).
  Con `sales_off`, `milestone_stage` (mismo formulario) reemplaza el KPI "Ganadas"
  de la solapa CRM por "Llegaron a "<etapa>"": oportunidades creadas en el período
  que están en esa etapa o pasaron por ella según `intranet_crm_stage_events`
  (`getStageReached` / `countReached` de `lib/crm-chats.ts`, con service_role
  porque la cuenta del cliente no lee el historial por RLS). Se compara con el
  período anterior solo si el historial lo cubre entero. Amarante: "Lead
  Calificado" (historial desde 2026-10-28).
- Ventas por monto: `won_by_amount` en los secrets del CRM (solo Kommo en la
  pantalla: "Qué cuenta como venta ganada" → "Ventas por monto"; sin efecto con
  `sales_off` o planilla). Además de las etapas ganadas, todo lead abierto con monto
  (Presupuesto nativo `price`, o el campo "Ticket" si existe) cuenta como venta. Fecha
  de venta: el `closed_at` si está en una etapa ganada; si no, la primera vez que el
  Presupuesto pasó de vacío a un monto (`readKommoAmountDates` de `lib/kommo.ts`,
  eventos `sale_field_changed`); si eso falla, la creación. Amarante (pedido del
  usuario, 2026-12-03): ganadas = "Logrado con éxito" + todo lead con Presupuesto,
  porque solo lo cargan con la venta confirmada.
- Historial de etapas de Odoo: va a la misma `intranet_crm_stage_events`
  (`syncOdooStages`, de `mail.tracking.value`), completo y sin la poda de 180 días de
  Kommo. Archivar (perdida) no cambia la etapa en Odoo: se guarda como entrada a
  `ARCHIVED_STAGE`, y al recuperarla, como salida con `to_stage` null.
