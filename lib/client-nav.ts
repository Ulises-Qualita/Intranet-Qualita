// Solapas del panel de un cliente para el equipo: el catálogo y las que ve cada
// quien. Sin imports de server. Lo usan el layout del cliente (la barra) y la
// entrada del panel interno de Qualita, que no tiene Vista general y abre en la
// primera solapa que haya.
import { type AreaKey, type Profile, canAccess } from "./auth-shared";
import { type HiddenTabs, type TabKey, isTabHidden } from "./client-tabs";
import { SELLERS_CLIENT } from "./sellers";
import { SHOW_TASKS } from "./tasks";

// Solo las vistas de consulta del cliente. Editar se entra desde la tabla de
// /clientes: es una acción de gestión, no una solapa que se mire a diario.
// tab: la clave con que se desactiva en "Editar cliente" (lib/client-tabs.ts);
// Vista general no tiene, siempre se ve.
// only: slug del único cliente que la tiene (no va en CLIENT_TABS: no se apaga).
export type ClientNavItem = { suffix: string; label: string; area: AreaKey; tab?: TabKey; only?: string };

const CLIENT_NAV = (
  [
    { suffix: "", label: "Vista general", area: "clientes" },
    { suffix: "/meta", label: "META", area: "meta", tab: "meta" },
    // Google Ads: misma área que META (publicidad). Solo en el panel del equipo.
    { suffix: "/gads", label: "GADS", area: "meta", tab: "gads" },
    { suffix: "/crm", label: "CRM", area: "crm", tab: "crm" },
    // Quién recibe las consultas nuevas (n8n). Solo Disegno Milano, solo equipo.
    { suffix: "/vendedores", label: "Vendedores", area: "clientes", only: SELLERS_CLIENT },
    // Etiquetas del sitio. Solo en el panel del equipo.
    { suffix: "/gtm", label: "GTM", area: "clientes", tab: "gtm" },
    // Sacadas del CRM (2026-12-04): cuánto tardan en contestar (solo Kommo), cuánto
    // dura una venta y cuánto pasa un lead en cada etapa, y las conversaciones
    // (todavía vacía). Solo en el panel del equipo.
    { suffix: "/tiempos", label: "Tiempos de respuesta", area: "crm", tab: "tiempos" },
    { suffix: "/ciclo", label: "Ciclo de venta", area: "crm", tab: "ciclo" },
    { suffix: "/conversaciones", label: "Conversaciones", area: "crm", tab: "conversaciones" },
    // Qué dicen los leads en los chats: tasa de confusión de servicio. Solo equipo.
    { suffix: "/social-listening", label: "Social Listening", area: "crm", tab: "listening" },
    // Solo en el panel del equipo: la cuenta del cliente no la tiene.
    { suffix: "/reportes", label: "Reportes", area: "clientes", tab: "reportes" },
    // Sin área propia: analítica del sitio, para quien ya ve el panel del cliente.
    { suffix: "/web", label: "WEB", area: "clientes", tab: "web" },
    // Búsquedas en Google (Search Console). Solo en el panel del equipo.
    { suffix: "/seo", label: "SEO", area: "clientes", tab: "seo" },
    // Google Analytics del sitio. Solo en el panel del equipo.
    { suffix: "/ga4", label: "GA4", area: "clientes", tab: "ga4" },
    // Brandbook del cliente. Para la cuenta del cliente arranca apagada.
    { suffix: "/marca", label: "Manual de marca", area: "clientes", tab: "marca" },
    // Sin área propia, como WEB: los archivos del cliente.
    { suffix: "/drive", label: "Repositorio", area: "clientes", tab: "drive" },
    // Videos tutoriales de las plataformas del cliente: una carpeta dentro de su Drive.
    { suffix: "/guias", label: "Guías", area: "clientes", tab: "guias" },
    { suffix: "/reuniones", label: "Reuniones", area: "clientes", tab: "reuniones" },
    { suffix: "/portal", label: "Calendario", area: "clientes", tab: "portal" },
    { suffix: "/tareas", label: "Tareas", area: "tareas", tab: "tareas" },
    { suffix: "/equipo", label: "Equipo", area: "clientes", tab: "equipo" },
  ] satisfies ClientNavItem[]
).filter((item) => SHOW_TASKS || item.suffix !== "/tareas");

// Solapas padre (pedido: "tengo muchas solapas en los clientes"; el usuario eligió
// 6 padres con Marca aparte y una segunda fila de sub-solapas). El orden de
// CLIENT_NAV ya sigue estos grupos; la barra (components/client-tabs-bar.tsx) junta
// las de cada grupo en un padre. Un grupo con una sola solapa visible se muestra
// como esa solapa, sin padre. Lo que no está en un grupo va suelto (Vista general,
// Manual de marca, Redes, Cerebros).
export const TAB_GROUPS: { key: string; label: string; suffixes: string[] }[] = [
  { key: "tracking", label: "Tracking", suffixes: ["/meta", "/gads", "/crm", "/vendedores", "/gtm", "/tiempos", "/ciclo", "/conversaciones", "/social-listening", "/reportes"] },
  { key: "web", label: "Web", suffixes: ["/web", "/seo", "/ga4"] },
  { key: "archivos", label: "Archivos", suffixes: ["/drive", "/guias"] },
  { key: "proyecto", label: "Proyecto", suffixes: ["/reuniones", "/portal", "/tareas", "/equipo"] },
];

// Panel interno de Qualita (client.internal): no tiene Vista general ni estas
// solapas (pedido del usuario), y suma dos propias que todavía están en
// construcción (clientes/[id]/redes y /cerebros).
export const INTERNAL_OFF: readonly TabKey[] = [
  "meta",
  "gads",
  "crm",
  "tiempos",
  "ciclo",
  "conversaciones",
  "listening",
  "reuniones",
  "drive",
  "guias",
  "reportes",
  "portal",
];
const INTERNAL_EXTRA: ClientNavItem[] = [
  { suffix: "/redes", label: "Redes", area: "clientes" },
  { suffix: "/cerebros", label: "Cerebros", area: "clientes" },
];

// Primero el grupo Web y después GTM (pedido 2026-12-21); el resto, como en CLIENT_NAV.
const INTERNAL_FIRST = TAB_GROUPS.find((g) => g.key === "web")?.suffixes ?? [];
const INTERNAL_ON: ClientNavItem[] = CLIENT_NAV.filter((item) => item.suffix !== "" && !item.only && !(item.tab && INTERNAL_OFF.includes(item.tab)));
const INTERNAL_NAV = [
  ...INTERNAL_ON.filter((item) => INTERNAL_FIRST.includes(item.suffix)),
  ...INTERNAL_ON.filter((item) => !INTERNAL_FIRST.includes(item.suffix)),
];

// Las solapas que ve este usuario en el panel de este cliente, en orden.
export function teamNav(client: { slug?: string; internal: boolean; hiddenTabs: HiddenTabs }, profile: Profile | null): ClientNavItem[] {
  const list = client.internal
    ? [...INTERNAL_NAV, ...INTERNAL_EXTRA]
    : CLIENT_NAV.filter((item) => !item.only || item.only === client.slug);
  return list.filter((item) => canAccess(profile, item.area) && !(item.tab && isTabHidden(client.hiddenTabs, "team", item.tab)));
}
