# Fuentes de datos de la intranet

Qué datos tenemos de cada fuente (al 2026-12-16).

---

## Meta Ads

**Métricas** (por día, de la cuenta, de cada campaña y de cada anuncio)
- Gasto
- Impresiones
- Alcance
- Frecuencia
- Clics
- Clics en el enlace
- Leads
- Compras
- Valor de las compras

**Calculadas**
- CPL (costo por lead)
- CTR
- CPM
- ROAS
- Cambio contra el período anterior

**Campañas**
- Nombre
- Objetivo
- Estado
- Presupuesto diario / total
- Estrategia de puja
- Tipo de compra
- Categorías especiales
- Evolución semanal

**Conjuntos de anuncios**
- Nombre
- Estado
- Presupuesto
- Objetivo de optimización
- Evento de cobro
- Estrategia y monto de puja
- Destino
- Segmentación
- Estado de aprendizaje

**Anuncios**
- Nombre
- Campaña y conjunto
- Estado (Activo, Pausado, Conjunto pausado, Campaña pausada, En revisión, Con problemas, Rechazado, Archivado, Borrado)
- Tipo de creativo (video, imagen)
- Miniatura
- Video
- Texto principal
- Título
- Botón (CTA)

**Cortes**
- Edad y sexo
- Plataforma y ubicación (Facebook, Instagram, Stories, Reels…)
- Dispositivo

---

## Google Ads

**Métricas** (por día, de la cuenta y de cada campaña)
- Gasto
- Impresiones
- Clics
- Conversiones
- Valor de las conversiones

**Calculadas**
- Costo por conversión
- CTR
- CPC
- Cambio contra el período anterior

**Campañas**
- Nombre
- Estado
- Tipo (Búsqueda, Performance Max, Display…)
- Estrategia de puja
- CPA / ROAS objetivo
- Presupuesto
- Redes
- Cuota de impresiones perdida por presupuesto
- Cuota de impresiones perdida por ranking

**Detalle**
- Grupos de anuncios
- Grupos de recursos de Performance Max
- Palabras clave (concordancia, nivel de calidad)
- Términos de búsqueda
- Anuncios de búsqueda (títulos y descripciones)
- Acciones de conversión (primaria o no) y conversiones por acción

**Cortes**
- Dispositivo
- Día
- Edad
- Sexo

---

## CRM: Kommo

**Oportunidades (leads)**
- Nombre
- Etapa
- Estado (abierta, ganada, perdida)
- Origen (Meta, Google Ads, Instagram, WhatsApp directo…)
- Anuncio que lo trajo
- Vendedor responsable
- Etiquetas
- Monto (Presupuesto o campo "Ticket")
- Fecha de creación
- Fecha de venta
- Fecha de alta del contacto
- Si cuenta o no, y por qué (etapa excluida, anterior al inicio, cliente que vuelve, duplicado)

**Embudo**
- Pipelines
- Etapas en orden
- Historial de cambios de etapa (de qué etapa a cuál y cuándo)
- Fecha en que se cargó el Presupuesto

**Vendedores**
- Nombre de cada usuario

**Chats**
- Mensajes entrantes y salientes (quién, cuándo, en qué conversación)
- Canal del chat (WhatsApp, Instagram)
- Texto de los mensajes
- Tipo de mensaje (texto, foto, audio, video, archivo)
- Adjuntos
- Autor del mensaje

**Calculadas**
- Oportunidades, ganadas, perdidas
- Total en tickets, ticket promedio, facturación
- Conversión
- Ventas por origen, por vendedor, por anuncio y por etiqueta
- Valor del pipeline
- Tiempo de primera respuesta (dentro y fuera de horario)
- Respondidos en 15 minutos, sin respuesta, esperando respuesta
- Tiempo de respuesta por etapa
- Tiempo promedio en cada etapa
- Duración de una venta y hasta perderse
- Canal de llegada de cada conversación (Formulario web, Instagram, Facebook, WhatsApp directo)

---

## CRM: Odoo

**Oportunidades**
- Nombre / empresa
- Etapa
- Estado (abierta, ganada, archivada = perdida)
- Origen
- Medio
- Anuncio (propiedad "Anuncio")
- Vendedor
- Etiquetas
- Monto (propiedad "Ticket" o ingreso esperado)
- Probabilidad
- Prioridad (temperatura: caliente, tibia…)
- Fecha de creación
- Fecha de venta
- Último cambio de etapa
- Resto de las propiedades del lead (las que tenga cargadas cada cliente)

**Embudo**
- Etapas y cuáles son ganadas
- Historial de cambios de etapa, archivados y recuperaciones

**Calculadas**
- Las mismas que Kommo, salvo las de chats

