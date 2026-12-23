// Zona de las cuentas de clientes (/mi-empresa). Solo server.
import { cache } from "react";
import { type ClientSession, getClientSession } from "./auth";
import { calendarConfigured } from "./calendar";
import { driveConfigured } from "./drive";
import { isTabHidden, tabForClient, type TabKey } from "./client-tabs";
import { type Client, getAllClients } from "./data";

export type ClientZone = { session: ClientSession; client: Client };

// Cuenta activa + su empresa, memorizado por request: lo usan el layout y cada
// página (se renderizan en paralelo, así que cada una valida por su cuenta).
// getAllClients lee con la sesión: la RLS le devuelve solo su empresa.
export const getClientZone = cache(async (): Promise<ClientZone | null> => {
  const session = await getClientSession();
  if (!session?.active) return null;
  const client = (await getAllClients()).find((c) => c.id === session.clientId);
  return client ? { session, client } : null;
});

// Pestañas que ve el cliente: solo las de integraciones conectadas, así no
// aparecen pantallas vacías que dependen de algo que configura el equipo.
export const CLIENT_BASE = "/mi-empresa";

// Además, el equipo puede desactivar cualquiera (menos Vista general) desde
// "Editar cliente"; esas no aparecen aunque la integración esté conectada.
export type ClientNavTab = { href: string; label: string; children?: { href: string; label: string }[] };

// Las de Tracking que salen del CRM van como desplegable de CRM (pedido
// 2026-12-14: "deberían desprenderse de CRM, como un desplegable"). Si CRM está
// apagada para el cliente, quedan sueltas.
const UNDER_CRM: readonly TabKey[] = ["tiempos", "ciclo", "conversaciones"];

export function clientTabs(client: Client): ClientNavTab[] {
  const tabs: { href: string; label: string; show: boolean; tab?: TabKey }[] = [
    // El portal, primero de todo (pedido).
    { href: `${CLIENT_BASE}/portal`, label: "Calendario", show: client.conn.notion, tab: "portal" },
    { href: CLIENT_BASE, label: "Vista general", show: true },
    { href: `${CLIENT_BASE}/meta`, label: "META", show: client.conn.meta, tab: "meta" },
    { href: `${CLIENT_BASE}/gads`, label: "GADS", show: client.conn.google_ads, tab: "gads" },
    { href: `${CLIENT_BASE}/crm`, label: "CRM", show: client.conn.crm, tab: "crm" },
    // Arrancan apagadas (CLIENT_DEFAULT_OFF): el equipo las prende por cliente.
    { href: `${CLIENT_BASE}/tiempos`, label: "Tiempos de respuesta", show: client.conn.crm, tab: "tiempos" },
    { href: `${CLIENT_BASE}/ciclo`, label: "Ciclo de venta", show: client.conn.crm, tab: "ciclo" },
    { href: `${CLIENT_BASE}/conversaciones`, label: "Conversaciones", show: client.conn.crm, tab: "conversaciones" },
    { href: `${CLIENT_BASE}/web`, label: "WEB", show: client.conn.clarity, tab: "web" },
    {
      href: `${CLIENT_BASE}/seo`,
      label: "SEO",
      show: client.integrations.search_console.connected && !!client.integrations.search_console.accountRef,
      tab: "seo",
    },
    { href: `${CLIENT_BASE}/reuniones`, label: "Reuniones", show: calendarConfigured(), tab: "reuniones" },
    { href: `${CLIENT_BASE}/drive`, label: "Repositorio", show: client.conn.drive && driveConfigured(), tab: "drive" },
    { href: `${CLIENT_BASE}/guias`, label: "Guías", show: client.conn.drive && !!client.guidesFolder && driveConfigured(), tab: "guias" },
    // Siempre visible: si no hay nadie asignado, la vista lo dice.
    { href: `${CLIENT_BASE}/equipo`, label: "Equipo", show: true, tab: "equipo" },
    // Arranca apagada (CLIENT_DEFAULT_OFF): el equipo la prende por cliente.
    { href: `${CLIENT_BASE}/marca`, label: "Manual de marca", show: true, tab: "marca" },
    // Solo Disegno Milano, y también arranca apagada.
    { href: `${CLIENT_BASE}/vendedores`, label: "Automatización", show: tabForClient("vendedores", client.slug), tab: "vendedores" },
  ];
  const visible = tabs.filter((t) => t.show && !(t.tab && isTabHidden(client.hiddenTabs, "client", t.tab)));
  const crm = visible.some((t) => t.tab === "crm");
  const children = visible.filter((t) => t.tab && UNDER_CRM.includes(t.tab)).map(({ href, label }) => ({ href, label }));
  return visible
    .filter((t) => !(crm && t.tab && UNDER_CRM.includes(t.tab)))
    .map(({ href, label, tab }) => (tab === "crm" && children.length ? { href, label, children } : { href, label }));
}
