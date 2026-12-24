# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

@AGENTS.md

---

## Notas para Claude Code (complementan AGENTS.md)

Las notas de cada integración o solapa (Meta, Clarity, Notion, Agente, Foro, Manual de marca,
Reuniones, Drive, Reportes, Google Ads, CRM, Social Listening, Portal/Hitos, SEO, GA4/GTM, Alertas, Esbirrillos, Vendedores, IT) están en
`.claude/rules/*.md` y se cargan solas al tocar los archivos de esa función.
Al documentar algo nuevo de una de ellas, agregarlo ahí y no acá.

### Comandos

```bash
npx tsc --noEmit # chequeo de tipos
npm test         # unitarios (Vitest), tests/unit: lógica pura de lib/
npm run test:e2e:login # guarda una sesión del equipo para los E2E (login a mano)
npm run test:e2e # E2E (Playwright + axe), tests/e2e, en el 3000
```

- `tests/e2e/publico`: sin sesión (login, redirecciones del proxy, APIs protegidas,
  callback de OAuth, cabeceras, accesibilidad, móvil).
- `tests/e2e/equipo`: con una sesión real. Google no deja loguearse en el navegador de
  Playwright, así que `scripts/e2e-login.mjs` abre el Chrome instalado (perfil temporal),
  uno entra a mano y se guarda `playwright/.auth/equipo.json` (en .gitignore: tiene
  tokens). Sin ese archivo esta parte no corre. `sesion.setup.ts` refresca la sesión una
  vez por corrida y la vuelve a guardar (Supabase rota el refresh token; varios tests
  con el viejo pueden cerrar la sesión). **Solo lectura**: corren contra la base real;
  recorren siguiendo links, nunca botones (Salir es un form). Un test nuevo ahí no puede
  guardar, borrar ni llamar al agente.
- Puerto 3000 porque Supabase solo devuelve el login de Google a URLs permitidas
  (`APP_URL`). Si ya hay un server ahí, lo usa. Mejor contra `next build` + `next start`
  (`E2E_BASE_URL=http://localhost:3000`): en `next dev` cada ruta compila al entrar y el
  recorrido de ~40 pantallas no entra en el timeout.
- El chequeo de errores ignora recursos de otros dominios que fallan (miniaturas
  firmadas de Meta vencidas, que la pantalla ya cubre con un ícono).
- Los unitarios fijan el reloj (`vi.setSystemTime`): no usar la fecha real.

### Estado real del repo (vs. lo planificado en AGENTS.md)

- Versiones: **Next.js 16.3**, **React 19.2**, **Tailwind CSS v4** (vía
  `@tailwindcss/postcss`, sin `tailwind.config`), TypeScript, `@supabase/ssr`.
- **No usar datos placeholder.** Lo que todavía no tiene tabla o integración se muestra
  como "Pendiente" / "No conectado" (`EmptyState`, `KpiLocked`, `ConnectState` en
  `components/ui.tsx`).
