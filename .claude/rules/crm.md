---
paths:
  - "lib/crm*.ts"
  - "lib/kommo.ts"
  - "lib/odoo.ts"
  - "lib/sales-sheet.ts"
  - "lib/quotes.ts"
  - "lib/pending-quotes.ts"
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
- Facturación en el Recorrido de la inversión (Vista general, pedido 2026-12-22): pesos +
  dólares pasados al blue del día de cada venta, el mismo total que el objetivo de
  facturación, con el detalle por moneda debajo; el retorno usa ese total. En un rango
  de más de 100 días van aparte. La solapa CRM sigue sin sumar monedas.
- Cotizaciones de la misma planilla (Arteplac, pedido 2026-12-22): cada fila de la
  pestaña Cotizaciones, confirmada o no, se guarda en `intranet_crm_quotes`
  (`docs/sql/2026-12-22-cotizaciones-planilla.sql`, sin nombre del cliente) en el
  mismo sync (`readQuotes`, `saveQuotes`; un fallo va a `secrets.quotes_error` y no
  toca las ventas). Lógica en `lib/quotes.ts`, por **fecha de cotización**. En Vista
  general: card "Cotizaciones" (realizadas, total estimado, sin definir, terminaron en
  venta) y un paso en el Recorrido de la inversión; la ve también el cliente.
  "Terminaron en venta" = cotizadas en el período y ya confirmadas, con su % debajo,
  también con el mes en curso (pedido); no son las ventas del período (3 contra 7 en
  diciembre), y la nota dice cuántas de esas se cotizaron en el período y cuántas antes. Los dólares
  van al blue del día de cada cotización (solo mes calendario; si no, aparte). Un
  monto de más de U$D 100.000 son pesos en la columna equivocada (`QUOTE_USD_MAX`):
  la cotización cuenta, esos dólares no.
- Una fila sin número ni precio y sin definir es un "presupuesto por hacer"
  (`isToDo`; en la planilla, Estado Pendiente o En proceso): no cuenta en realizadas,
  total ni sin definir; se avisa en la nota y va al final de "Ver pendientes".
- "Ver pendientes" en la card Cotizaciones (pedido 2026-12-22; también para la cuenta del cliente): las del
  período sin confirmar ni rechazar, de mayor a menor monto, con la nota del vendedor
  ("Respuesta del Cliente"), la etapa del lead, quién escribió último y "Abrir
  conversación en Kommo" (va al lead en Kommo, no a la solapa Conversaciones; pedido). `GET /api/cotizaciones`
  (equipo) y `/mi-empresa/cotizaciones` (cliente, con service_role y el id de
  `getClientZone`) → `lib/pending-quotes.ts`. Nombre, nota y
  lead van en `intranet_crm_quote_details` (`docs/sql/2026-12-22-cotizaciones-pendientes.sql`),
  sin política para la cuenta del cliente (por eso service_role). El lead se
  busca en el sync con `matchSales`: por nombre encuentra ~40 % (medido: 20 de 20
  coinciden con el teléfono); si suman una columna Teléfono en Cotizaciones, se usa
  primero sola.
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
  todo) y 200 s al preparar el chat de "Analizar con agente". Sin Chats API se saltea solo; un fallo va a
  `secrets.message_error`. El hilo de la solapa se sigue leyendo en vivo.
