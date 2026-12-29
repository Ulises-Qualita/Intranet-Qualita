// Esbirrillos: lo que comparten el server y el navegador (sin imports de server).
//
// Un esbirro por cerebro (lib/brains.ts). Cada uno trabaja con el criterio de su
// cerebro, la biblioteca de skills de su área, las herramientas de la intranet
// que le tocan (INTRANET_TOOLS) y las conexiones del cliente que tiene marcadas
// (WordPress, MCP personalizado: CONNECTION_TOOLS).
import { BRAIN_AREAS } from "./brains";

type Look = { nick: string; color: string };

// Apodo y color del robot (lo que lleva de su área está en esbirrillos/robot.tsx).
const LOOK: Record<string, Look> = {
  seo: { nick: "Seoby", color: "#7B4DFF" },
  web: { nick: "Webo", color: "#E0459B" },
  pauta: { nick: "Pautín", color: "#FF8A3D" },
  redes: { nick: "Redi", color: "#FE6F61" },
  branding: { nick: "Brandy", color: "#B50CC5" },
  estrategia: { nick: "Estratego", color: "#4A4FA3" },
  tracking: { nick: "Bit", color: "#13A88A" },
};

// El nombre del área no siempre sirve tal cual ("Especialista WEB", como lo pidió el usuario).
const AGENT_NAME: Record<string, string> = { web: "WEB", redes: "Redes", tracking: "IT" };

// "Puede ayudarte por ejemplo con" y sugerencias del chat: solo lo que de verdad
// puede hacer con sus herramientas (INTRANET_TOOLS), su criterio y, si se le
// conecta, el sitio (WordPress / MCP).
const DOES: Record<string, string[]> = {
  redes: ["Revisar cómo vienen los anuncios de Meta", "Proponer ideas de contenido con nuestro criterio", "Armar un resumen del mes para el cliente"],
  seo: ["Revisar las búsquedas en Search Console", "Detectar páginas con impresiones y pocos clics", "Proponer títulos y descripciones con nuestro criterio"],
  web: ["Revisar cómo se comporta la gente en el sitio", "Leer una página del WordPress y proponer mejoras", "Preparar un cambio en el WordPress para aprobar"],
  pauta: ["Revisar las campañas de Meta y Google Ads", "Detectar los anuncios con mejor costo por lead", "Comparar el mes con el anterior"],
  branding: ["Revisar una pieza o un texto con nuestro criterio", "Ordenar los pasos del proceso de marca", "Armar el brief de una pieza"],
  estrategia: ["Armar un diagnóstico del cliente con sus números", "Preparar los puntos para una reunión", "Proponer objetivos para el próximo mes"],
  tracking: ["Revisar que los leads lleguen bien al CRM", "Medir los tiempos de respuesta y de cada etapa", "Cruzar la pauta con las ventas del CRM"],
};

const FALLBACK: Look = { nick: "Esbirro", color: "#B50CC5" };

export const ESBIRROS = BRAIN_AREAS.map((a) => ({
  key: a.key,
  area: a.name,
  description: a.description,
  agent: `Especialista ${AGENT_NAME[a.key] ?? a.name}`,
  does: DOES[a.key] ?? [],
  ...(LOOK[a.key] ?? FALLBACK),
}));

export type Esbirro = (typeof ESBIRROS)[number];

export const esbirroOf = (key: string) => ESBIRROS.find((e) => e.key === key) ?? null;

// Herramientas de lib/agent/tools.ts que usa cada esbirro, con el cliente fijo.
// La lista final se cruza con los permisos del usuario (toolsFor): un área que
// la persona no tiene tampoco existe para el esbirro.
export const INTRANET_TOOLS: Record<string, string[]> = {
  seo: ["seo_busquedas", "web_metricas"],
  web: ["web_metricas", "seo_busquedas"],
  pauta: ["meta_metricas", "meta_campanas", "gads_metricas", "gads_campanas", "crm_resumen"],
  redes: ["meta_metricas", "meta_campanas"],
  branding: [],
  estrategia: ["meta_metricas", "gads_metricas", "crm_resumen", "crm_leads", "web_metricas", "seo_busquedas"],
  tracking: ["crm_resumen", "crm_leads", "crm_atencion", "crm_tiempos_etapas", "crm_propiedades", "web_metricas", "gads_metricas", "meta_metricas"],
};

