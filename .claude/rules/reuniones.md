---
paths:
  - "lib/calendar.ts"
  - "lib/meeting-notes.ts"
  - "**/reuniones/**"
---

# Reuniones

(Movido desde CLAUDE.md: se carga solo al trabajar con estos archivos.)
- Pestaña Reuniones (`/clientes/[slug]/reuniones` y `/mi-empresa/reuniones`, misma
  `ReunionesView`, área `clientes`): reuniones de Google Calendar reconocidas por la
  nomenclatura `"<Cliente> & Qualita <motivo>"` (el nombre se compara con
  `client.name`, sin distinguir mayúsculas ni tildes). Se leen **en vivo** los
  calendarios de todo el equipo con una **cuenta de servicio con delegación de
  dominio** (env `GOOGLE_SERVICE_ACCOUNT_EMAIL`, `GOOGLE_SERVICE_ACCOUNT_KEY`; scope
  `calendar.events.readonly`, autorizado por un super admin en la consola de
  Workspace). `lib/calendar.ts`: como con Notion, se cachea solo la consulta de todo
  el estudio (`unstable_cache` 5 min, tag `calendar-meetings`) y el filtro por cliente
  va afuera. Ventana: 90 días atrás, 60 adelante. La cuenta del cliente no ve la
  descripción del evento; sin env, la solapa no aparece en `/mi-empresa`. La vista es
  mitad y mitad (`meetings-calendar.tsx`): el mes con las reuniones escritas en cada
  día y, a la derecha, las próximas como cards separadas por semana (fotos de Google
  del equipo cruzadas por mail con `getTeam`; los de afuera, iniciales). Tocando un
  día se ven sus reuniones; las pasadas llevan una descripción que escribe el equipo
  y la cuenta del cliente solo lee (además, en el Portal el roadmap suma una solapa
  "Reuniones" al lado de Calendario y Etapas, con un calendario solo de reuniones:
  van en `db.extraEvents` y `buildCalendar(…, "extra")` lo arma; el Calendario las
  muestra mezcladas con las etapas, y la solapa no aparece si no hay reuniones; se
  ven aunque la solapa Reuniones del cliente esté desactivada, pedido): `intranet_meeting_notes` (clave = `Meeting.key`,
  `docs/sql/2026-09-30-reuniones-notas.sql`), `lib/meeting-notes.ts`,
  `saveMeetingNote` valida que la clave sea de una reunión pasada del cliente.
- Reuniones, solo equipo con el área `tareas`: al abrir en el calendario un día con
  una reunión que viene (`meetings-calendar.tsx`), su card muestra, ya desplegadas,
  las tareas abiertas del cliente (`getTasksResult()`: tickets de Notion + propias)
  que vencen ese día o antes, incluidas las vencidas. En la lista "Próximas
  reuniones" no aparecen. `ReunionesView` las manda todas en
  `prep` y cada card filtra por su día. Las abiertas sin vencimiento solo se cuentan.
  No depende de `SHOW_TASKS`. La cuenta del cliente no recibe `prep`.
- Pantalla **Reuniones del sidebar** (`/reuniones`, `app/(app)/reuniones/page.tsx`,
  pedido del usuario): **todo el calendario de Google de quien entra**, no solo las
  reuniones con clientes (`getMemberMeetings` de `lib/calendar.ts` lee su calendario
  primario sin el filtro `q: "Qualita"`, cacheado 5 min por mail; afuera la ubicación
  de trabajo, los cumpleaños y lo que rechazó). Los eventos sin la nomenclatura llegan
  con `clientName: null` y su título en `reason`, sin notas ni tareas, y en la semana
  van en lavanda (`.ws-ev.other`); las reuniones con clientes, en navy, con el nombre del cliente en cada reunión (`CalMeeting.client`, arriba de la card). Como el foro, no es
  de un área (cuenta activa alcanza); las descripciones se editan con el área
  `clientes` y las tareas para la próxima reunión salen con el área `tareas`, filtradas
  por el cliente de cada reunión. El cliente se cruza por nombre contra `getClients()`
  (RLS): si no lo ve, la reunión aparece sin notas ni tareas. La lógica que arma
  reuniones y tareas está en `clientes/[id]/reuniones/build.ts` (`buildMeetings`) y
  la comparten las dos pantallas; `saveMeetingNote` revalida también `/reuniones`.
- Diseño de la pantalla del sidebar (pedido del usuario, tras descartar la semana en columnas, una grilla tipo Google con su propio estilo y el calendario del portal en mes/semana sin horas): **la semana con las horas en filas, como Google Calendar, pero con el estilo del calendario del portal** (`app/(app)/reuniones/week-schedule.tsx`, clases `.ws-*` sobre `.nd-cal`: mismos bordes, fondos de día y reuniones `.nd-ev.nd-meet` en navy con el ícono). Con la **estética del portal** (pedido): todo dentro de `.pt` (luces de marca) y cada bloque en vidrio (`.pt-glass`; el calendario en `.pt-cal`, con días translúcidos y líneas suaves vía `--ws-line`); los eventos que no son con un cliente usan `.nd-task acc-lavender` como las tareas del portal. Horario visible fijo de 9 a 18 (pedido); el alto de la hora se adapta para que **todo el calendario entre en el primer viewport** (pedido 2026-12-15): `WeekSchedule` mide lo que queda de pantalla bajo la grilla (menos la franja de abajo y el borde de la card) y lo reparte entre las 9 horas, entre 40 y 72 px (`--ws-hour` en `.ws-grid`; hasta medir, lo estima el CSS de `.ws`). Las reuniones se ubican en % del alto de la grilla y `short` / `tiny` salen del alto medido. Con la hora achicada, una de 10 min medía ~7 px, no entraba el texto y las cortas seguidas se apilaban (pedido 2026-12-15): ninguna se dibuja más baja que una línea (`LINE_PX`, 16 px; se estira hacia abajo, o hacia arriba si choca con las 18) y `placeDay` reparte columnas con ese alto visible, así las que se pisarían van lado a lado. Sin "Google Calendar · En vivo" arriba (pedido, para darle alto al calendario): `SyncStatus` solo si hay error; cada bloque mide exactamente lo que dura (sin alto mínimo en minutos: un Warm Up de 10 min estirado a 20 pasaba la línea de la hora siguiente), con clases `short` y `tiny` (una línea chica) para las cortas; las que caen enteras antes o después van en franjas "Antes de las 9" (arriba) y "Después de las 18" (abajo), como las de todo el día, para que ninguna quede en una hora que no es la suya (antes se pegaban al borde y se veían fuera de lugar); las que lo pasan en parte se recortan; cada reunión en su horario con el alto de lo que dura (las que se pisan se reparten el ancho; las cortas en una línea); las de todo el día en una franja arriba; línea coral de la hora actual (se calcula al montar). Navega de a semana entre la primera y la última con reuniones (siempre incluye la actual). Debajo, **Próximas reuniones**: solo las de esta semana y la próxima (pedido), una card (`MeetingCard`) por fila, separadas por semana (`team-meetings.tsx`, `.tm-*`). En el diálogo (`MeetingCard detail`) el cliente va en el encabezado sobre "Reunión" y "Unirse" debajo de los participantes. Tocar una reunión abre su card en un diálogo: tareas a cerrar si viene, descripción editable si pasó. La solapa Reuniones de cada cliente sigue con `MeetingsCalendar` (mes + panel); el calendario del portal (`NotionCalendar`) no se tocó.
