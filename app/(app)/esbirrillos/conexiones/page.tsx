import { getBrainSkill } from "@/lib/brain-skills";
import { getClients } from "@/lib/data";
import { ESBIRROS } from "@/lib/esbirros-shared";
import { esbirroSession } from "@/lib/esbirros/access";
import { listConnections } from "@/lib/esbirros/connections";
import { librarySkills } from "@/lib/esbirros/library";
import { NoAccess } from "@/components/ui";
import { ConnectionsView } from "./connections-view";

// Conexiones (pedido 2026-12-18): a qué está conectado cada esbirro —su cerebro,
// su biblioteca, las herramientas de la intranet— y, por cliente, lo que se le
// conecta (WordPress, servidores MCP). Solo los clientes que ve cada uno.
export default async function ConexionesPage() {
  const session = await esbirroSession();
  if (!session) return <NoAccess />;

  const clients = await getClients();
  const [connections, brains] = await Promise.all([
    listConnections(clients.map((c) => c.id)).catch(() => null),
    Promise.all(
      ESBIRROS.map(async (e) => {
        const [skill, library] = await Promise.all([getBrainSkill(e.key).catch(() => null), librarySkills(e.key)]);
        return [e.key, { skill: skill ? `v${skill.version}` : null, library: library.length }] as const;
      }),
    ),
  ]);

  return (
    <ConnectionsView
      clients={clients.map(({ id, name, initials, logoUrl }) => ({ id, name, initials, logoUrl }))}
      connections={connections ?? []}
      missingTable={connections === null}
      brains={Object.fromEntries(brains)}
    />
  );
}
