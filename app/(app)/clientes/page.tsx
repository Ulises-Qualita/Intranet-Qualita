import Link from "next/link";
import { ClientAvatar } from "@/components/client-avatar";
import { Icon } from "@/components/icons";
import { IntegrationDialog } from "@/components/integration-dialog";
import { Topbar } from "@/components/topbar";
import { Card, EmptyState, NoAccess } from "@/components/ui";
import { UserAvatar } from "@/components/user-avatar";
import { getAreaSession } from "@/lib/auth";
import { getAllClients, getTeam } from "@/lib/data";
import { INTEGRATIONS } from "@/lib/integrations";
import { ClientStatusSelect } from "./client-status-select";
import { ClientsTable } from "./clients-table";
import { CreateClientDialog } from "./create-client-dialog";
import { DeleteClientButton } from "./delete-client-button";

// Clientes del estudio en una tabla (pedido 2026-12-15: se probó en tarjetas y se
// volvió a la tabla, con mejor UI). Arriba, filtro por estado y buscador
// (clients-table.tsx); cada fila la arma el server.
export default async function ClientesPage() {
  const session = await getAreaSession("clientes");
  if (!session) {
    return (
      <>
        <Topbar crumb="Qualita" title="Clientes" />
        <NoAccess />
      </>
    );
  }

  const isAdmin = session.profile?.role === "admin";
  // Sin el panel interno de Qualita, que va aparte en la barra lateral. Los
  // inactivos, al final.
  const [clients, team] = await Promise.all([
    getAllClients().then((all) => all.filter((c) => !c.internal).sort((a, b) => Number(b.active) - Number(a.active))),
    getTeam(),
  ]);
  const members = new Map(team.map((m) => [m.id, m]));

  const rows = clients.map((c) => {
    const assignees = c.assigneeIds.map((id) => members.get(id)).filter((m) => m !== undefined);
    // Las conectadas primero: se lee de un vistazo qué tiene y qué falta.
    const integrations = [...INTEGRATIONS].sort(
      (a, b) => Number(c.integrations[b.value].connected) - Number(c.integrations[a.value].connected),
    );
    const connected = INTEGRATIONS.filter(({ value }) => c.integrations[value].connected).length;
    const about = [c.sector, c.domain].filter(Boolean).join(" · ");
    return {
      id: c.id,
      status: c.status,
      search: [c.name, c.sector, c.domain, ...assignees.map((m) => m.name)].filter(Boolean).join(" "),
      row: (
        <tr className={c.active ? undefined : "off"}>
          <td>
            <Link href={`/clientes/${c.slug}`} className="cl-cell">
              <ClientAvatar client={c} />
              <div>
                <b>
                  {c.name}
                  {!c.active && <em className="cl-off">Inactivo</em>}
                </b>
                <span>{about || "Sin rubro"}</span>
              </div>
            </Link>
          </td>
          <td data-label="Estado">
            <ClientStatusSelect clientId={c.id} status={c.status} name={c.name} />
          </td>
          <td data-label="Equipo" className="wide">
            {assignees.length === 0 ? (
              <span className="cl-none">Sin asignar</span>
            ) : (
              <div className="cl-team" title={assignees.map((m) => m.name).join(", ")}>
                <div className="av-stack">
                  {assignees.slice(0, 4).map((m) => (
                    <UserAvatar key={m.id} className="av" name={m.name} avatarUrl={m.avatarUrl} />
                  ))}
                </div>
                <span>
                  {assignees.length === 1
                    ? assignees[0].name.split(" ")[0]
                    : `${assignees[0].name.split(" ")[0]} y ${assignees.length - 1} más`}
                </span>
              </div>
            )}
          </td>
          <td data-label="Integraciones" className="wide">
            <div className="cl-integ">
              <span className="cl-integ-count">
                <b>{connected}</b>/{INTEGRATIONS.length}
              </span>
              <div className="chips">
                {integrations.map(({ value }) => (
                  <IntegrationDialog
                    key={value}
                    clientId={c.id}
                    clientSlug={c.slug}
                    clientName={c.name}
                    provider={value}
                    state={c.integrations[value]}
                  />
                ))}
              </div>
            </div>
          </td>
          <td>
            <div className="row-actions">
              <Link href={`/clientes/${c.slug}/editar`} className="act-btn">
                <Icon name="pencil" size={14} strokeWidth={2} />
                <span>Editar</span>
              </Link>
              {isAdmin && <DeleteClientButton clientId={c.id} name={c.name} />}
            </div>
          </td>
        </tr>
      ),
    };
  });

  return (
    <>
      <Topbar crumb="Qualita" title="Clientes" />
      <section className="view">
        <Card title={`Clientes · ${clients.length}`} action={<CreateClientDialog />}>
          {clients.length === 0 ? (
            <EmptyState label="Sin clientes">Todavía no hay clientes. Creá el primero con el botón “Crear cliente”.</EmptyState>
          ) : (
            <ClientsTable rows={rows} />
          )}
        </Card>
      </section>
    </>
  );
}
