---
paths:
  - "**/social-listening/**"
  - "**/api/listening/**"
  - "lib/service-confusion*.ts"
---

# Social Listening

- Sub-solapa de Tracking (`/clientes/[slug]/social-listening`, clave `listening`, área
  `crm`, solo equipo, recorta por período). Pedido 2026-12-17: medir los leads que
  entienden mal el servicio (a Disegno Milano le piden albañilería, a Silvana Ciucci
  alquileres en MH). Necesita el texto de los chats (Chats API de Kommo): hoy solo
  Arteplac; en el resto dice qué falta.
- **Tasa de confusión de servicio** = confundidos / consultas, en total y **por
  anuncio**. Consultas = leads creados en el período que cuentan (`crmPeriod` sobre
  `getLeads`) y que Claude clasificó como `entendio`, `confundido` o `sin_definir`
  ("Hola, info": cuenta en el total, no como confundido). Afuera: `no_consulta`
  (proveedores, postventa, búsquedas de trabajo) y `sin_chat`. Anuncio con el nombre de
  Meta (`metaAdResolver`, si se ve META); sin anuncio, en una fila aparte al final. La
  cuenta es pura: `confusionStats` de `lib/service-confusion.ts`.
- Criterio: `services` y `not_offered` de `intranet_conversation_criteria`, en el mismo
  modal del criterio de Conversaciones (`CriterionDialog`, que esta solapa también abre).
  Sin `services` no se analiza. También los recibe el chat "Analizar con agente".
- Análisis (`lib/service-confusion-ai.ts`, `POST /api/listening`, SSE, 300 s): a pedido,
  con el botón. Completa de Kommo los mensajes, y manda a Claude los primeros 40
  mensajes de cada lead, de a 20 leads, 6 tandas a la vez. Guarda por lead en
  `intranet_service_checks` (`docs/sql/2026-12-17-social-listening.sql`) la conclusión,
  qué pidió y una cita corta. Cada lead se lee una vez; se relee si cambian los servicios
  (`criterion_hash`: lo anterior deja de contar) o si estaba sin definir y escribió más
  (`needsCheck`). Lo que no entra en el tiempo queda pendiente y la solapa lo avisa.
- Modelo: tarea `listening` en `/admin/modelos` (sin esfuerzo elegido, Bajo). Consumo
  `listening`, una fila por corrida.