// Cómo se llama cada herramienta de la intranet en la solapa Conexiones.
export const INTRANET_SOURCES: Record<string, string> = {
  seo_busquedas: "Search Console",
  web_metricas: "Clarity",
  meta_metricas: "Meta Ads",
  meta_campanas: "Meta Ads",
  gads_metricas: "Google Ads",
  gads_campanas: "Google Ads",
  crm_resumen: "CRM",
  crm_leads: "CRM",
  crm_atencion: "CRM",
  crm_tiempos_etapas: "CRM",
  crm_propiedades: "CRM",
};

export const intranetSources = (esbirro: string) => [...new Set((INTRANET_TOOLS[esbirro] ?? []).map((t) => INTRANET_SOURCES[t] ?? t))];

// ---------- Conexiones: siempre de un cliente ----------
//
// Una conexión es de un cliente (pedido 2026-12-18: "sí o sí por cliente") y la
// usan los esbirros que se marquen (el WordPress del cliente, para Webo y Seoby).
// Todas hablan MCP (Streamable HTTP): WordPress por su MCP Adapter y cualquier
// otra herramienta con "MCP personalizado". Para sumar una herramienta con su
// logo: agregarla acá, el logo en esbirrillos/conexiones/tool-logo.tsx y el valor
// en el check de kind (SQL).
export type ConnectionKind = "wordpress" | "n8n" | "metricool" | "meta_ads" | "semrush" | "ahrefs" | "notion" | "fireflies" | "klaviyo" | "mailchimp" | "framer" | "miro" | "canva" | "slack" | "mcp";

// Los filtros del catálogo.
export const TOOL_CATEGORIES = [
  { key: "redes", label: "Redes y anuncios" },
  { key: "seo", label: "SEO" },
  { key: "sitio", label: "Sitio web" },
  { key: "diseno", label: "Diseño" },
  { key: "mail", label: "Mail" },
  { key: "equipo", label: "Equipo y automatización" },
] as const;
export type ToolCategory = (typeof TOOL_CATEGORIES)[number]["key"];

// Cómo se autentica contra el servidor MCP.
// oauth: iniciando sesión en el servicio (lib/esbirros/oauth.ts).
export type ConnectionAuth = "none" | "token" | "basic" | "oauth";

export type ConnectionTool = {
  kind: ConnectionKind;
  label: string;
  // Una línea para el catálogo.
  tagline: string;
  // null = no es de un tema (Otra herramienta): aparece siempre.
  category: ToolCategory | null;
  // Otras palabras con las que se la puede buscar.
  keywords?: string;
  // Color de marca (logo y fondo suave).
  color: string;
  // Esbirros que la usan al conectarla (se puede cambiar).
  suggested: string[];
  // Autenticaciones que admite; la primera es la que propone.
  auths: ConnectionAuth[];
  // Quién da los accesos, si no se puede leer de su servidor MCP (Mailchimp a veces no lo
  // entrega).
  issuer?: string;
  // No deja registrar la intranet sola: usa una app creada a mano en el servicio, con sus
  // claves en el server (ownApp en lib/esbirros/own-app.ts). why: qué mostrar si faltan.
  app?: { why: string };
  // La cuenta es de quien la conecta: solo la usa esa persona, con cualquier cliente. La
  // política de Canva no deja que un asistente use la cuenta de otro.
  personal?: boolean;
  // Servidor único del servicio: no se pide la dirección y la clave solo va ahí.
  endpoint?: string;
  // Cómo manda la clave si no es "Authorization: Bearer".
  header?: { name: string; prefix: string };
  // Cuánto se espera cada llamada (sin nada, 45 s).
  timeoutMs?: number;
  // De dónde sale la clave, para el formulario.
  steps?: string[];
  // Qué tener en cuenta al iniciar sesión.
  loginSteps?: string[];
  // Qué pedirle al cliente para que nos dé acceso, sin que pase claves.
  invite?: string[];
};

