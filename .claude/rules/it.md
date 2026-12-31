---
paths:
  - "**/it/**"
  - "lib/it-plan.ts"
  - "lib/it-gantt.ts"
  - "lib/it-markdown.ts"
---

# IT

- Entrada "IT" de la sidebar, debajo de Clientes (`/it`, ícono `terminal`; activa también
  en `/it/*`). Pedido 2026-12-23: "armar esa solapa de IT debajo de Clientes, agregar
  un tablero de plan de acción (hoy manual, no va a ser de los clientes sino del
  desarrollo de la intranet)" y "el monitor de n8n de los clientes, por ahora no lo
  conectemos", en distintas solapas.
- **La ve y la usa todo el equipo** (decisión del dueño, 2026-12-23): cualquier perfil
  activo ve, crea, edita y borra tickets, aunque no tenga ninguna área
  habilitada (`everyone` en `STUDIO_NAV`). Se valida en cada página, en cada acción
  (`getSession()` + `profile.active`) y en la RLS. Quedan afuera los perfiles
  inactivos y las cuentas de clientes (`proxy.ts`; en la RLS, porque no tienen perfil).
- Dos solapas con ruta propia, como Administración: `it/layout.tsx` dibuja `Topbar` y
  la barra (`it-tabs.tsx`); las páginas no dibujan `Topbar`.
- **Plan de acción** (`/it`): sus filas se llaman **tickets**, no tareas (pedido 2026-12-24); no se relaciona con clientes ni con Notion. Dos vistas de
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
    (`legacyFields`). Si el ticket usa algo nuevo, avisa y no guarda a medias.
  - Lógica pura: `lib/it-plan.ts` (estados, validación, orden, filtros) y
    `lib/it-gantt.ts` (semanas, barras, textos, grupos), con tests en `tests/unit`.
    Estados: los de `lib/tasks.ts` más "En prueba", solo de acá.
  - Fechas: días "AAAA-MM-DD" como números de día en UTC, sin horas; "hoy" es
    `todayISO()` (Argentina). Inicio <= fin previsto <= entrega, validado en la acción y
    con un check en la base.
  - Filtro por estado con botones y su cantidad (Activos, cada estado que tenga, Todos).
    Terminados: ocultos salvo en Todos o en Terminado, y siempre
    al final. Lo que no tiene fecha va después de lo que sí, en los dos sentidos.
  - En la tabla, bajo el título, van dos renglones de la descripción (`.it-desc`; pedido 2026-12-24).
  - Desde la fila se cambian **solo estado y prioridad** (`updatePlanTask`, etiquetas
    `.it-pill`); responsable, fechas y lo demás, abriendo el ticket (pedido 2026-12-24). Clic
    en la fila, el título o "Abrir" abre el ticket. Es un **panel al costado**, no un
    modal ("No me gusta el modal", 2026-12-24): la lista sigue usable y tocar otro ticket
    cambia a ese; en el celular ocupa la pantalla. La fila del abierto no se edita. El
    panel (`plan-panel.tsx`) edita, tilda pasos y
    borra; se guarda todo junto con "Guardar" y cerrar con cambios pregunta. Exige el
    `updated_at` leído: si otra persona lo cambió en el medio, avisa en lugar de pisarlo.
  - Detalle inspirado en Notion (pedido 2026-12-31): al abrirlo, el resto se atenúa
    (`.it-scrim`, sin capturar clics: tocar otro ticket sigue cambiando a ese y tocar el
    fondo cierra). Título grande, propiedades en renglones con ícono (`Prop`), sin recuadros,
    y botón para agrandar el panel.
  - Descripción con formato (`plan-editor.tsx`, Tiptap, se baja al abrir un ticket): tres
    tamaños de título, negrita, cursiva, subrayado, tachado, casillas, listas, cita y links;
    también con atajos de Markdown (`# `, `- `, `[ ] `). Se guarda en **Markdown** en la misma
    columna `description` (sin SQL; los 4000 caracteres cuentan el formato). Las viejas, de
    texto plano, se leen igual. Extensiones y lector en `lib/it-markdown.ts`; no hay tablas:
    quedan como texto. Donde se muestre fuera del editor, `plainDescription()`.
  - Links y archivos (pedido 2026-12-31): varios por ticket, columnas jsonb `links` y `files`
    y bucket privado `intranet-it-files` (20 MB, objeto = id del archivo, sin políticas:
    service_role después de `teamSession()`), `docs/sql/2026-12-31-it-plan-adjuntos.sql`. Sin
    ese SQL no se ofrecen (`attach = false`) y el resto anda igual. Los archivos se suben
    recién al Guardar; quitar uno o borrar el ticket los borra de Storage. Se abren por
    `/api/it/archivos/[id]`. Links: solo http/https (`linkUrl`).
  - Gantt sin librerías ni arrastre: 8 px por día (`DAY_W`), semanas desde el lunes,
    barra del color del estado de inicio a fin previsto, tramo claro hasta la entrega, marca en la
    entrega, rombos en los hitos y rayado si está bloqueado, semana en curso sombreada. Sin fin previsto la barra
    llega a la entrega; con una sola fecha ocupa ese día. "Faltan N días" cuenta hasta la
    entrega o, si falta, hasta el fin previsto. Dibuja de 52 semanas atrás a 104
    adelante. Las barras son `aria-hidden`: cada dato va en texto en el botón del nombre.
  - Responsable: uno solo por ticket (confirmado 2026-12-24), cualquiera activo del equipo.
- **Monitor n8n** (`/it/n8n`): solo la interfaz. Lista `getClients()` (con la
  sesión de la persona: un miembro ve solo sus clientes asignados) con "No conectado"
  y explica qué se va a ver. Sin llamadas, variables ni credenciales de n8n.
- Pendiente: conectar el monitor (de dónde salen los workflows de cada cliente).
