---
paths:
  - "**/vendedores/**"
  - "lib/sellers*.ts"
---

# Automatización: vendedores (solo Disegno Milano)

- Solapa **Automatización**, la última de Tracking, después de Reportes (se llamaba
  Vendedores; la ruta sigue siendo `/clientes/disegno-milano/vendedores`). Pedido 2026-12-23: qué
  vendedores reciben las consultas de particulares y de profesionales. Área
  `clientes`. Clave `vendedores` en `CLIENT_TABS`, pero de un solo cliente (`TAB_ONLY`
  / `tabForClient`, slug en `SELLERS_CLIENT`): en los demás no existe ni aparece en
  "Editar cliente".
- Cuenta del cliente: `/mi-empresa/vendedores`, apagada hasta prenderla en "Editar
  cliente" → Solapas (`CLIENT_DEFAULT_OFF`). Puede **ver y cambiar** (decisión del
  usuario, 2026-12-23). Usa su propia ruta (`/mi-empresa/vendedores/datos`, que valida
  la empresa y la solapa) y no recibe los errores técnicos.
- Los datos viven en n8n, sin tabla propia. `lib/sellers-api.ts` reenvía GET y POST
  a `N8N_PANEL_URL` con `X-Panel-Token` (`N8N_PANEL_TOKEN`, solo server) y devuelve
  el mismo estado y JSON. Un 403 es el token mal puesto; la falta de sesión o de
  acceso al cliente responde 401 para no confundirse con eso.
- `equipo` es solo informativo (etiqueta y orden de la lista): no limita qué se puede
  prender. Gustavo (Venta online) reemplaza en vacaciones, en cualquiera de los dos
  grupos. Con los dos apagados se muestra igual, con "No recibe leads".
- n8n no deja un grupo sin vendedores (409 con el mensaje para mostrar). Agregar o
  borrar vendedores, o cambiar sus datos, se hace en n8n.
