---
paths:
  - "**/vendedores/**"
  - "lib/sellers.ts"
---

# Vendedores (solo Disegno Milano)

- Solapa de Tracking `/clientes/disegno-milano/vendedores` (pedido 2026-12-23): qué
  vendedores reciben las consultas de particulares y de profesionales. Solo equipo,
  área `clientes`. No está en `CLIENT_TABS`: es de un solo cliente (`only` en
  `lib/client-nav.ts`, slug en `SELLERS_CLIENT`), así no aparece en "Editar cliente"
  de los demás.
- Los datos viven en n8n, sin tabla propia. `app/api/vendedores` reenvía GET y POST
  a `N8N_PANEL_URL` con `X-Panel-Token` (`N8N_PANEL_TOKEN`, solo server) y devuelve
  el mismo estado y JSON. Un 403 es el token mal puesto; la falta de sesión o de
  acceso al cliente responde 401 para no confundirse con eso.
- `equipo` es solo informativo (etiqueta y orden de la lista): no limita qué se puede
  prender. Gustavo (Venta online) reemplaza en vacaciones, en cualquiera de los dos
  grupos. Con los dos apagados se muestra igual, con "No recibe leads".
- n8n no deja un grupo sin vendedores (409 con el mensaje para mostrar). Agregar o
  borrar vendedores, o cambiar sus datos, se hace en n8n.