export const CONNECTION_TOOLS: ConnectionTool[] = [
  {
    kind: "wordpress",
    category: "sitio",
    label: "WordPress",
    tagline: "El sitio del cliente: leer y preparar cambios en páginas y entradas.",
    color: "#21759B",
    suggested: ["web", "seo"],
    auths: ["basic", "token"],
    loginSteps: [
      "Vas al WordPress del sitio, entrás con tu usuario y tocás el botón para aprobar la conexión. Después volvés acá automáticamente.",
      "El esbirro va a poder lo mismo que ese usuario: conviene uno con rol Editor.",
    ],
    steps: ["Pegá el token que te haya dado quien maneja el sitio."],
    invite: [
      "En el WordPress, andá a Plugins → Añadir nuevo, buscá “MCP Adapter”, instalalo y activalo (necesita WordPress 6.9 o más nuevo).",
      "En Usuarios → Añadir nuevo, creanos un usuario con rol Editor con nuestro mail.",
    ],
  },
  {
    kind: "n8n",
    category: "equipo",
    label: "n8n",
    tagline: "Las automatizaciones del cliente: ver, correr y ajustar sus flujos.",
    color: "#EA4B71",
    suggested: ["tracking"],
    auths: ["oauth", "token"],
    timeoutMs: 120_000,
    loginSteps: [
      "Vas a ese n8n, entrás con tu usuario y aceptás el acceso.",
      "Antes, el dueño o un administrador tiene que prender el acceso por MCP: Configuración → Instance-level MCP.",
    ],
    invite: [
      "En tu n8n, andá a Configuración → Usuarios e invitanos con nuestro mail.",
      "En Configuración → Instance-level MCP, activá el acceso y habilitá los flujos con los que vamos a trabajar.",
    ],
    steps: [
      "En el n8n del cliente, activá el acceso por MCP y habilitá los flujos que quieras compartir.",
      "Copiá el token de acceso MCP. Si ya lo usás en otro lado, no generes uno nuevo: el anterior deja de andar.",
      "Pegá acá la dirección de ese n8n y el token.",
    ],
  },
  {
    kind: "metricool",
    category: "redes",
    label: "Metricool",
    tagline: "Redes: métricas, mejores horarios y publicaciones programadas.",
    color: "#2B6BE4",
    suggested: ["redes"],
    auths: ["oauth", "token"],
    endpoint: "https://ai.metricool.com/mcp",
    loginSteps: [
      "Vas a Metricool, entrás con la cuenta que maneja este cliente y aceptás el acceso.",
      "El esbirro va a ver todas las marcas de esa cuenta, no solo la de este cliente.",
    ],
    invite: ["En Metricool, invitá a nuestro mail como usuario de tu marca, con permiso para ver y programar."],
    header: { name: "X-Mc-Auth", prefix: "" },
    steps: [
      "En Metricool, entrá a Configuración de la cuenta → API y copiá la clave. Según el plan, puede no estar disponible.",
      "La clave puede dar acceso a todas las marcas de esa cuenta, no solo a la de este cliente.",
    ],
  },
  {
    kind: "meta_ads",
    category: "redes",
    label: "Meta Ads",
    tagline: "Campañas y anuncios desde Meta, además de las métricas que ya ve la intranet.",
    color: "#0467DF",
    suggested: ["pauta"],
    auths: ["token"],
    endpoint: "https://mcp.facebook.com/ads",
    invite: ["En tu Business Manager, agreganos como socios y compartinos la cuenta publicitaria con permiso para administrar campañas."],
    steps: [
      "En el Business Manager, creá un usuario del sistema con rol Empleado (con rol Administrador no funciona).",
      "Asignale solo la cuenta publicitaria de este cliente.",
      "Generá su token con los permisos ads_mcp_management y ads_read (o ads_management para poder hacer cambios).",
    ],
  },
  {
    kind: "semrush",
    category: "seo",
    label: "Semrush",
    tagline: "SEO: palabras clave, competidores y posiciones.",
    color: "#FF642D",
    suggested: ["seo"],
    auths: ["oauth", "token"],
    endpoint: "https://mcp.semrush.com/v2/mcp",
    loginSteps: ["Vas a Semrush, entrás con la cuenta y aceptás el acceso.", "Las consultas pueden gastar unidades del plan de esa cuenta."],
    header: { name: "Authorization", prefix: "Apikey " },
    steps: ["Copiá la clave de API de la cuenta de Semrush. Hace falta un plan con unidades de API: cada consulta las gasta."],
  },
  {
    kind: "ahrefs",
    category: "seo",
    label: "Ahrefs",
    tagline: "SEO: enlaces, palabras clave y contenido de la competencia.",
    color: "#054ADA",
    suggested: ["seo"],
    auths: ["oauth", "token"],
    endpoint: "https://api.ahrefs.com/mcp/mcp",
    loginSteps: ["Vas a Ahrefs, entrás con la cuenta y aceptás el acceso.", "Hace falta un plan pago; cada consulta gasta del plan."],
    steps: ["En Ahrefs, entrá a Configuración de la cuenta → API keys y generá una clave MCP (la de API común no sirve). Hace falta un plan pago."],
  },
  {
    kind: "notion",
    category: "equipo",
    label: "Notion",
    tagline: "Documentos y bases del espacio: planes, briefs y procesos.",
    color: "#4B4B4B",
    suggested: ["estrategia", "branding"],
    auths: ["oauth", "token"],
    endpoint: "https://mcp.notion.com/mcp",
    invite: ["En Notion, invitá a nuestro mail a las páginas con las que vamos a trabajar (Compartir → Invitar)."],
    loginSteps: [
      "Vas a Notion, elegís el espacio y aceptás el acceso.",
      "El esbirro va a ver lo mismo que esa cuenta: si el espacio es compartido, puede incluir páginas de otros clientes.",
    ],
    steps: [
      "En el portal de desarrolladores de Notion, creá un token MCP. Lo hace un dueño del espacio, con plan Business o Enterprise.",
      "Revisá a qué páginas llega: si el espacio es compartido, puede incluir las de otros clientes.",
    ],
  },
  {
    kind: "fireflies",
    category: "equipo",
    keywords: "reuniones transcripciones grabaciones notas llamadas",
    label: "Fireflies",
    tagline: "Reuniones grabadas: buscar qué se dijo, resúmenes y pendientes.",
    color: "#7A3FF2",
    suggested: ["estrategia"],
    auths: ["oauth", "token"],
    endpoint: "https://api.fireflies.ai/mcp",
    loginSteps: [
      "Vas a Fireflies, entrás con la cuenta y aceptás el acceso.",
      "El esbirro va a ver las reuniones de esa cuenta, también las de otros clientes.",
    ],
    steps: ["En Fireflies, entrá a Settings → Developer Settings y copiá la clave.", "Da acceso a las reuniones de esa cuenta, también las de otros clientes."],
  },
  {
    kind: "klaviyo",
    category: "mail",
    keywords: "email newsletter correo campañas flujos sms tienda",
    label: "Klaviyo",
    tagline: "Mails y automatizaciones de tiendas: campañas, flujos y resultados.",
    color: "#D9533B",
    suggested: ["pauta", "estrategia"],
    auths: ["oauth"],
    endpoint: "https://mcp.klaviyo.com/mcp",
    loginSteps: [
      "Vas a Klaviyo, entrás con la cuenta de este cliente y aceptás el acceso.",
      "La primera vez lo tiene que aprobar un administrador de esa cuenta, en Integrations.",
    ],
    invite: ["En Klaviyo, sumá a nuestro mail como usuario con rol Manager (o Admin, para aprobar la conexión la primera vez)."],
  },
  {
    kind: "mailchimp",
    category: "mail",
    keywords: "email newsletter correo campañas audiencias",
    label: "Mailchimp",
    tagline: "Newsletters: audiencias, campañas y resultados.",
    color: "#8A6D00",
    suggested: ["pauta", "estrategia"],
    auths: ["oauth"],
    endpoint: "https://mcp.mailchimp.com/mcp",
    issuer: "https://oauth.mailchimp.com",
    loginSteps: [
      "Vas a Mailchimp, entrás con la cuenta de este cliente y elegís los permisos. Viene marcado solo leer: para que prepare campañas, activá también “Write”.",
      "Puede pedirte entrar de nuevo cada tanto.",
    ],
    invite: ["En Mailchimp, sumá a nuestro mail como usuario de la cuenta (con rol Viewer solo podemos mirar; con Manager, preparar campañas)."],
  },
  {
    kind: "framer",
    category: "sitio",
    keywords: "web pagina landing cms",
    label: "Framer",
    tagline: "Sitios hechos en Framer: leer el proyecto y preparar cambios.",
    color: "#0055FF",
    suggested: ["web"],
    auths: ["oauth"],
    endpoint: "https://mcp.framer.com/mcp",
    loginSteps: ["Vas a Framer, entrás con tu cuenta y elegís el proyecto de este cliente."],
    invite: ["En Framer, invitá a nuestro mail al proyecto del sitio con permiso para editar."],
  },
  {
    kind: "miro",
    category: "diseno",
    keywords: "pizarra tablero diagramas workshop",
    label: "Miro",
    tagline: "Pizarras: leer tableros y armar esquemas.",
    color: "#A67C00",
    suggested: ["estrategia", "branding"],
    auths: ["oauth"],
    endpoint: "https://mcp.miro.com/",
    loginSteps: ["Vas a Miro, entrás con tu cuenta y elegís el equipo que tiene los tableros de este cliente.", "El esbirro va a ver los tableros de ese equipo a los que llega tu cuenta."],
    invite: ["En Miro, compartí con nuestro mail los tableros con los que vamos a trabajar."],
  },
  {
    kind: "canva",
    category: "diseno",
    keywords: "piezas plantillas posteos",
    label: "Canva",
    tagline: "Buscar, crear y editar tus diseños. Cada persona conecta su cuenta.",
    color: "#00A3AD",
    suggested: ["redes"],
    auths: ["oauth"],
    endpoint: "https://api.canva.com/connect/v1/mcp",
    issuer: "https://www.canva.com",
    personal: true,
    app: { why: "Falta un paso que hace un administrador una sola vez: cargar en Vercel las claves de la app de Canva." },
    loginSteps: [
      "Vas a Canva, entrás con tu cuenta y aceptás el acceso.",
      "La conexión es tuya: la usan los esbirros solo cuando les escribís vos, con cualquier cliente. Cada persona del equipo conecta la suya.",
      "El esbirro ve todos los diseños de esa cuenta. Si es personal, también los personales.",
    ],
  },
  {
    kind: "slack",
    category: "equipo",
    keywords: "chat mensajes canales conversaciones",
    label: "Slack",
    tagline: "Canales y mensajes: buscar lo que se habló y preparar mensajes.",
    color: "#611F69",
    suggested: ["estrategia"],
    auths: ["oauth"],
    endpoint: "https://mcp.slack.com/mcp",
    app: { why: "Falta un paso que hace un administrador una sola vez: crear la app de Slack de la intranet." },
    loginSteps: [
      "Vas a Slack, elegís el espacio y aceptás el acceso.",
      "El esbirro va a ver los canales de esa persona, también los privados y los de otros clientes. Los mensajes directos, no.",
    ],
  },
  {
    kind: "mcp",
    category: null,
    label: "Otra herramienta",
    tagline: "Cualquiera que tenga conexión MCP: Shopify, HubSpot y muchas más.",
    color: "#252851",
    suggested: [],
    auths: ["none", "token", "basic", "oauth"],
  },
];