---

## Planilla de ventas (Google Sheets)

- Número de proyecto
- Cliente
- Teléfono (solo para cruzar con el CRM)
- Total en pesos
- Total en dólares
- Fecha de confirmación (fecha de venta)
- Vendedor
- Vía de contacto
- Lead del CRM al que corresponde

---

## Formulario web (n8n)

- Fecha y hora del envío
- Sucursal elegida
- UTM source
- UTM medium
- UTM campaign
- UTM content
- UTM term (id del conjunto de Meta)
- Nombre del anuncio
- Página desde la que se envió
- Lead del CRM que lo completó (o si no escribió por WhatsApp)

---

## Microsoft Clarity

**Tráfico**
- Sesiones
- Sesiones de bots
- Usuarios únicos
- Páginas por sesión
- Profundidad de scroll
- Tiempo total por sesión
- Tiempo activo por sesión

**Fricción**
- Clics de enojo (rage clicks)
- Clics muertos
- Scroll excesivo
- Vueltas atrás rápidas
- Errores de JavaScript
- Clics con error

**Cortes**
- Sesiones por dispositivo
- Sesiones por origen del tráfico
- Páginas más visitadas (sesiones por página)

---

## Google Search Console

**Totales** (por día)
- Clics
- Impresiones
- CTR
- Posición promedio

**Búsquedas**
- Consulta
- Clics, impresiones, CTR y posición
- Cambio de posición contra el período anterior

**Páginas**
- URL
- Clics, impresiones, CTR y posición
- Cambio de posición contra el período anterior

**Cortes**
- Dispositivo
- País

**Sitemaps**
- Ruta
- Último envío y última lectura
- Pendiente o procesado
- Errores y advertencias
- URLs declaradas

---

## Notion

**Tickets (tareas)**
- Título
- Link
- Estado (Pendiente, En curso, Completada y el nombre original en Notion)
- Prioridad
- Fecha de inicio y vencimiento
- Responsables
- Proyecto (cliente)
- Si se muestra en el portal del cliente
- Pilar

**Proyectos**
- Fechas de cada pilar: Arquitectura de Marca, Infraestructura Digital, Motor de Demanda, Consultoría
- Pilar actual

**Reuniones**
- Título y contenido de cada reunión (para los Cerebros)

---

## Google Calendar

- Reuniones de todo el equipo
- Cliente y motivo (del título "Cliente & Qualita motivo")
- Fecha y hora de inicio y fin
- Si es de todo el día
- Link de Meet
- Participantes (mail, nombre, si confirmó)
- Organizador
- Documentos adjuntos de Meet (transcripción y notas de Gemini)

---

## Google Drive

- Carpetas y archivos de cada cliente
- Nombre
- Tipo de archivo
- Peso
- Última modificación
- Vista previa
- Duración de los videos
- Link para abrir en Drive
- Contenido de los archivos (descarga, Docs a PDF, Sheets a Excel)
- Videos de las guías
- Foto de perfil del equipo

---

## Cotización del dólar

- Dólar oficial (venta) de hoy y de días pasados
- Dólar blue (venta) de hoy y de días pasados

---

## Google Fonts

- Si cada tipografía del manual de marca existe en Google Fonts

---

## Claude (datos que genera)

**Análisis de plataforma (Meta y Google Ads)**
- Lectura general
- Lo que funciona
- Recomendaciones (con estado hecha / descartada, quién y cuándo)

**Reportes**
- Textos del reporte
- Números de cada reporte (también de reportes subidos en PDF o HTML)

**Manual de marca**
- Resumen
- Paleta (HEX, RGB, CMYK, Pantone)
- Tipografías
- Logo, versiones y reglas de uso
- Fondos permitidos para el logo
- Tono de voz (descripción, palabras clave, qué sí, qué no)
- Imágenes

**Cerebros**
- Criterios y aprendizajes de reuniones, documentos y notas
- Importancia de cada criterio
- Skill de cada área

**Consumo**
- Tokens y costo de cada uso, por usuario, modelo y tipo

---

## Datos cargados por el equipo

- Clientes (nombre, estado, sitio web, logo)
- Objetivo de facturación por mes
- Portal: banner, responsable validador, etapa del proyecto y avance
- Tareas propias
- Descripción de las reuniones pasadas
- Criterio de pauta (textos y archivos)
- Criterio del cliente para analizar conversaciones
- Reportes subidos a mano
- Manual de marca (PDF)
- Reuniones, documentos, notas y criterios de los Cerebros
- Etapas de cada Cerebro
- Skills
- Usuarios del equipo: rol, áreas, puesto, clientes asignados
- Cuentas de clientes
- Foro (oculto por ahora)
- Quién está en línea
