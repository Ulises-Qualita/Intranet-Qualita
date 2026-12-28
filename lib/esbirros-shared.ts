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
export type ConnectionKind = "wordpress" | "n8n" | "metricool" | "meta_ads" | "semrush" | "ahrefs" | "notion" | "mcp";

// Cómo se autentica contra el servidor MCP.
// oauth: iniciando sesión en el servicio (lib/esbirros/oauth.ts).
export type ConnectionAuth = "none" | "token" | "basic" | "oauth";

export type ConnectionTool = {
  kind: ConnectionKind;
  label: string;
  // Una línea para el catálogo.
  tagline: string;
  // Color de marca (logo y fondo suave).
  color: string;
  // Esbirros que la usan al conectarla (se puede cambiar).
  suggested: string[];
  // Autenticaciones que admite; la primera es la que propone.
  auths: ConnectionAuth[];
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
};

export const CONNECTION_TOOLS: ConnectionTool[] = [
  {
    kind: "wordpress",
    label: "WordPress",
    tagline: "El sitio del cliente por su MCP: páginas, entradas y lo que exponga el plugin.",
    color: "#21759B",
    suggested: ["web", "seo"],
    auths: ["basic", "token"],
  },
  {
    kind: "n8n",
    label: "n8n",
    tagline: "Las automatizaciones del cliente: ver, correr y ajustar sus flujos.",
    color: "#EA4B71",
    suggested: ["tracking"],
    auths: ["token"],
    timeoutMs: 120_000,
    steps: [
      "En el n8n del cliente, activá el acceso por MCP y habilitá los flujos que quieras compartir.",
      "Copiá el token de acceso MCP. Si ya lo usás en otro lado, no generes uno nuevo: el anterior deja de andar.",
      "Pegá acá la dirección de ese n8n y el token.",
    ],
  },
  {
    kind: "metricool",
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
    header: { name: "X-Mc-Auth", prefix: "" },
    steps: [
      "En Metricool, entrá a Configuración de la cuenta → API y copiá la clave. Según el plan, puede no estar disponible.",
      "La clave puede dar acceso a todas las marcas de esa cuenta, no solo a la de este cliente.",
    ],
  },
  {
    kind: "meta_ads",
    label: "Meta Ads",
    tagline: "Campañas y anuncios desde Meta, además de las métricas que ya ve la intranet.",
    color: "#0467DF",
    suggested: ["pauta"],
    auths: ["token"],
    endpoint: "https://mcp.facebook.com/ads",
    steps: [
      "En el Business Manager, creá un usuario del sistema con rol Empleado (con rol Administrador no funciona).",
      "Asignale solo la cuenta publicitaria de este cliente.",
      "Generá su token con los permisos ads_mcp_management y ads_read (o ads_management para poder hacer cambios).",
    ],
  },
  {
    kind: "semrush",
    label: "Semrush",
    tagline: "SEO: palabras clave, competidores y posiciones.",
    color: "#FF642D",
    suggested: ["seo"],
    auths: ["token"],
    endpoint: "https://mcp.semrush.com/v2/mcp",
    header: { name: "Authorization", prefix: "Apikey " },
    steps: ["Copiá la clave de API de la cuenta de Semrush. Hace falta un plan con unidades de API: cada consulta las gasta."],
  },
  {
    kind: "ahrefs",
    label: "Ahrefs",
    tagline: "SEO: enlaces, palabras clave y contenido de la competencia.",
    color: "#054ADA",
    suggested: ["seo"],
    auths: ["token"],
    endpoint: "https://api.ahrefs.com/mcp/mcp",
    steps: ["En Ahrefs, entrá a Configuración de la cuenta → API keys y generá una clave MCP (la de API común no sirve). Hace falta un plan pago."],
  },
  {
    kind: "notion",
    label: "Notion",
    tagline: "Documentos y bases del espacio: planes, briefs y procesos.",
    color: "#4B4B4B",
    suggested: ["estrategia", "branding"],
    auths: ["oauth", "token"],
    endpoint: "https://mcp.notion.com/mcp",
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
    kind: "mcp",
    label: "MCP personalizado",
    tagline: "Cualquier otra herramienta con un servidor MCP remoto: Shopify, HubSpot…",
    color: "#252851",
    suggested: [],
    auths: ["none", "token", "basic"],
  },
];

// Pedidas para el catálogo pero que hoy no se pueden conectar desde el server: se
// muestran como pendientes, con el motivo.
export type PendingTool = { key: "canva" | "illustrator"; label: string; why: string; color: string; suggested: string[] };

export const PENDING_TOOLS: PendingTool[] = [
  {
    key: "canva",
    label: "Canva",
    why: "Se conecta iniciando sesión, pero antes hay que crear una app de Qualita en el portal de Canva.",
    color: "#00A3AD",
    suggested: ["redes"],
  },
  {
    key: "illustrator",
    label: "Illustrator",
    why: "Su conexión corre dentro del programa, en la computadora de cada uno: la intranet no puede llegar.",
    color: "#D97700",
    suggested: ["branding"],
  },
];

export const connectionTool = (kind: string) => CONNECTION_TOOLS.find((t) => t.kind === kind) ?? CONNECTION_TOOLS[CONNECTION_TOOLS.length - 1];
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
