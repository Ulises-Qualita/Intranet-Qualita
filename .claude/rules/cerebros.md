---
paths:
  - "**/cerebros/**"
  - "lib/brains.ts"
---

# Cerebros

- Idea del usuario (2026-11-16): dos cosas distintas. (1) **Cerebros internos de
  Qualita**, uno por área del equipo (redes, SEO, web, pauta, branding,
  estrategia…), en la solapa Cerebros del panel interno (`/clientes/qualita/cerebros`).
  (2) Más adelante, una sección **Cerebro dentro de cada cliente**, alimentada por
  reuniones con el cliente, sus redes, mails, etc. Se empezó por (1).
- Cada cerebro se alimenta de información cargada a mano (PDF, MD, archivos,
  notas) y, más adelante, de grabaciones de reuniones (sin definir: grabaciones de
  Workspace / Meet o una herramienta como Read.ai). Con ese contexto y criterio se
  van a generar **skills** de cada área.
- Estado: **reuniones, documentos y notas se guardan** y Claude saca sus criterios
  (reuniones desde 2026-11-26; documentos y notas desde 2026-12-10, pedido: "que
  tanto los archivos como las notas que se suban, todo lo analice Claude y genere
  los criterios al igual que con las reuniones"). No inventar fuentes ni datos de
  muestra.
- **Documentos y notas** (Cargar información → Archivos / Nota, `brain-uploader.tsx`):
  mismo camino que una reunión. El texto se saca en el navegador
  (`extract-text.ts`: PDF, Word .docx, Markdown, texto, CSV y PowerPoint .pptx, este
  con un lector de zip propio + `DecompressionStream`; el .doc viejo no se puede leer
  y no se acepta, `DOCUMENT_ACCEPT`), `POST /api/cerebros/interpretar` con fuente
  `documento` o `nota`, `interpretMeeting` con instrucciones según el tipo
  (`systemPrompt(area, kind)`, `sourceKind` / `KIND_LABEL` en
  `brain-meetings-shared.ts`: un documento no tiene quién habló; una nota ya son
  criterios del equipo y se respeta su redacción), borrador en
  `intranet_brain_meetings` y revisión en `MeetingReview` (dice "Documento" o
  "Nota"). Sin fecha propia, un documento o una nota quedan con la del día de carga
  (la skill la usa para desempatar). Mínimo de texto por tipo (`MIN_TEXT`: reunión
  200 caracteres, documento 80, nota 20). Archivos de hasta 40 MB (`MAX_MEETING_FILE`, antes 20; pedido
  2026-12-14), para documentos y reuniones: el archivo no se sube, solo su texto. Archivos: se pueden soltar varios; van en
  **cola, de a uno**, cada uno con su revisión, y la lista dice en qué está
  (En espera, Leyendo, Claude está interpretando, Para revisar, Sumado al cerebro,
  Descartado o el error). Nota: "Analizar con Claude"; sumada se limpia, descartada
  queda para corregirla. Hace falta `docs/sql/2026-12-10-cerebros-documentos.sql`
  (suma `documento` y `nota` al check de `source`; sin él, el error lo pide). En
  "Criterios y aprendizajes" la pestaña "Reuniones" pasó a **"Fuentes"** (ícono por
  tipo) y el encabezado del área cuenta Fuentes / Reuniones / Archivos y notas.
- Reuniones (Etapa 1, carga manual por área; pedido: "en un futuro que se carguen
  solas dependiendo la nomenclatura de la reunión o quién participe" = Etapa 2,
  pendiente, con sugerencias para aceptar antes de cargar solas). Tabla
  `intranet_brain_meetings` (`docs/sql/2026-11-26-cerebros-reuniones.sql`, RLS sin
  políticas, service_role después de validar equipo con área `clientes`). En
  "Cargar información" → **Reunión** (`meeting-loader.tsx`), tres formas:
  archivo (el usuario exporta Claude meetings en **.md**, la recomendada; también
  .txt, .vtt/.srt, .docx con mammoth y .pdf con pdf.js; el texto se saca **en el
  navegador**, `extract-text.ts`, y al server viaja solo el texto), texto pegado, o
  **De mi calendario**: `getRecordedMeetings` lee los últimos 60 días del calendario
  de quien carga y muestra los eventos con Google Docs adjuntos (lo que deja Meet:
  transcripción y notas de Gemini; el usuario usa las dos); `readMeetingDocs` los
  exporta como texto desde Drive **como quien carga** (scope `drive`, el que ya
  tiene la delegación). `POST /api/cerebros/interpretar` → `interpretMeeting`
  (`lib/brain-meetings.ts`, structured outputs, tarea de IA `cerebro`, consumo
  `kind = 'cerebro'`): **solo criterios y aprendizajes del área** (pedido: "lo que
  quiero extraer son los criterios y aprendizajes, sobre todo del área del
  cerebro; el resto no es necesario": se sacaron resumen, decisiones, problemas,
  pendientes y frases), escritos como criterio reutilizable y autocontenido, más
  relevancia para el área y título / fecha / participantes para reconocerla. El
  export de Claude meetings (ejemplo en `docs/Meeting Notes - Nov 20.md`) es un
  resumen con "Action items", "Summary" y "Claude's notes", sin año ni
  participantes: la fecha sin año se toma como la más reciente pasada y los
  participantes salen de los @. Se guarda como `borrador` con el texto completo y
  `MeetingReview` la revisa (título, fecha, editar / sacar / agregar criterios);
  "Sumar al cerebro" la pasa a
  `guardada` y cerrar sin guardar borra el borrador. "Lo que sabe"
  (tarjeta **"Criterios y aprendizajes"**, `brain-knowledge.tsx`; pedido: "más
  lindos, no todo texto, tipo bullets") muestra en "Criterios" los de todas las
  reuniones del área como bullets: **cada criterio es un solo texto** (la regla en
  una o dos oraciones, con el porqué; pedido 2026-12-10: "sin título, los criterios
  son solo 1 texto"; antes era `{ title, detail }`), con la reunión y fecha de
  origen; en "Reuniones", de dónde salieron, con Borrar (ConfirmDialog). Para que
  no quede "larguísima" (pedido): cada lista tiene alto fijo (420 px) con scroll
  propio (clase `q-scroll`, barra de Qualita), cada criterio se ve en **un renglón** con "…" al final (pedido)
  y al tocarlo se ve entero con su origen, y la grilla va con
  `align-items: start` para no estirar la de criterios; la de **Cargar información sí se estira** al alto de la fila (`.brain-upload` con `align-self: stretch`, pedido: "que tenga el mismo alto que los criterios") y su contenido crece (zona de arrastre centrada, el texto pegado más alto). `parseInsights` lee también el formato viejo `{ title, detail }` y se queda con
  la regla (o el título si no había otra cosa). **Cada criterio se edita o borra a mano**
  (pedido 2026-12-10): al abrirlo aparecen Editar (el texto en el lugar,
  Guardar / Cancelar, Escape cancela) y Borrar (`ConfirmDialog`; la reunión
  queda cargada aunque se quede sin criterios). `updateBrainCriterion` /
  `deleteBrainCriterion` en `cerebros/actions.ts` (service_role después de
  validar equipo): ubican el criterio por reunión + posición en
  `insights.learnings` y confirman que siga siendo el texto que se veía; si otro lo cambió, piden recargar. Para la skill, editar uno cuenta como
  uno nuevo y uno borrado (`criterionKey`).
  **Agregar criterio** (pedido 2026-12-14: "debería dejarte agregar criterios"): en el
  encabezado de la card abre el mismo formulario arriba de la lista (`CriterionForm`,
  compartido con Editar); `addBrainCriterion` lo guarda como una fuente `nota` ya
  `guardada` con título "Cargado a mano", la fecha del día y ese único criterio, sin
  pasar por Claude (así tiene fecha para la skill y se borra desde Fuentes). En la
  revisión (`MeetingReview`) el botón "Agregar criterio" pasó al lado del título de la
  lista (abajo de una lista larga no se veía) y el nuevo toma el foco.
  **Importancia y orden** (pedido 2026-12-14: "deberían poder ordenarse por orden
  cronológico y por importancia"): cada criterio tiene importancia alta / media /
  baja en `insights.importance` (array paralelo a `learnings`, sin migración: es
  jsonb). La propone Claude al interpretar (en el schema cada criterio es
  `{ text, importance }`; alta = regla de base, media = buena práctica, baja =
  detalle) y se cambia a mano: en la revisión (`ImportancePicker` en cada
  criterio), al agregar o editar (`CriterionForm`) y con el criterio abierto en la
  card (`setBrainCriterionImportance`, se guarda al tocar). `parseInsights` le da a
  un criterio sin importancia propia (los de antes) la relevancia de su fuente, y
  filtra texto e importancia juntos (`tests/unit/brain-insights.test.ts`). Cada
  criterio muestra su marca de importancia aunque esté cerrado.
  **Orden por etapas** (pedido 2026-12-14: "no me refería a más recientes sino a
  orden cronológico, en branding el manual va por fases o entregas"; Branding tiene
  4 etapas, las 3 últimas entregables; "las cargo yo en cada cerebro"; "que se
  ordenen a mano"). Solo las áreas con `stages: true` en `BRAIN_AREAS` (por ahora
  Branding). Las etapas (`BrainStage`: id, nombre, entregable) se cargan con el
  botón **Etapas** de la card (`stages-dialog.tsx`: nombre, Entregable, subir /
  bajar, sacar) y se guardan en `intranet_settings`, fila `brain_stages` =
  `{ [área]: BrainStage[] }` (`saveBrainStages`, service_role después de validar
  equipo; `getBrainStages` en `lib/brain-meetings.ts`). Cada criterio guarda
  `insights.stage` (id de etapa o null) e `insights.position` (lugar a mano dentro
  de la etapa o null), arrays paralelos a `learnings`. La etapa se elige a mano
  (Claude no la asigna): en la revisión, al agregar o editar y con el criterio
  abierto (`setBrainCriterionStage`; al cambiar de etapa pierde su lugar y va al
  final). "Por etapa" (la vista por defecto en esas áreas) muestra una sección por
  etapa en orden (título fijo al scrollear, "Entregable"), y al final "Sin etapa"
  (ahí caen también los de una etapa borrada); dentro, primero los que tienen lugar
  a mano y después el resto por importancia. Subir / Bajar con el criterio abierto
  (`reorderBrainCriteria`: manda la etapa entera en el orden nuevo y guarda el
  lugar de cada uno, fuente por fuente, confirmando el texto). La otra opción es
  "Más importantes" (alta → baja y, dentro, los más nuevos); en las áreas sin
  etapas es el único orden y no hay selector. La skill recibe importancia y etapa
  de cada criterio: pone primero los de alta y, con etapas, arma "Cómo trabajamos"
  por etapa en orden. Cambiar solo la importancia, la etapa o el lugar no cuenta
  como criterio nuevo en "Desde esta versión" (`criterionKey` es del texto).
  **Ordenar arrastrando** (pedido 2026-12-14: "que sea más fácil ordenar tanto por
  importancia como por etapa"): la lista va en secciones siempre visibles (vacías
  también, son lugares donde soltar). "Por etapa": una por etapa + "Sin etapa";
  "Por importancia": Alta / Media / Baja (antes "Más importantes", lista plana).
  Cada criterio se arrastra de su manija (ícono `grip`, HTML5 drag and drop sin
  librerías): en etapas una línea con el degradado marca el lugar exacto y soltar
  ordena o pasa a otra etapa (`reorderBrainCriteria(items, stage)` guarda en una
  sola acción la etapa entera con su lugar y su etapa); en importancia, soltar en
  otra sección cambia la importancia. Todo se ve en su lugar nuevo al toque
  (`useOptimistic` sobre los cambios, dentro de una transición con
  `router.refresh()`) y "Guardando" en la barra; si falla, vuelve y avisa. En
  "Por importancia" al lado del texto va la etapa en vez de la marca de
  importancia. Sin arrastre (celular, teclado) siguen los controles del criterio
  abierto: importancia, etapa y Subir / Bajar. No usa el aro de básquet: eso es
  para soltar archivos.
  `drive_ids` marca en el calendario las "Ya cargadas".
- **De Notion** (2026-11-27, pedido: "tengo en notion una base de datos que es
  reuniones… en esas páginas están las transcripciones"; antes se descartó
  transcribir videos con Deepgram/AssemblyAI por ahora). Cuarta forma en
  `meeting-loader.tsx` (`NotionMode`, con buscador). La database es "Reuniones -
  Operaciones" (la otra "Reuniones" está vacía y sin fecha): se elige en
  `/admin/notion` (`NotionConfig.meetingsDataSourceId`) o, vacío, la primera con
  "reuni" en el nombre y una propiedad de fecha. Cada página es una nota de
  reunión de Notion AI: un bloque `meeting_notes` cuyo `children` trae
  `summary_block_id`, `notes_block_id` y `transcript_block_id` (cada uno un
  párrafo vacío con el texto en sus hijos; la transcripción no dice quién habla).
  `lib/brain-notion.ts`: lista los últimos 60 días por `created_time` (hasta 200);
  el título sale sin la mención de fecha que Notion AI le pega, la fecha de la
  propiedad Fecha o esa mención o `created_time`, participantes de las
  propiedades people, categoría del select. `POST /api/cerebros/interpretar` con
  `source: "notion"` y `pageId` lee el texto en el server **validando que la
  página sea de esa database** (el token ve todo el workspace).
- **Se elige la reunión entera, no sus partes** (2026-11-27, pedido: "se tendría
  que poder elegir la reunión en general, para calendario que elija solo 1 y
  para notion que elija la transcripción"; antes había checkboxes por documento
  / parte). Notion: solo la transcripción; si la página no tiene, resumen + notas
  + texto de la página (`readNotionMeeting`). Calendario: un documento,
  transcripción > notas de Gemini > el primero (`bestDoc` en `meeting-loader.tsx`;
  la ruta corta a uno). La fila dice qué documento se va a leer.
- UI de la carga de reuniones (mismo pedido: "mejorar la card, las scrollbars, un
  loader lindo, la search bar es horrible"): la fuente se elige con cuatro fichas
  con ícono (`.brain-sources`: Archivo, Pegar texto, Calendario, Notion).
  Calendario y Notion comparten `MeetingPicker`: buscador propio (`.brain-search`:
  lupa, contador de reuniones, borrar con ✕ o Escape, foco con anillo magenta) y
  lista `.brain-picks` con `q-scroll`, que llena el alto de la card (240–440 px):
  cada fila con la fecha en un cuadradito (día + mes), título, día de la semana /
  documento / participantes ("✓ Ya cargada" en verde al principio de esa línea) y
  el botón **Cargar** (pedido: "no sé si la palabra sería interpretar sino
  cargar al cerebro"; "Recargar", gris, si ya está), siempre visible y en su
  lugar: antes aparecía flotando al pasar el mouse y tapaba el texto. Mientras carga: `Spinner` de `components/loader.tsx` (anillo
  con el degradado que gira) y filas esqueleto con brillo
  (`brain-shimmer`); el spinner también en "Claude está interpretando" y al leer
  un archivo. Se guarda en `drive_ids` como
  `notion:<id>` (`notionRef`). Hace falta
  `docs/sql/2026-11-27-cerebros-reuniones-notion.sql` (suma `notion` al check
  de `source`).
- Tracking es un cerebro más (2026-11-30, séptima área): con cantidad impar, la última va
  debajo del cerebro (`.brain-card.bottom`) y las demás quedan en dos columnas iguales, sin
  achicarse (pedido: "las cards como estaban antes").
- Áreas: `BRAIN_AREAS` en `lib/brains.ts` (clave, nombre, descripción, ícono,
  qué material le sirve). Sumar un área = una entrada ahí; el mapa reparte las
  tarjetas en dos columnas para cualquier cantidad.
- Mapa (`cerebros/brain-map.tsx`, client): coordenadas de 1600 × 900, pero se
  muestra solo la franja `VIEW` (y 140–760, 1600 × 620; pedido: "arriba de la
  sección hay mucho espacio vacío") con el cerebro más chico (580 de ancho) y las
  tarjetas entre y 220 y 680. `.brain-map` (aspect-ratio) y `.brain-core`
  (porcentajes) en globals.css dependen de `VIEW` y `BRAIN`: cambiar los dos
  juntos. El mapa va **centrado verticalmente** en el alto que queda debajo de
  las solapas (`.brains-view` flex con `justify-content: center`, mínimo 40 px
  arriba; pedido: "un poco más de espacio arriba, que quede centrado"). **Sin
  título, descripción ni contadores arriba** (pedido). En el centro un **cerebro
  anatómico de perfil**: la lámina del Gray's Anatomy (1918) vectorizada en
  Wikimedia Commons, **dominio público** (`cerebros/brain-art.ts`, con el origen
  anotado; sin los colores de los lóbulos ni las referencias). Se dibuja en línea
  suave con el degradado de marca y **destellos que recorren un tercio de los
  surcos** todo el tiempo (se aceleran con una tarjeta activa), con el **isotipo de
  Qualita** (`/qualita-isotipo.png`) en un círculo al medio. Fue la opción C de
  cinco sobre ese dibujo (línea, volumen, destellos, partículas, regiones que se
  encienden). Antes se descartaron dibujos hechos a mano (vista desde arriba con
  lóbulos, perfil con surcos inventados) y otros generados (surcos de ruido,
  nube de puntos, low-poly): "no se ve real". Los puntos de entrada de las
  fibras (`ENTRY`) se midieron sobre el contorno real. Cada tarjeta se une al
  cerebro con una **fibra limpia** (`fiber`): sale de un puerto (anillo con punto)
  apenas afuera del borde de la tarjeta, curva con manijas proporcionales a la
  distancia (fijas hacían un rulo en la tarjeta del medio) y al llegar al
  contorno **sigue por los surcos reales que pasan cerca** (`BRAIN_ROOTS` en
  brain-art.ts: 2–3 tramos por punto de entrada, medidos sobre los surcos con
  Chrome headless, hasta ~120 unidades hacia el centro), con un empalme suave y
  un punto que late al final de cada tramo (pedido: "que se conecten más
  armónicamente con las líneas dentro del cerebro"; antes era un abanico de
  raíces genéricas). Una señal brillante (tramo de `stroke-dasharray` con
  `pathLength` 1000) recorre la fibra y sigue por el tramo más largo hasta
  adentro del cerebro. Si cambian `ENTRY` o el dibujo, hay que volver a medir
  `BRAIN_ROOTS`. Las fibras van **encima** del
  cerebro (`.brain-links` con z-index 1) y debajo de las tarjetas (z-index 2).
  Antes hubo: curvas punteadas con puntos, "cuentas" de mielina y neuronas con
  cuerpo y dendritas a mitad de la línea ("raras ahí en medio"). Al pasar por
  una tarjeta se enciende su fibra y el resto se atenúa. Las tarjetas miden 23%
  con `box-sizing: border-box`; `LEFT_ANCHOR` (432 = 27% de 1600) es su borde y
  tiene que cambiar con ese ancho. ≤ 1180 px: sin fibras, cerebro arriba y
  tarjetas en grilla.
- Cada tarjeta del mapa dice cuántas fuentes guardadas tiene el área
  (`countBrainSources`, 2026-12-17; antes era un 0 fijo). Si no se pudo leer, no dice nada.
- Para revisar el dibujo sin levantar la app: renderizar `BrainMap` con jiti +
  `react-dom/server` a un HTML con `globals.css` y sacarle captura con Chrome
  headless (así se ajustó).
- Pantalla de un área (`cerebros/[area]/page.tsx`): volver + saltar a otra área,
  encabezado con fuentes / reuniones / archivos y notas (pedido;
  antes era skills),
  solapas Cerebro / Biblioteca (`brain-tabs.tsx`, ver `skills.md`). En Cerebro: la
  **skill principal** arriba, "Lo que sabe", "Cargar información"
  (`brain-uploader.tsx`: reunión, archivos o nota) y Reuniones automáticas (próximamente).
- **Skill descargable** (2026-11-26, pedido: "armar la parte de generar el skill descargable"): `BrainSkillCard` (`[area]/brain-skill.tsx`) → `POST /api/cerebros/skill` → `generateBrainSkill` (`lib/brain-skills.ts`, tarea de IA `cerebro`, consumo `cerebro`): Claude escribe un **SKILL.md** (formato Agent Skills: frontmatter `name` = `qualita-<área>` y `description` con cuándo usarla; cuerpo en rioplatense con "Cómo trabajamos" por tema, "Antes de entregar" en checklist y "Cuando hay dudas") **solo con los criterios guardados** del área (con su fecha: si se contradicen, gana el más reciente; sin nombres de personas, clientes ni reuniones). Hacen falta al menos `MIN_SKILL_CRITERIA` (3). Cada generación es una versión nueva en `intranet_brain_skills` (`docs/sql/2026-11-26-cerebros-skills.sql`, RLS sin políticas) con cuántos criterios y reuniones usó; la tarjeta muestra la última (vN, fecha) y, comparando `criteria_keys` (huella de cada criterio, `criterionKey`) con los de hoy, avisa "Desde esta versión: N criterios nuevos y M borrados" (editar uno cuenta como los dos). Una sola skill por área: generar de nuevo la reescribe entera con todos los criterios vigentes; lo instalado en Claude no se actualiza solo. Descargas en el navegador (pedido: el botón principal baja el **.md**): "Descargar .md" baja `SKILL.md`; "Ver" abre el SKILL.md en un modal con cómo instalarlo y "Descargar .zip" (`qualita-<área>/SKILL.md`, `lib/zip.ts`, zip sin comprimir hecho a mano, probado con Expand-Archive), que es lo que pide Claude (Configuración → Capacidades → Skills).
- Estilos: bloque "Cerebros internos de Qualita" al final de `app/globals.css`
  (clases `brain-*` / `brains-*`).
