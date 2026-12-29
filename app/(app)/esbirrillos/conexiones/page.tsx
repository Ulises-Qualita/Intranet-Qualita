import { getBrainSkill } from "@/lib/brain-skills";
import { getClientsWithStudio } from "@/lib/data";
import { CONNECTION_TOOLS, ESBIRROS } from "@/lib/esbirros-shared";
import { esbirroSession } from "@/lib/esbirros/access";
import { listConnections } from "@/lib/esbirros/connections";
import { librarySkills } from "@/lib/esbirros/library";
import { ownApp } from "@/lib/esbirros/own-app";
import { EmptyState, NoAccess } from "@/components/ui";
import { ConnectionsView } from "./connections-view";

// Conexiones (pedido 2026-12-18): siempre de un cliente. Se elige el cliente
// (?cliente=slug; sin nada, el primero) y se ve lo que tiene conectado, qué
// esbirros lo usan y el catálogo de herramientas para sumar otra. Solo los
// clientes que ve cada uno, más Qualita (primero: sin ?cliente= arranca ahí).
export default async function ConexionesPage({ searchParams }: { searchParams: Promise<{ cliente?: string }> }) {
  const session = await esbirroSession();
  if (!session) return <NoAccess />;

  const [clients, { cliente }] = await Promise.all([getClientsWithStudio(), searchParams]);
  const client = clients.find((c) => c.slug === cliente) ?? clients[0];
  if (!client) {
    return (
      <section className="view">
        <EmptyState label="Sin clientes">Las conexiones son de un cliente: cuando tengas uno asignado, lo vas a ver acá.</EmptyState>
      </section>
    );
  }

  const [connections, brains] = await Promise.all([
    listConnections(client.id, session.user.id).catch(() => null),
    Promise.all(
      ESBIRROS.map(async (e) => {
        const [skill, library] = await Promise.all([getBrainSkill(e.key).catch(() => null), librarySkills(e.key)]);
        return [e.key, { skill: skill ? `v${skill.version}` : null, library: library.length }] as const;
      }),
    ),
  ]);

  return (
    <ConnectionsView
      key={client.id}
      clients={clients.map(({ id, slug, name, initials, logoUrl, internal }) => ({ id, slug, name, initials, logoUrl, internal: !!internal }))}
      client={{ id: client.id, slug: client.slug, name: client.name, initials: client.initials, logoUrl: client.logoUrl, internal: !!client.internal }}
      connections={connections ?? []}
      isAdmin={session.profile?.role === "admin"}
      needsApp={CONNECTION_TOOLS.filter((t) => t.app && !ownApp(t.kind)).map((t) => t.kind)}
      missingTable={connections === null}
      brains={Object.fromEntries(brains)}
    />
  );
}