- **"Analizar con agente"** (solapa Conversaciones, área CRM) es un **chat**
  (pedido 2026-12-11: "quitemos todo el análisis… que aparezca una caja de chat,
  como si fuera otro agente, solo con contexto del cliente"). Reemplazó al informe
  por tandas del 2026-12-10 (patrones, tablero `.cr-*`, foco, "Análisis
  anteriores"): se borraron `lib/conversation-analysis.ts`,
  `lib/conversation-report.ts` y `conversation-report-view.tsx`; la tabla
  `intranet_conversation_analyses` queda en la base sin uso. Se mantiene el
  **criterio del cliente** (`intranet_conversation_criteria`, botón "Criterio del
  cliente"). Todo en `lib/conversation-chat.ts`:
  1. `POST /api/conversaciones/preparar` (SSE, 300 s) → `prepareConversations`:
     completa de Kommo los mensajes del período (hasta 200 s; si no alcanza, corta y
     pide volver a tocar el botón) y fija un corte `snapshot` (ahora). Devuelve
     cuántas conversaciones y mensajes, y los `refs` (`C<n>` → conversación).
  2. `POST /api/conversaciones/chat` (SSE) → `askConversations`: cada pregunta
     manda la charla entera (no se guarda; vive en `conversation-chat.tsx`) y el
     server vuelve a armar el texto de todas las conversaciones del período y el
     filtro **hasta el corte** (`buildCorpus`, determinista: orden por primer
     mensaje, mismos `C<n>`), que va en el prompt del sistema con
     `cache_control` de **1 hora** (`ttl: "1h"`; pedido 2026-12-11, con 5 min una
     pausa para leer volvía a pagar todo): la primera pregunta paga la escritura
     (2x la entrada, ~USD 2,4 un mes de Arteplac con Opus 5.5), las siguientes
     dentro de la hora la leen (~USD 0,06) y renuevan el plazo. `costOf` cobra
     aparte la escritura de 1 hora (`cacheCreation1h`). Arteplac, un mes ≈ 13.000 mensajes ≈ 300.000
     tokens; tope `MAX_CORPUS_CHARS` (2,4 M caracteres, ~700.000 tokens): más que
     eso pide acotar con el filtro. Conversación de más de 30.000 caracteres: principio
     y final.
  **Con todos los datos del cliente** (pedido 2026-12-11: le preguntaron de qué
  anuncios vienen los leads que más avanzan y no podía saberlo): cada conversación
  lleva en el encabezado su oportunidad (`leadText`: estado, creación, origen,
  anuncio, monto, etiquetas; cruce `Conversation.leadId` = `Lead.external_id`) y
  el texto arranca con el orden del embudo (`stage_order`). Además el chat es un
  loop con las herramientas del agente (`toolsFor(profile, cliente)`: las de las
  áreas de quien pregunta, sin `listar_clientes` ni `equipo`, y con `cliente`
  forzado al de la solapa), hasta 8 vueltas; la caja muestra qué consulta
  (`TOOL_LABELS`).
  Alcance: el filtro de la lista al tocar el botón (queda fijo en esa charla;
  tocar de nuevo vuelve a preparar). Claude cita `C12` y el chat lo muestra como
  el nombre del lead, clickeable: abre esa conversación en el Inbox (`RichText`
  del agente con `refs`). Canal de cada conversación como antes (abajo); las de
  etapas excluidas o "equipo interno"/"proveedor" van marcadas "No es un cliente".
  Modelo y esfuerzo: tarea `conversaciones` en `/admin/modelos`; consumo
  `conversaciones` (una fila por pregunta). `fallbacks: "default"`.
  **Por dónde llegan** (pedido 2026-12-10, 4 canales): lo calcula el código, no
  Claude (`lib/conversation-channels.ts`): el primer mensaje del cliente con el
  texto precargado de un link ("Me contacto desde la web…" → Formulario web, "...
  desde el perfil de Instagram" → Instagram, "... de Facebook" → Facebook), buscado
  en todo lo guardado y no solo en el período; sin precargado, un chat con origen
  `instagram_business` (mensaje directo de Instagram) cuenta como Instagram y el
  resto es WhatsApp directo. Arteplac, diciembre: 71 web, 35 Instagram (25 DM + 10
  precargado), 0 Facebook, 67 WhatsApp directo y 17 de "Equipo interno". El texto
  precargado de Facebook no se vio todavía: se asumió "Me contacto desde el perfil
  de Facebook".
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
- Configuración cargada a mano en los secrets (alias, `sale_links`, etapas): el sync
  tarda hasta un minuto y al final guardaba los secrets **leídos al arrancar**, así
  que pisaba lo cargado mientras corría. Pasó con Arteplac: se perdieron
  `ad_aliases`, `sale_links` y `lost_stages`; se volvieron a cargar el
  2026-12-15. Desde ese día `syncCrmClient` relee los secrets al final y
  solo escribe sus campos (`stage_order`, `synced_at`, errores, `sales_stats`).
  Reconectar el CRM (`connectCrm`, Odoo y Kommo) sí borra todo: guarda solo las
  credenciales.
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
- Anuncio corregido por lead: `ad_overrides` en los secrets del CRM (`external_id`
  → nombre actual en Meta), gana sobre el CRM y `ad_aliases`. Sin pantalla. Causa
  (confirmada 2026-12-16 con el export de n8n y los `url_tags` de Meta): los
  anuncios usan `ad_name={{ad.name}}`, pero Meta completa la variable con el nombre
  que tenía el anuncio **al publicarse o duplicarse** (y lo mismo `{{adset.name}}`);
  si después se renombra, sigue llegando el viejo. Así WEB09 llega como el WEB08
  viejo, WEB14 como WEB11, RTG05 como RTG04 y el de RTG 04 como "…RTG03 - Copia".
  Un alias no alcanza cuando el original y la copia corren a la vez. Lo que no
  cambia es el id del conjunto (`utm_term`), que viaja en la URL de la página; n8n
  no lo guarda en Kommo. Arteplac: 27 leads del 2 al 15/12/2026, resueltos con el
  export de n8n (conjunto → su único anuncio, o el del mismo nombre sin "- Copia";
  el conjunto de WEB02 tiene 6 anuncios pero en diciembre solo entregó WEB02, así
  que sigue con el alias). Del 1/12 no hay export (n8n guarda ~14 días). Para
  que no haga falta: los envíos del formulario que manda n8n (abajo) lo
  resuelven solos desde el 2026-12-16.
- Fecha de venta corregida por lead: `won_overrides` en los secrets del CRM
  (`external_id` → YYYY-MM-DD), gana sobre el historial de etapas. Sin pantalla; sin
  efecto con planilla. Cambiar solo `intranet_leads.won_at` no alcanza: el sync lo
  vuelve a calcular. El número del proyecto está en el nombre de la oportunidad de
  Odoo; la intranet muestra `partner_name`, que puede no tenerlo. Disegno Milano
  (pedido 2026-12-17): `3252` (7598 Quirolo) → `2026-12-01`; en Odoo pasó a ganada
  el 30/11. Y (pedido 2026-12-21, "no es de diciembre") `3202` (7597 Arq. Basso) →
  `2026-11-30`: sus pedidos se confirmaron ese día y pasó a ganada el 2/12. `2267` (7514 Lay
  Denise y Diego) → `2026-12-11`: el ticket ($573.542) es de un agregado confirmado
  ese día; la compra original (31/8, $7.289.392) no queda contada, a pedido.
- **Envíos del formulario web** (pedido 2026-12-16, sin tocar Kommo): n8n manda
  cada envío a `POST /api/webhooks/formulario` (`Authorization: Bearer
  FORM_WEBHOOK_SECRET`, público en `proxy.ts` bajo `/api/webhooks/`), con el
  slug del cliente, el id del envío, la fecha, la URL de la página con su query y
  el id del lead que completó (o null si no lo encontró). Se guarda en
  `intranet_form_submissions` (`docs/sql/2026-12-16-envios-formulario.sql`) **sin
  nombre, teléfono ni mail** (`parseSubmission` de `lib/form-submissions.ts` descarta
  todo lo demás). Dos usos:
  1. El anuncio del lead: `syncCrmClient` resuelve el conjunto del envío
     (`utm_term` = id del conjunto) contra `intranet_meta_ads.adset_external_id`
     (lo guarda el sync de Meta) con `adFromAdset`: el anuncio del conjunto que
     se llama como el que llegó (sin "- Copia"), si no el único con entrega ese
     día, si no el único del conjunto. Orden: `ad_overrides` > envíos > CRM con
     `ad_aliases`. Solo a leads creados después del envío o hasta 15 min antes
     (`LEAD_BEFORE_SUBMISSION_MS`): un cliente viejo que vuelve a completar el
     formulario no cambia el anuncio de su lead original.
  2. "No envió WhatsApp" en la tabla de la solapa META (ver `.claude/rules/meta.md`).
  Arteplac: cargado el export de n8n del 2 al 15/12/2026. Pendiente: un envío
  sin lead donde la persona escribió después de los 150 s que espera n8n queda
  como "No envió WhatsApp" aunque el lead exista.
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
  **En Odoo** (2026-12-21, pedido para Disegno Milano: "todos los leads que tengan el
  campo Ticket deben contar como ventas", aunque los dejen en una etapa no ganada)
  cuenta solo la propiedad "Ticket" (`hasTicket`; el ingreso esperado no, y un "0"
  tampoco); las archivadas siguen como perdidas. Odoo no registra cuándo se carga el
  ticket: `ticketSaleDate` (crm-shared.ts) usa la fecha más vieja entre la entrada a
  una etapa ganada y la ya guardada en `won_at`; sin ninguna, el día en que el sync
  lo vio por primera vez o, si ya lo tenía, la creación. Así una venta contada no
  cambia de mes cuando después la mueven de etapa. `won_overrides` sigue ganando.
  Con esto activo, la card Ventas de Vista general dice "N con ticket cargado"
  (`crm.tickets`, monto mayor a 0) en vez de "de N oportunidades" (pedido 2026-12-21).
- Ventas solo de leads nuevos: `sales_since` en los secrets del CRM (YYYY-MM-DD,
  hora argentina; sin pantalla, se carga en la base). En `syncCrmClient`, después
  de que las ventas se salvan de las exclusiones, un lead ganado creado antes de
  ese día vuelve a quedar excluido (`before_start`): no cuenta en la solapa CRM,
  Vista general, portal, agente ni reportes. Amarante: `2026-11-01` (pedido
  2026-12-15: "solo las ventas de leads que entraron al CRM después de
  noviembre", con noviembre incluido); eran 2 de 11 ventas (una de noviembre y
  una de diciembre).
- Montos del CRM en dólares: `amounts_usd` en los secrets del CRM (sin pantalla, se
  carga en la base; sin efecto con planilla). Solo cambia cómo se muestran: el sync
  sigue guardando el Presupuesto en `amount`. En la solapa CRM (`cash` de
  `crm-view.tsx`: tickets, vendedores, ventas por origen, últimas oportunidades;
  anuncios y videos con `toUsd`, que pasa `ticketTotal` a `usdTotal`) y en Vista
  general (Facturación en U$D, sin la relación con la inversión, que es en pesos; el
  objetivo la pasa a pesos al blue como las ventas en dólares de la planilla).
  Agente, reportes y alertas todavía lo leen como pesos. Silvana Ciucci (pedido
  2026-12-15: "siempre van a ser u$d").
- Historial de etapas de Odoo: va a la misma `intranet_crm_stage_events`
  (`syncOdooStages`, de `mail.tracking.value`), completo y sin la poda de 180 días de
  Kommo. Archivar (perdida) no cambia la etapa en Odoo: se guarda como entrada a
  `ARCHIVED_STAGE`, y al recuperarla, como salida con `to_stage` null.
