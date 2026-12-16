---
paths:
  - "**/esbirrillos/**"
---

# Esbirrillos

- Solapa de la sidebar debajo de Reuniones (`/esbirrillos`, `area: null`: la ve
  todo el equipo; ícono `robot`). Ahí no se muestra la burbuja del agente
  (`components/agent/agent-chat.tsx`), como en `/agente`. Pedido 2026-12-15: un chat donde cada
  "esbirro" es un agente por área ("Especialista SEO", "Especialista WEB",
  "Especialista Pauta"…) que actúa con el criterio y el contexto del **Cerebro**
  de esa área. La idea de fondo (charlada antes): cerebro → skill → prompt del
  sistema, y las acciones por MCP (por ejemplo, el de WEB editando un WordPress),
  con aprobación humana de lo que hace.
- **Por ahora solo el front, sin lógica.** Se eligió entre maquetas (opción
  "Carrusel" + el cambio de esbirro del "Bento"):
  - `esbirros.ts`: un esbirro por `BRAIN_AREAS` (`lib/brains.ts`) con apodo
    (Seoby, Webo, Pautín, Redi, Brandy, Estratego, Track), color y tres tareas de ejemplo (`DOES`). **Las tareas son
    ficticias por ahora**: con la lógica, reemplazarlas por las que de verdad puedan
    hacer (sus tools o skills).
    `robot.tsx`: el robot en SVG (parpadea, mueve la boca con `talk`) con cosas de
    su área (`parts`): SEO lupa, ranking y "#1"; WEB `</>`, barra de navegador y
    cursor; Pauta mira, megáfono y "$"; Redes corazón, globo de notificación y
    "@"; Branding boina, pincel y paleta; Estrategia lamparita, anteojos y
    corbata; Tracking radar, auriculares con micrófono y pulso.
  - Inicio: carrusel (flechas, puntos, ← →); cada robot en un círculo de su color
    y los de los costados más chicos y apagados. Abajo, la "Ficha" (elegida entre
    tres opciones): a la izquierda quién es (Cerebro, descripción, "Puede ayudarte por ejemplo
    con"), a la derecha "¿Con qué cliente trabajamos?" en grilla con los clientes
    que ve cada uno (`getClients`, RLS; buscador con más de 8) y "Empezar con X en
    Y", que abre el chat. Sin scroll interno: la tarjeta crece con su contenido;
    solo el chat tiene alto fijo (`.esb.in-room`).
  - Chat: el esbirro "escribe" y saluda con el contexto del cliente y sus
    sugerencias; al costado, el resto del equipo en mosaico para cambiar (cada
    esbirro guarda su conversación mientras no se vuelva al carrusel). Como no hay
    lógica, a lo que se le pide responde que todavía está en desarrollo; nunca
    respuestas inventadas (regla de no usar datos placeholder).
- Cartel "Los esbirrillos todavía están en desarrollo": `IN_DEVELOPMENT` en
  `esbirrillos-view.tsx`, **prendido** (2026-12-15: "pongamos el modal y
  oscurezcamos el contenido"). Una tarjeta tipo modal centrada (`.esb-wip`, no un
  `<dialog>`) sobre un velo oscuro con blur del tamaño de la tarjeta; el contenido
  debajo va con `.esb.wip` (atenuado), `inert` y sin las flechas del teclado.
  Sacarlo cuando haya lógica.
