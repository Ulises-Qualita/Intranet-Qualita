import Link from "next/link";
import { notFound } from "next/navigation";
import { Card, NoAccess } from "@/components/ui";
import { getAreaSession } from "@/lib/auth";
import { getClient } from "@/lib/data";
import { type Ga4Property, ga4Configured, ga4ErrorMessage, ga4PropertyId, listGa4Properties } from "@/lib/ga4";
import { GooglePicker, GoogleUnlink } from "../../google-picker";
import { suggest } from "../../google-match";

export default async function ConectarGa4Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [session, client] = await Promise.all([getAreaSession("clientes"), getClient(id)]);
  if (!session) return <NoAccess />;
  if (!client) notFound();

  let properties: Ga4Property[] | null = null;
  let loadError: string | null = null;
  if (ga4Configured()) {
    try {
      properties = await listGa4Properties();
    } catch (e) {
      console.error("[ga4] listGa4Properties", e);
      loadError = ga4ErrorMessage(e);
    }
  }

  const state = client.integrations.ga4;
  const current = state.connected ? state.accountRef : null;
  const currentName = current ? (properties?.find((p) => p.property === current)?.name ?? current) : null;
  const suggested = properties ? (suggest(properties, client, (p) => [p.name, p.account])?.property ?? null) : null;

  return (
    <section className="view">
      <p className="back-link">
        <Link href={`/clientes/${client.slug}/ga4`}>← Volver a GA4</Link>
      </p>
      <Card
        title={`Propiedad de GA4 · ${client.name}`}
        hint={currentName ? `Vinculada: ${currentName}` : undefined}
        action={current ? <GoogleUnlink kind="ga4" clientId={client.id} /> : undefined}
        className="notion-connect"
      >
        {!ga4Configured() ? (
          <div className="connect-state">
            <p>
              Falta la cuenta de servicio de Google: cargá <code>GOOGLE_SERVICE_ACCOUNT_EMAIL</code> y{" "}
              <code>GOOGLE_SERVICE_ACCOUNT_KEY</code> en las variables de entorno.
            </p>
          </div>
        ) : loadError ? (
          <p className="form-error">{loadError}</p>
        ) : properties && properties.length > 0 ? (
          <>
            <p className="modal-lead">
              Elegí la propiedad de Google Analytics 4 del sitio de <b>{client.name}</b>. Sus sesiones, canales y eventos
              clave se van a ver en la solapa GA4, solo para el equipo.
            </p>
            <GooglePicker
              kind="ga4"
              clientId={client.id}
              clientSlug={client.slug}
              options={properties.map((p) => ({
                value: p.property,
                label: p.name,
                detail: `Cuenta ${p.account} · ID ${ga4PropertyId(p.property)}`,
                search: `${p.name} ${p.account} ${ga4PropertyId(p.property)}`,
              }))}
              current={current}
              suggested={suggested}
            />
          </>
        ) : (
          <div className="connect-state">
            <p>El usuario del estudio no ve ninguna propiedad de GA4. Pedí acceso de lector a la del cliente y volvé acá.</p>
          </div>
        )}
      </Card>
    </section>
  );
}