- Auth (login Google, solo `@qualita.studio`), con el dominio validado en tres lugares:
  - `proxy.ts`: refresca la sesión (`getClaims`) y redirige a `/login`.
  - `app/auth/callback/route.ts`: canjea el code y cierra la sesión si el dominio no es válido.
  - `app/(app)/layout.tsx`: segunda barrera, más la pantalla "Cuenta sin acceso" si el
    perfil no existe o está inactivo.
  - "Equipo" no es solo el mail: `isStaffClaims` (`lib/auth-shared.ts`) exige mail del
    dominio + proveedor Google en `app_metadata` + sesión abierta por OAuth (`amr`).
    Motivo (revisión de seguridad 2026-12-09): Auth tiene abierto el registro con mail
    (lo usan las cuentas de clientes) y con la anon key cualquiera podía registrarse
    como `x@qualita.studio` y entrar como equipo. El callback además pide el `hd` de
    Google (cuenta del Workspace) y no acepta `next` con `//` ni `\`. Nunca decidir
    "es del equipo" con `isQualitaEmail` solo. Trigger del perfil:
    `docs/sql/2026-12-09-perfil-solo-google.sql`.
  - Miembros externos (sin mail del dominio, 2026-12-10): los da de alta un admin en
    `/admin` (`addMember`), eligiendo si entran con Google o con mail y contraseña. El
    modo va en `app_metadata.intranet_staff` (`"google"` | `"password"`, solo lo
    escribe service_role) e `isStaffClaims` exige que la sesión (`amr`) se haya
    abierto por ese modo; sin `amr` no pasan. Entran por el mismo `/login`: Google
    por el callback (el `hd` se pide solo a los del dominio), contraseña por
    `signInWithPassword`, que los manda a `/` en vez de `/mi-empresa`. La contraseña
    se muestra una vez al crearla y con "Nueva contraseña" (`setMemberPassword`);
    no se guarda copia. Un mail de una cuenta de cliente no se puede dar de alta.
  - Borrar un usuario del equipo (`/admin`, "Borrar" en su fila; pedido 2026-12-14):
    `deleteMember`. Auth es compartido con el otro app (que solo usa Google
    `@qualita.studio`), así que depende del mail: externo (Google o contraseña) → se
    borra de Auth y se puede volver a dar de alta; `@qualita.studio` → solo el perfil y sus
    asignaciones (si vuelve a entrar con Google, el callback le crea un perfil nuevo
    con los accesos por defecto: para cortarle el acceso, Desactivar). No se puede
    borrar a uno mismo ni una cuenta de cliente. `addMember` reusa una cuenta externa
    que ya existe en Auth (también con contraseña: se la pone), por ejemplo la de un
    externo borrado antes de este cambio; solo una de `@qualita.studio` no recibe
    contraseña.
  - Cabeceras de seguridad (X-Frame-Options, HSTS, nosniff, Referrer-Policy,
    Permissions-Policy) en `next.config.ts`. Sin CSP global: hay rutas con CSP propia
    (reportes en sandbox, SVG del manual de marca).
- Permisos: `lib/auth.ts` (`getSession` memorizado por request, `getAreaSession(area)`)
  + `lib/auth-shared.ts` (`canAccess`, `AREAS`; sin imports de server, usable en proxy
  y cliente). Cada página valida su área y renderiza `<NoAccess />` si no corresponde.
- Esquema real en Supabase (ya creado, más amplio que AGENTS.md): `intranet_clients`
  (slug usado en las URLs `/clientes/[slug]`), `intranet_client_integrations`
  (provider/connected), `intranet_client_assignments`, `intranet_tasks`,
  `intranet_meta_daily`, `intranet_meta_ads`, `intranet_crm_snapshot`, `intranet_leads`,
  `intranet_integration_secrets`; RPC `intranet_is_admin`, `intranet_has_area`.
  Inspeccionar columnas vía el OpenAPI de PostgREST antes de asumir nombres.
- Logos de clientes: bucket público `intranet-client-logos` (PNG/JPG/WebP, 2 MB), un
  objeto por cliente con nombre = `client.id`, sin columna en la tabla. La subida va del
  navegador a Storage con una URL firmada (`createLogoUpload` en
  `app/(app)/clientes/actions.ts`); constantes en `lib/logos.ts`.
- Datos: todo sale de Supabase vía `lib/data.ts` (nada se guarda en el front salvo el
  tema en `localStorage`). Clientes, tareas, métricas Meta, snapshot CRM y leads se leen
  con la sesión del usuario (RLS). `getTeam()` usa service_role (llamar solo después de
  validar acceso). Formato es-AR en `lib/format.ts`. Si una tabla no tiene filas, se
  muestra un estado "Sin datos"; nunca valores inventados.
- Escrituras: Server Actions en `app/(app)/clientes/actions.ts` y
  `app/(app)/admin/actions.ts`, con el cliente de sesión para que RLS vuelva a validar.
  Excepción: `addMember` usa service_role para crear el usuario en Auth, porque Auth es
  compartido con el otro app.
- Administración en solapas con ruta propia, en el grupo `app/(app)/admin/(tabs)/`:
  `/admin` (Usuarios y accesos), `/admin/cuentas` (Cuentas de clientes, solo rol
  admin), `/admin/criterio` (Criterio de pauta, ver `.claude/rules/meta.md`),
  `/admin/gastos` (bento del gasto de IA) y `/admin/modelos` (modelo y esfuerzo de
  cada uso de Claude). Mismo esquema que el panel del cliente: el `layout.tsx`
  del grupo dibuja el `Topbar` y la barra (`admin-tabs.tsx`, con las clases
  `client-tabbar` / `client-tab`), las páginas no dibujan `Topbar` y el `loading.tsx`
  usa `TabSkeleton`. `/admin/notion` queda fuera del grupo. Las acciones de cuentas
  revalidan `/admin/cuentas`. Cuentas de clientes: varias por empresa, una por persona
  (`docs/sql/2026-10-19-varias-cuentas-por-cliente.sql` saca el unique de
  `client_id`); la tabla tiene una fila por cliente y "Ver usuarios" abre un modal
  con sus cuentas y acciones (los modales de cada acción se abren encima). "Ver acceso" muestra la contraseña
  actual a pedido; Auth guarda solo el hash, así que la intranet guarda una copia
  cifrada (AES-256-GCM, `lib/client-passwords.ts`, tabla sin políticas
  `intranet_client_passwords`, `docs/sql/2026-10-19-claves-clientes.sql`) al crear o
  cambiar la contraseña. Las cuentas anteriores no la tienen: se genera una nueva.
- Puesto (`intranet_profiles.job_title`, `docs/sql/2026-09-26-perfil-puesto.sql`):
  texto libre que define el admin en `/admin` (Diseñador/a, Project manager…), **solo
  para mostrar**; los permisos siguen siendo `role` + `areas`. `getTeam()` lo expone
  como `jobTitle` y selecciona `*` para no romper si la columna todavía no existe.
- Visibilidad de clientes: un miembro ve **solo los clientes que tiene asignados**
  (`intranet_client_assignments`); un admin ve todos y la cuenta de un cliente, su
  empresa. Lo aplica la RLS con políticas `restrictive` (se suman con AND a las que
  ya hay) sobre `intranet_clients` y cada tabla con `client_id`, vía
  `client_id = any((select intranet_visible_client_ids())::uuid[])`
  (`docs/sql/2026-10-20-clientes-asignados.sql`). Una tabla nueva con `client_id`
  tiene que sumarse a esa lista. No usar `intranet_can_see_client(client_id)` en
  una política: corre por fila y en tablas grandes (chats del CRM) da timeout 57014. Las Server Actions que
  escriben con service_role validan con `canManageClient(clientId)`
  (`app/(app)/clientes/actions.ts`), no solo con el área. `addClient` asigna a quien
  crea el cliente (si no es admin), porque si no, no lo vería.
- Panel interno de Qualita (pedido: "como un cliente, pero separado porque es
  interno, con todas las solapas por ahora"): una fila de `intranet_clients` con
  `internal = true` (`docs/sql/2026-11-13-cliente-interno.sql`, la crea con slug
  `qualita`). Usa las rutas y solapas de cualquier cliente (`/clientes/qualita`),
  pero `getClients()` la excluye (sidebar de clientes, Inicio, Administración,
  agente) y `/clientes` y `/equipo` la filtran; se llega por la entrada "Qualita"
  de la zona Qualita de la sidebar (`getInternalClient()`, prop `studio`). Sin logo subido usa el isotipo
  de la intranet (`/qualita-isotipo.png`), también como ícono de esa entrada. La RLS
  lo deja ver a **todo el equipo** (perfil activo), asignado o no, y nunca a las
  cuentas de clientes: `intranet_visible_client_ids()` le suma el interno a
  cualquier perfil activo (`docs/sql/2026-11-16-interno-todo-el-equipo.sql`). Las
  páginas siguen pidiendo el área `clientes`. Solapas propias
  (`lib/client-nav.ts`, `teamNav`; ahí vive también el catálogo `CLIENT_NAV` del
  panel del equipo): sin Vista general (la entrada redirige a la primera solapa: Web, y después GTM),
  sin META, GADS, CRM, Reuniones, Repositorio, Guías, Reportes ni Calendario (`INTERNAL_OFF`;
  `TeamTabGate` las redirige si se entra por URL), y con **Redes** y **Cerebros**
  (`clientes/[id]/redes` y `/cerebros`, solo para el interno; Cerebros ya tiene
  su interfaz, ver `.claude/rules/cerebros.md`). Redes sigue con el
  cartel `WorkInProgress` (`components/work-in-progress.tsx`, una grúa de obra en línea que sube y baja un bloque, y "IT ya está trabajando en esta sección").
  Su solapa Equipo es **la pantalla Equipo del estudio** (`StudioTeam` en
  `app/(app)/equipo/studio-team.tsx`: tarjetas con puesto, en línea, rol y clientes
  asignados, ordenadas por importancia del puesto con `jobRank`: founders,
  directores, responsables/managers, resto), con el área `equipo`. Quien ve el
  panel interno ya no tiene "Equipo" en la sidebar y `/equipo` lo redirige ahí;
  quien no lo ve (no asignado) sigue con `/equipo` como antes.
- Objetivo de facturación (Vista general; lo ve también la cuenta del cliente, pero
  "Editar objetivo" solo aparece con `internal`): un monto en pesos por mes en `intranet_clients.billing_goals`
  (`docs/sql/2026-11-02-objetivo-facturacion.sql`), cargado a mano con "Editar
  objetivo" (`saveBillingGoal`). Un mes sin objetivo propio hereda el del último mes
  cargado antes (`goalFor` en `lib/billing-goals.ts`). Se compara con la facturación
  del recorrido, con los dólares pasados a pesos al **blue** de venta (pedido 2026-11-30; las alertas siguen con el oficial),
  **cada venta a la cotización del día en que se cerró** (pedido 2026-12-15; `convertUsdSales`: confirmación en la
  planilla, `saleDay` en el CRM; antes era una sola, la del último día del período). `lib/usd-rate.ts`:
  dolarapi.com hoy, argentinadatos.com para el cierre de un mes pasado); con un rango
  que no es un mes calendario no se muestra.
- Pestaña Equipo de cada cliente (`/clientes/[slug]/equipo` y `/mi-empresa/equipo`,
  misma `EquipoView`): los miembros activos de `intranet_client_assignments`, vía
  `getClientTeam()` con service_role (la cuenta del cliente no ve asignaciones ni
  perfiles por RLS).
- Cuenta de servicio de Google: `lib/google.ts` (token por usuario + scope) la
  comparten Calendar, Drive, Google Ads y Search Console. La delegación en
  admin.google.com tiene que tener todos los scopes: `calendar.events.readonly`,
  `drive`, `adwords`, `webmasters.readonly`, `analytics.readonly` y
  `tagmanager.readonly` (al editarla se reemplaza la lista).
  También da la foto de perfil cuando el login de Google no la trajo (a alejo@ no se
  la manda aunque la tenga): `lib/google-photo.ts` pide `drive/v3/about` como ese
  usuario, cacheado un día; lo usan `getSession()` y `getTeam()`.
- Solapas por cliente: en "Editar cliente" → Solapas se activa o desactiva cada una,
  por separado para el equipo y para la cuenta del cliente (Vista general siempre se
  ve). Catálogo en `lib/client-tabs.ts`; se guardan las **ocultas** en
  `intranet_clients.hidden_tabs` (`docs/sql/2026-09-28-solapas-cliente.sql`), así una
  solapa nueva aparece activa sin migrar (salvo las de `CLIENT_DEFAULT_OFF`, como
  Manual de marca, que para el cliente arrancan apagadas: ver `.claude/rules/marca.md`).
  Tiempos de respuesta, Ciclo de venta, Conversaciones y SEO también están ahí
  (pedido 2026-12-14): `/mi-empresa/tiempos`, `/ciclo`, `/conversaciones` y `/seo`
  usan la misma vista que el equipo (`*-view.tsx` con `internal`), con su `Topbar`
  y período. Conversaciones para el cliente es solo lectura (`readOnly`: sin
  análisis con Claude, criterio ni análisis guardados) y lee los mensajes por
  `/mi-empresa/conversaciones/mensajes` (`lib/conversation-messages.ts`, compartido
  con `/api/conversaciones`). La cuenta del cliente no tiene RLS sobre los chats ni
  las etapas del CRM: esas vistas, con `internal = false`, los leen con service_role
  (parámetro `server` de `getChatEvents`, `getStageEvents`, `getConversations` y
  `getConversationTalks`) con el id de su empresa ya validado por `getClientZone`.
  En su sidebar, Tiempos, Ciclo y Conversaciones cuelgan de CRM como desplegable
  (`clientTabs` arma `children`; sueltas si CRM está apagada).
  `Client.hiddenTabs` filtra la barra de solapas del cliente (`app/(app)/clientes/[id]/layout.tsx`, arriba del contenido; el selector de período y el engranaje de la solapa van en el encabezado, a la izquierda del tema, con `ClientPeriodBar`; el período es uno solo para todas las solapas y viaja en sus links) y
  `clientTabs()`, y cada solapa tiene un `layout.tsx` con `TeamTabGate` /
  `ClientTabGate` (`components/tab-gate.tsx`) para que no se pueda entrar por URL.
  Una solapa nueva del cliente tiene que sumarse a `CLIENT_TABS` (y a `CLIENT_NAV` del
  layout del cliente) y llevar ese layout.
- Solapas padre en el panel del equipo (2026-11-26, pedido: "tengo muchas solapas"):
  `TAB_GROUPS` en `lib/client-nav.ts` junta Tracking (META, GADS, CRM, GTM, Tiempos de respuesta, Ciclo de venta,
  Conversaciones, Social Listening, Reportes), Web
  (WEB, SEO, GA4), Archivos (Repositorio, Guías) y Proyecto (Reuniones, Calendario, Tareas,
  Equipo); Vista general y Manual de marca van sueltas. El padre lleva a su primera
  hija y, dentro de un grupo, `ClientTabsBar` muestra una segunda fila con las hermanas
  (`.client-subtabs`). Un grupo con una sola hija visible se muestra como esa solapa.
  El orden de `CLIENT_NAV` sigue los grupos. Una solapa nueva se suma a un grupo ahí.
  La cuenta del cliente (`/mi-empresa`, sidebar) no cambió.
- Panel del cliente (equipo): el encabezado (nombre, solapas, período) es de
  `app/(app)/clientes/[id]/layout.tsx` y no se desmonta al navegar; solo cambia lo de
  abajo. Reglas para no romperlo: ninguna página bajo `clientes/[id]` dibuja `Topbar`
  (las vistas compartidas con `/mi-empresa` lo hacen solo con `!internal`); los
  `loading.tsx` de ahí usan `TabSkeleton`; las solapas con período (Vista general,
  META, CRM) **no** llevan `loading.tsx` propio, porque `?mes=` lo reiniciaría y
  vaciaría la pantalla; por eso Vista general vive en `clientes/[id]/(general)/`. El
  período navega con `useTransition` y la vista anterior queda atenuada mientras carga.
  Cada solapa con fuente externa abre con `SyncStatus` (`components/sync-status.tsx`):
  punto verde/rojo/gris con la fuente y "Actualizado hoy a las 08:12 hs" (`syncedAt`
  de `lib/format.ts`, a partir de `synced_at`/`sync_error` de los secrets) o "En vivo"
  para Notion y Calendar. El detalle del error solo lo ve el equipo.
- Tablas que todavía no se crearon: chequear con `isMissingTable()` de
  `lib/supabase/server.ts`. PostgREST responde **`PGRST205`** (no la encuentra en su
  schema cache), no el `42P01` de Postgres; mirar solo uno deja el otro sin cubrir.
  `saveNotionConfig` en `app/(app)/admin/actions.ts` todavía compara contra `42P01`.
- Móvil (≤ 820 px): la sidebar es un cajón (`components/mobile-nav.tsx`). El botón
  `NavToggle` va en `Topbar` y `ClientHeader`; cada sidebar lleva `NavDrawerCloser`
  (fondo para cerrar, cierre al navegar y con Escape). Un encabezado nuevo que no use
  `Topbar` tiene que sumar `NavToggle`, o en el celular no hay forma de navegar.
- Responsive (pedido del dueño, 2026-12-24: "que toda la intranet se vea perfecta en
  mobile, sobre todo el front de los clientes"). Se prueba en 320, 360, 390, 430, 768 y
  844×390 (acostado), claro y oscuro. Los estilos están juntos al final de
  `globals.css`; escritorio no cambia. Pautas:
  - Cortes: móvil = `(max-width: 820px), (max-width: 1000px) and (max-height: 500px)`
    (el segundo es el celular acostado); teléfono = `max-width: 640px`.
  - Tablas: `stacked` en la `<table>` (dentro de `.table-wrap`) y `data-label` en cada
    `td` la pasan a fichas cuando no entra. `short` si son números cortos, `roomy` si
    lleva botones o chips (también ficha en celular acostado), `wide` en el `td` que
    ocupa el renglón entero. Una tabla nueva las lleva; no esconder columnas.
  - Solapas que se deslizan: `ScrollTabs` (`components/scroll-tabs.tsx`), que deja a la
    vista la activa y difumina el borde donde hay más.
  - Calendarios: en móvil la grilla queda de guía y los eventos se leen en la lista de
    abajo (`.nd-agenda`, `.ws-agenda`).
  - Lo que se toca, ~44 px; campos de 16 px (con menos, iOS agranda la página); nada que
    dependa solo de hover o de arrastrar; altos con `dvh` y `env(safe-area-inset-*)`.
    Un modal con la clase `modal` ya entra y scrollea por dentro.
- Acciones de fila (Editar, Borrar, Abrir…): `ActionButton` de `components/actions.tsx`
  (ícono + texto, con borde; `danger` para borrar), nunca links de texto. Confirmar
  con `ConfirmDialog` del mismo archivo, nunca `window.confirm` (pedido del usuario).
- Loaders (pedido del usuario, 2026-11-30: "nunca puede aparecer un loader de texto con
  … al final"): siempre `components/loader.tsx`. `Busy` en botones y líneas (reemplaza al
  ícono), `Loading` para un bloque que se lee (con líneas esqueleto), `Working` para un
  proceso largo, `Spinner` suelto. El texto va sin puntos suspensivos ni puntos animados;
  `pendingLabel` de `ConfirmDialog`, también.
- Zonas para soltar archivos (pedido del usuario, 2026-12-10: "en todos lados donde se
  pueda hacer drag and drop", con un video de referencia: "Drop files here / or take
  the shot") son un aro de básquet (`components/hoop.tsx`): la zona es el tablero
  (clase `hoop-zone`, con el cuadrado naranja abajo) y el aro con la red cuelgan de
  su borde inferior (`<HoopRim hoop={hoop} over={arrastrando} />` dentro de la zona,
  `const hoop = useHoop(recibirArchivos)`, declarado **después** de esa función).
  Mientras se arrastra un archivo por la pantalla, una curva punteada (degradado de
  marca, puntos que avanzan) va del cursor al aro que lo recibe: el de la zona de
  abajo, si no el de un modal abierto, si no el más cercano; esa zona se enciende
  (`.aimed`). **Se puede tirar desde cualquier lado** (pedido): soltado fuera de la
  zona, un listener global de `window` se lo pasa a `recibirArchivos` de ese aro.
  Soltado en la zona, lo maneja su `onDrop`, que llama a `hoop.shoot(e, archivo)`
  para la animación (el global ignora lo ya `defaultPrevented`, así no choca con
  Drive). El archivo vuela como una hoja con la etiqueta de su extensión, entra por
  el aro (una copia del frente del aro y la red va encima) y sale un "+2".
  **Desde afuera se puede errar** (pedido: "que no se cargue el archivo"; "que no
  siempre apunte al centro del aro"; sin porcentajes a la vista): la punta de la
  curva oscila alrededor del aro, más cuanto más lejos (`aimOffset`, redibujada en
  cada cuadro), y el tiro va adonde apuntaba al soltar. Dentro de la boca
  (`scores`: ±30 % del ancho del aro) entra; si no, pega en el borde y rebota, o
  pasa de largo, dice "Afuera" y **no** se pasa a la zona. Soltado en el tablero es
  una volcada y entra siempre. Desde debajo del aro la curva se abre hacia un
  costado y entra desde arriba: es **una sola cúbica** cuyo desvío crece de a poco
  con lo abajo y cerca que está el cursor, y el costado cambia en unos cuadros
  (`side` suavizado en `tick`, con histéresis bajo el aro); antes eran dos curvas
  y la línea "se rompía" al pasar de una a otra. El tiro (archivo y copia del
  frente del aro) va en un escenario `.hoop-stage` que sigue al aro en cada
  cuadro, así no se separa ni se duplica si se scrollea durante el tiro. Curva y
  tiro se dibujan en el `<dialog>` abierto si el aro está en un modal (un
  `showModal` tapa todo lo de `body`). La
  biblioteca de skills muestra su aro con cualquier arrastre (`useFilesDragging`).
  El callback de `useHoop` recibe también el `DataTransfer` (Drive lee carpetas de ahí). Los carteles se quedan mientras
  `hoop.shot` para que se vea el tiro. Hoy: reportes a mano, Cerebros (archivos,
  reunión, skill y biblioteca) y Drive. Una zona nueva tiene que usarlo. El
  `hoop-zone` deja lugar abajo para la red (margen inferior).
- Modales: todo lo que scrollea dentro de un `<dialog class="modal">` lleva la barra
  de scroll con el estilo de Qualita (fina, colores de la intranet, sin carril), por
  regla general en globals.css (`.modal *::-webkit-scrollbar`, junto a la del manual
  de marca). Pedido del usuario: "siempre que mostremos un modal". Un modal nuevo
  la toma solo si usa la clase `modal`. Fuera de un modal, una lista con scroll propio
  usa la clase `q-scroll` para la misma barra.
- Estilos: clases del mockup en `app/globals.css` (`@layer components`); tema oscuro =
  clase `.dark` en `<html>` + `localStorage("theme")`. Ojo con nombres de clase que
  choquen con utilidades de Tailwind (p. ej. `mb-16`).
- `docs/supabase-intranet-shared.sql` está referenciado en AGENTS.md pero **no está
  en el repo** — pedirlo al usuario antes de asumir el esquema exacto de SQL.
- `docs/qualita-intranet.html` es el mockup (fuente de verdad visual): extraer de ahí
  los tokens CSS (variables de tema claro/oscuro) al construir componentes.

### Next.js 16 — diferencias a tener presentes

- Consultar `node_modules/next/dist/docs/01-app/` antes de usar cualquier API.
- El antiguo `middleware.ts` ahora es **`proxy.ts`** en la raíz (ver
  `01-getting-started/16-proxy.md`). El refresco de sesión de Supabase SSR va ahí.
- `next.config.ts` fija `experimental.staleTimes` en 30 s (`dynamic` y `static`): el
  navegador reusa por 30 s las pantallas ya visitadas o precargadas. Un cambio hecho
  desde el cliente por una ruta `/api/…` (no por una Server Action) tiene que terminar
  con `router.refresh()`, o la pantalla puede mostrar el dato viejo al volver.
- Comparación contra el período anterior (META y CRM): `previousPeriod()` de
  `lib/period.ts` da el período inmediatamente anterior del mismo largo, `compare()` de
  `lib/compare.ts` arma el cambio (cada métrica declara si mejorar es subir, bajar o
  ninguna: el gasto va sin color) y `Kpi` lo dibuja con `change` / `versus` en lugar de
  `sub`. Solo se compara si el período anterior está entero dentro de lo guardado
  (`getMetaFirstDate` en META; primera oportunidad y `CRM_HISTORY_DAYS` en CRM); si no,
  queda el texto de antes. En CRM se comparan Oportunidades, Ganadas, Total en tickets
  y Ticket promedio: las ventas se cuentan por fecha de venta (`won_at`, ver
  `.claude/rules/crm.md`). Falta llevarlo a WEB y Vista general.
- Selector de período (pedido del usuario): atajos = **los últimos tres meses
  calendario** (en octubre: Agosto, Septiembre, Octubre; `monthShortcuts()`), más
  Personalizado. URL `?mes=YYYY-MM`; sin nada, el mes actual; `?dias=N` se sigue
  leyendo solo por links viejos. Un mes se compara con el anterior entero, o el actual
  (en curso) con los mismos días del anterior (`previousPeriod`). Por eso el CRM trae
  95 días (`LEAD_DAYS`, `CRM_HISTORY_DAYS`): el primer mes puede arrancar 92 días atrás.
- Links de navegación (sidebar, solapas del cliente y de Administración): usar
  `NavLink` (`components/nav-link.tsx`), no `Link`. Precarga la pantalla entera al
  pasar el mouse, enfocar o tocar. Consecuencia: **una página se puede renderizar sin
  que nadie entre**, así que no debe tener efectos al renderizar. Solo corre en
  producción (`next build` + `next start`); en `npm run dev` Next no precarga.
- `npx tsc --noEmit` no sirve si `.next/types/validator.ts` quedó corrupto: con errores
  de sintaxis ahí, TypeScript no informa los de tipos del resto. `npx next build`
  regenera los tipos y hace el chequeo completo.
- Velocidad en local vs. producción: Supabase está en `us-east-1` y Vercel en `iad1`
  (misma región, ~10–40 ms por consulta). Desde Argentina cada consulta tarda ~250 ms,
  así que `npm run dev` siempre se siente más lento que producción.

### Skills del proyecto

`.agents/skills/` contiene skills instaladas (ver `skills-lock.json`):
`frontend-design`, `vercel-react-best-practices` (reglas en `rules/*.md`) y
`web-design-guidelines`. Leer el `SKILL.md` correspondiente al trabajar en UI o
rendimiento de React.
