---
paths:
  - "**/it/**"
  - "lib/it-plan.ts"
---

# IT

- Entrada "IT" de la sidebar, debajo de Clientes (`/it`, ícono `bolt`; activa también
  en `/it/*`). Pedido 2026-12-23: "armar esa solapa de IT debajo de Clientes, agregar
  un tablero de plan de acción (hoy manual, no va a ser de los clientes sino del
  desarrollo de la intranet)" y "el monitor de n8n de los clientes, por ahora no lo
  conectemos", en distintas solapas.
- **La ve y la usa todo el equipo** (decisión del dueño, 2026-12-23): cualquier perfil
  activo ve, crea, edita, mueve y borra tarjetas, aunque no tenga ninguna área
  habilitada (`everyone` en `STUDIO_NAV`). Se valida en cada página, en cada acción
  (`getSession()` + `profile.active`) y en la RLS. Quedan afuera los perfiles
  inactivos y las cuentas de clientes (`proxy.ts`; en la RLS, porque no tienen perfil).
- Dos solapas con ruta propia, como Administración: `it/layout.tsx` dibuja `Topbar` y
  la barra (`it-tabs.tsx`); las páginas no dibujan `Topbar`.
- **Plan de acción** (`/it`): no se relaciona con clientes ni con Notion.
  - Tabla `intranet_it_plan` (`docs/sql/2026-12-23-it-plan.sql`), con política de
    `intranet_is_active()`. Se lee y escribe con la sesión de
    la persona, nunca con service_role. Sin la tabla, la pantalla avisa qué SQL falta.
  - Lógica pura en `lib/it-plan.ts` (columnas, validación, avance, orden; tests en
    `tests/unit/it-plan.test.ts`). Estados y prioridades: los de `lib/tasks.ts`. Orden
    automático: prioridad y fecha límite; en Terminado, lo último que se tocó.
  - Los pasos son un jsonb de la tarjeta. Tildar un paso y guardar el formulario
    exigen el `updated_at` leído: si otra persona la cambió en el medio, avisa en
    lugar de pisarla.
  - La columna se cambia con el desplegable de la tarjeta (teclado y celular; el foco
    vuelve al mismo desplegable) o arrastrando con el mouse (drag and drop nativo).
  - Responsable: cualquiera activo del equipo.
- **Monitor n8n** (`/it/n8n`): solo la interfaz. Lista `getClients()` (con la
  sesión de la persona: un miembro ve solo sus clientes asignados) con "No conectado"
  y explica qué se va a ver. Sin llamadas, variables ni credenciales de n8n.
- Pendiente: conectar el monitor (de dónde salen los workflows de cada cliente).
