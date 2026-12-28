import { getClientsWithStudio } from "@/lib/data";
import { EsbirrillosView } from "./esbirrillos-view";

// Esbirrillos: un agente por área del estudio ("Especialista SEO", "Especialista
// WEB"…) que trabaja sobre un cliente con el criterio del Cerebro de esa área, la
// biblioteca de skills del área, su memoria y sus conexiones (lib/esbirros/). Como
// Reuniones y el Agente, no es de un área: lo ve todo el equipo. Los clientes son
// los que cada uno ve (RLS: los asignados; un admin, todos) y, primero, Qualita.
export default async function EsbirrillosPage() {
  const clients = (await getClientsWithStudio()).map(({ id, slug, name, initials, logoUrl }) => ({ id, slug, name, initials, logoUrl }));
  return <EsbirrillosView clients={clients} />;
}