// Pedidas para el catálogo pero que hoy no se pueden conectar desde el server: se
// muestran como pendientes, con el motivo.
export type PendingTool = { key: "illustrator" | "figma" | "linkedin"; category: ToolCategory; keywords?: string; label: string; why: string; color: string; suggested: string[]; instead?: ConnectionKind };

export const PENDING_TOOLS: PendingTool[] = [
  {
    key: "illustrator",
    category: "diseno",
    keywords: "adobe vectores logo",
    label: "Illustrator",
    why: "Su conexión corre dentro del programa, en la computadora de cada uno: la intranet no puede llegar.",
    color: "#D97700",
    suggested: ["branding"],
  },
  {
    key: "figma",
    category: "diseno",
    keywords: "prototipos interfaz ui",
    label: "Figma",
    why: "Figma solo deja conectar programas que ya aprobó. Hay que anotar la intranet en su lista de espera.",
    color: "#E0482E",
    suggested: ["branding", "web"],
  },
  {
    key: "linkedin",
    category: "redes",
    keywords: "publicaciones empresa",
    label: "LinkedIn",
    why: "Publicaciones y métricas de la página, a través de Metricool.",
    color: "#0A66C2",
    suggested: ["redes"],
    instead: "metricool",
  },
];

// WordPress a mano, para quien ya tiene la contraseña de aplicación.
export const WP_MANUAL_STEPS = [
  "En el WordPress del cliente, instalá y activá el plugin MCP Adapter.",
  "En Usuarios → Perfil → Contraseñas de aplicación, creá una para la intranet (mejor con un usuario Editor propio).",
  "Pegá acá la dirección del sitio, el usuario y esa contraseña.",
];

