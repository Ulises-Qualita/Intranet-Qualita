---
paths:
  - "**/it/**"
  - "lib/it-plan.ts"
  - "lib/it-gantt.ts"
---

# IT

- Entrada "IT" de la sidebar, debajo de Clientes (`/it`, ícono `bolt`; activa también
  en `/it/*`). Pedido 2026-12-23: "armar esa solapa de IT debajo de Clientes, agregar
  un tablero de plan de acción (hoy manual, no va a ser de los clientes sino del
  desarrollo de la intranet)" y "el monitor de n8n de los clientes, por ahora no lo
  conectemos", en distintas solapas.
- **La ve y la usa todo el equipo** (decisión del dueño, 2026-12-23): cualquier perfil
  activo ve, crea, edita y borra tareas, aunque no tenga ninguna área
  habilitada (`everyone` en `STUDIO_NAV`). Se valida en cada página, en cada acción
  (`getSession()` + `profile.active`) y en la RLS. Quedan afuera los perfiles
  inactivos y las cuentas de clientes (`proxy.ts`; en la RLS, porque no tienen perfil).
- Dos solapas con ruta propia, como Administración: `it/layout.tsx` dibuja `Topbar` y
  la barra (`it-tabs.tsx`); las páginas no dibujan `Topbar`.
- **Plan de acción** (`/it`): no se relaciona con clientes ni con Notion. Dos vistas de
  los mismos datos y filtros (`plan-view.tsx`): **Tabla** (por defecto) y **Gantt**
  (`?vista=gantt`). Pedido 2026-12-24: "no debe ser tipo trello con tarjetas sino tipo
  tabla con estados, y debe tener vista de gantt para ver fechas".
  - Tabla `intranet_it_plan`: `docs/sql/2026-12-23-it-plan.sql` la crea y
    `docs/sql/2026-12-24-it-plan-fechas.sql` suma `start_date` (inicio), `end_date` (fin
    previsto), `milestones` (hitos, jsonb) y el estado `testing`. `due_date` se muestra
    como "Entrega". Política de `intranet_is_active()`; se lee y escribe con la sesión de
    la persona, nunca con service_role.
  - Sin el segundo SQL la pantalla sigue andando (`ready = false`, por el 42703 al leer):
    avisa cuál falta, no ofrece lo nuevo y guarda solo las columnas viejas
    (`legacyFields`). Si la tarea usa algo nuevo, avisa y no guarda a medias.
  - Lógica pura: `lib/it-plan.ts` (estados, validación, orden, filtros) y
    `lib/it-gantt.ts` (semanas, barras, textos, grupos), con tests en `tests/unit`.
    Estados: los de `lib/tasks.ts` más "En prueba", solo de acá.
  - Fechas: días "AAAA-MM-DD" como números de día en UTC, sin horas; "hoy" es
    `todayISO()` (Argentina). Inicio <= fin previsto <= entrega, validado en la acción y
    con un check en la base.
  - Terminadas: ocultas hasta tocar "Ver terminadas" o filtrar por ese estado, y siempre
    al final. Lo que no tiene fecha va después de lo que sí, en los dos sentidos.
  - El estado se cambia desde la fila. El detalle (`plan-dialog.tsx`) edita, tilda pasos y
    borra; se guarda todo junto con "Guardar" y cerrar con cambios pregunta. Exige el
    `updated_at` leído: si otra persona la cambió en el medio, avisa en lugar de pisarla.
  - Gantt sin librerías ni arrastre: 8 px por día (`DAY_W`), semanas desde el lunes,
    barra llena de inicio a fin previsto, tramo claro hasta la entrega, marca en la
    entrega, rombos en los hitos y punteado si está bloqueada. Sin fin previsto la barra
    llega a la entrega; con una sola fecha ocupa ese día. "Faltan N días" cuenta hasta la
    entrega o, si falta, hasta el fin previsto. Dibuja de 52 semanas atrás a 104
    adelante. Las barras son `aria-hidden`: cada dato va en texto en el botón del nombre.
  - Responsable: cualquiera activo del equipo.
- **Monitor n8n** (`/it/n8n`): solo la interfaz. Lista `getClients()` (con la
  sesión de la persona: un miembro ve solo sus clientes asignados) con "No conectado"
  y explica qué se va a ver. Sin llamadas, variables ni credenciales de n8n.
- Pendiente: conectar el monitor (de dónde salen los workflows de cada cliente).
