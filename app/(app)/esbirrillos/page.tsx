import { Topbar } from "@/components/topbar";
import { getClients } from "@/lib/data";
import { EsbirrillosView } from "./esbirrillos-view";

// Esbirrillos (pedido 2026-12-15): un chat con un agente por área del estudio
// ("Especialista SEO", "Especialista WEB"…) que actúa con el criterio y el
// contexto del Cerebro de esa área (lib/brains.ts) y, más adelante, sobre
// herramientas por MCP. Por ahora es solo la interfaz, sin lógica. Como Reuniones
// y el Agente, no es de un área: lo ve todo el equipo. Los clientes son los que
// cada uno ve (RLS: los asignados; un admin, todos).
export default async function EsbirrillosPage() {
  const clients = (await getClients()).map(({ id, name, initials, logoUrl }) => ({ id, name, initials, logoUrl }));
  return (
    <>
      <Topbar crumb="Qualita" title="Esbirrillos" />
      <EsbirrillosView clients={clients} />
    </>
  );
}