// Las formas de conectar una herramienta, de la más fácil a la más técnica, en palabras
// de todos los días. login: ir a la herramienta y volver; auto: la intranet se fija cómo
// se entra; ask: un mensaje para que lo haga otra persona.
export type ConnectionWay = ConnectionAuth | "login" | "auto" | "ask";
export type WayOption = { way: ConnectionWay; label: string; note: string };

// current: cómo está conectada, al editarla.
export function connectionWays(tool: ConnectionTool, current: ConnectionAuth | null): WayOption[] {
  const service = tool.kind === "mcp" ? "la herramienta" : tool.label;
  const ways: WayOption[] = [];
  if (current === "oauth") ways.push({ way: "oauth", label: "Seguir con la misma cuenta", note: "Cambiás quién la usa o el nombre, sin volver a entrar." });
  if (current === "none") ways.push({ way: "none", label: "Seguir igual", note: "Esta herramienta no pide clave." });
  if (tool.kind === "mcp") ways.push({ way: "auto", label: "Pegar la dirección y listo", note: "La intranet se fija sola si hay que entrar con usuario o poner una clave." });
  else if (tool.kind === "wordpress" || tool.auths.includes("oauth")) {
    ways.push({ way: "login", label: current ? "Entrar de nuevo o con otra cuenta" : "Entrar con usuario y contraseña", note: `Te lleva a ${service}, aceptás y volvés. No hay que copiar nada.` });
  }
  if (tool.auths.includes("basic")) {
    ways.push(
      tool.kind === "wordpress"
        ? { way: "basic", label: "Pegar una contraseña de aplicación", note: "Si ya la tenés creada o te la pasaron." }
        : { way: "basic", label: "Cargar un usuario y una contraseña", note: "Si la herramienta te los dio para conectarla." },
    );
  }
  // El token de WordPress es raro: solo si ya se usa.
  if (tool.auths.includes("token") && (tool.kind !== "wordpress" || current === "token")) {
    ways.push({ way: "token", label: "Pegar una clave", note: "Un código que se copia de la configuración de " + service + "." });
  }
  // Una cuenta personal no la puede conectar otro.
  if (!current && !tool.personal) ways.push({ way: "ask", label: "Pedírselo a otra persona", note: "Te armamos el mensaje con el paso a paso para mandar." });
  return ways;
}

