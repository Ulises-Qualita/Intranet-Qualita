import { ClientAvatar } from "@/components/client-avatar";
import { Card, EmptyState, NoAccess, Pill } from "@/components/ui";
import { getSession } from "@/lib/auth";
import { getClients } from "@/lib/data";

// Monitor n8n: por ahora solo la interfaz (pedido 2026-12-23: "por ahora no lo
// conectemos"). Lista los clientes activos que ve cada uno (RLS: un miembro,
// los asignados); no llama a n8n ni inventa datos.
export default async function ItN8nPage() {
  const session = await getSession();
  if (!session?.profile?.active) return <NoAccess />;
  const clients = await getClients();

  return (
    <section className="view">
      <Card title="Automatizaciones de los clientes" action={<Pill variant="pendiente">No conectado</Pill>}>
        <p className="it-lead">
          Este monitor todavía no está conectado a n8n. Cuando se conecte, acá se va a ver de cada cliente:
        </p>
        <ul className="notes">
          <li>
            <b>Automatizaciones:</b> cuáles tiene y si están activas.
          </li>
          <li>
            <b>Últimas ejecuciones:</b> cuándo corrió cada una y cómo terminó.
          </li>
          <li>
            <b>Errores:</b> qué falló y en qué paso.
          </li>
        </ul>
      </Card>

      <Card title="Clientes" hint={`${clients.length} ${clients.length === 1 ? "activo" : "activos"}`} className="mt-4">
        {clients.length === 0 ? (
          <EmptyState label="Sin clientes">No tenés clientes activos asignados.</EmptyState>
        ) : (
          <div className="table-wrap">
          <table className="ctable stacked">
            <thead>
              <tr>
                <th>Cliente</th>
                <th>n8n</th>
              </tr>
            </thead>
            <tbody>
              {clients.map((c) => (
                <tr key={c.id}>
                  <td>
                    <div className="cl-cell">
                      <ClientAvatar client={c} />
                      <b>{c.name}</b>
                    </div>
                  </td>
                  <td data-label="n8n">
                    <Pill variant="pendiente">No conectado</Pill>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        )}
      </Card>
    </section>
  );
}
