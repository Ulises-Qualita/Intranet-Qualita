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
export type ConnectionKind = "wordpress" | "mcp";

// Cómo se autentica contra el servidor MCP.
export type ConnectionAuth = "none" | "token" | "basic";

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
    kind: "mcp",
    label: "MCP personalizado",
    tagline: "Cualquier herramienta con un servidor MCP remoto: Notion, Shopify, HubSpot…",
    color: "#252851",
    suggested: [],
    auths: ["none", "token", "basic"],
  },
];

export const connectionTool = (kind: string) => CONNECTION_TOOLS.find((t) => t.kind === kind) ?? CONNECTION_TOOLS[CONNECTION_TOOLS.length - 1];
export const isConnectionKind = (v: unknown): v is ConnectionKind => CONNECTION_TOOLS.some((t) => t.kind === v);
export const isConnectionAuth = (v: unknown): v is ConnectionAuth => v === "none" || v === "token" || v === "basic";

// Endpoint del plugin oficial "MCP Adapter" de WordPress.
export const WP_MCP_PATH = "/wp-json/mcp/mcp-adapter-default-server";

// Con la dirección del sitio arma la del MCP; si ya es un endpoint, la deja.
export function wordpressMcpUrl(raw: string) {
  const v = raw.trim().replace(/\/+$/, "");
  if (!v || /\/wp-json\/|[?&]rest_route=/.test(v)) return v;
  return `${/^https?:\/\//i.test(v) ? v : `https://${v}`}${WP_MCP_PATH}`;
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
  | { type: "done" }
  | { type: "error"; message: string };

export type EsbirroMessage = { role: "user" | "assistant"; content: string; createdAt: string };