const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

type Listed = { label: string; category: ToolCategory | null; keywords?: string; suggested: string[] };

// Buscador y filtros del catálogo. Se busca por palabras sueltas, sin acentos, en el
// nombre, el tema, sus palabras clave y los esbirros que la usan.
export function matchesTool(t: Listed & { tagline?: string }, f: { query: string; category: string }) {
  if (f.category && t.category !== f.category) return false;
  const text = plain(
    [t.label, t.tagline, t.keywords, TOOL_CATEGORIES.find((c) => c.key === t.category)?.label, ...t.suggested.map((k) => esbirroOf(k)?.nick)].filter(Boolean).join(" "),
  );
  return plain(f.query).split(/\s+/).every((w) => text.includes(w));
}

export const connectionTool = (kind: string) => CONNECTION_TOOLS.find((t) => t.kind === kind) ?? CONNECTION_TOOLS[CONNECTION_TOOLS.length - 1];
// Las de otra persona no se ven ni se usan.
export const isPersonal = (kind: string) => !!CONNECTION_TOOLS.find((t) => t.kind === kind)?.personal;
export const canUseConnection = (c: { kind: string; created_by: string | null }, userId: string) => !isPersonal(c.kind) || c.created_by === userId;
export const isConnectionKind = (v: unknown): v is ConnectionKind => CONNECTION_TOOLS.some((t) => t.kind === v);
export const isConnectionAuth = (v: unknown): v is ConnectionAuth => v === "none" || v === "token" || v === "basic" || v === "oauth";

// Endpoint del plugin oficial "MCP Adapter" de WordPress.
export const WP_MCP_PATH = "/wp-json/mcp/mcp-adapter-default-server";

// Con la dirección del sitio arma la del MCP; si ya es un endpoint, la deja.
export function wordpressMcpUrl(raw: string) {
  const v = raw.trim().replace(/\/+$/, "");
  if (!v || /\/wp-json\/|[?&]rest_route=/.test(v)) return v;
  return `${/^https?:\/\//i.test(v) ? v : `https://${v}`}${WP_MCP_PATH}`;
}

// El MCP propio de una instancia de n8n: con la dirección del sitio (o de cualquier
// pantalla suya) arma la del servidor; si ya es un endpoint MCP, la deja.
export const N8N_MCP_PATH = "/mcp-server/http";

export function n8nMcpUrl(raw: string) {
  const v = raw.trim().replace(/\/+$/, "");
  if (!v || /\/mcp(-server|-test)?\//.test(v)) return v;
  try {
    return `${new URL(/^https?:\/\//i.test(v) ? v : `https://${v}`).origin}${N8N_MCP_PATH}`;
  } catch {
    return v;
  }
}

// La dirección a la que se conecta cada herramienta. Con servidor único manda el
// catálogo, no lo que llegue del formulario.
export function connectionUrl(kind: ConnectionKind, raw: string) {
  if (kind === "wordpress") return wordpressMcpUrl(raw);
  if (kind === "n8n") return n8nMcpUrl(raw);
  return connectionTool(kind).endpoint ?? raw;
}

// Lo que el navegador ve de una conexión: nunca el secreto.
export type EsbirroConnection = {
  id: string;
  clientId: string;
  // Qué esbirros la usan.
  esbirros: string[];
  kind: ConnectionKind;
  name: string;
  url: string;
  auth: ConnectionAuth;
  username: string | null;
  hasSecret: boolean;
  // Herramientas que ofrece y nombre del servidor, de la última prueba.
  // readOnly: corre sola (solo lee). executor: lee y escribe según lo que se le
  // pida; se decide en cada uso (lib/esbirros/review.ts).
  tools: { name: string; description: string; readOnly: boolean; executor: boolean }[];
  account: string | null;
  checkedAt: string | null;
  checkError: string | null;
};

// Lo que un esbirro tiene a mano con un cliente (botón "Herramientas" del chat).
export type EsbirroToolbox = {
  connections: EsbirroConnection[];
  // Conectadas en el cliente, pero que este esbirro no tiene marcadas.
  others: string[];
  sources: string[];
  skills: string[];
};

export type ActionStatus = "pendiente" | "rechazada" | "hecha" | "fallida";

export type EsbirroAction = {
  id: string;
  tool: string;
  summary: string;
  // Lo que se va a mandar, entero: es lo que revisa quien aprueba.
  input: Record<string, unknown>;
  status: ActionStatus;
  result: string | null;
  createdAt: string;
};

export type MemoryFile = { path: string; content: string; updatedAt: string };

// Eventos del SSE de /api/esbirrillos.
export type EsbirroEvent =
  | { type: "thread"; id: string }
  | { type: "tool"; name: string }
  | { type: "text"; text: string }
  | { type: "action"; action: EsbirroAction }
  // Se acabó el tiempo de esta pasada: el avance quedó guardado y hay que pedir
  // seguir. text = la respuesta hasta acá (lo escrito a medias se vuelve a escribir).
  | { type: "continue"; text: string }
  | { type: "done" }
  | { type: "error"; message: string };

// Un pedido sin terminar, al entrar al chat. running: lo está haciendo; paused: hay que
// pedir que siga; old: quedó a medias hace rato (se ofrece seguir).
export type EsbirroWork = { status: "running" | "paused" | "old"; answer: string };

export type EsbirroMessage = { role: "user" | "assistant"; content: string; createdAt: string };
