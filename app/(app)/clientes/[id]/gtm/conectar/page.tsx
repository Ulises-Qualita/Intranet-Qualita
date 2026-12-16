import Link from "next/link";
import { notFound } from "next/navigation";
import { Card, NoAccess } from "@/components/ui";
import { getAreaSession } from "@/lib/auth";
import { getClient } from "@/lib/data";
import { GTM_CONTAINER_KINDS, type GtmContainer, gtmConfigured, gtmErrorMessage, listGtmContainers } from "@/lib/gtm";
import { GooglePicker, GoogleUnlink } from "../../google-picker";
import { suggest } from "../../google-match";

export default async function ConectarGtmPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [session, client] = await Promise.all([getAreaSession("clientes"), getClient(id)]);
  if (!session) return <NoAccess />;
  if (!client) notFound();

  let containers: GtmContainer[] | null = null;
  let loadError: string | null = null;
  if (gtmConfigured()) {
    try {
      containers = await listGtmContainers();
    } catch (e) {
      console.error("[gtm] listGtmContainers", e);
      loadError = gtmErrorMessage(e);
    }
  }

  const state = client.integrations.gtm;
  const current = state.connected ? state.accountRef : null;
  const currentC = current ? containers?.find((c) => c.path === current) : null;
  // Primero los contenedores web: el server se elige a propósito.
  const web = containers?.filter((c) => c.kind === "web") ?? [];
  const suggested = containers
    ? (suggest(web, client, (c) => [c.name, c.account], (c) => c.domains)?.path ?? null)
    : null;

  return (
    <section className="view">
      <p className="back-link">
        <Link href={`/clientes/${client.slug}/gtm`}>← Volver a GTM</Link>
      </p>
      <Card
        title={`Contenedor de GTM · ${client.name}`}
        hint={current ? `Vinculado: ${currentC ? `${currentC.name} (${currentC.publicId})` : current}` : undefined}
        action={current ? <GoogleUnlink kind="gtm" clientId={client.id} /> : undefined}
        className="notion-connect"
      >
        {!gtmConfigured() ? (
          <div className="connect-state">
            <p>
              Falta la cuenta de servicio de Google: cargá <code>GOOGLE_SERVICE_ACCOUNT_EMAIL</code> y{" "}
              <code>GOOGLE_SERVICE_ACCOUNT_KEY</code> en las variables de entorno.
            </p>
          </div>
        ) : loadError ? (
          <p className="form-error">{loadError}</p>
        ) : containers && containers.length > 0 ? (
          <>
            <p className="modal-lead">
              Elegí el contenedor de Google Tag Manager del sitio de <b>{client.name}</b>. Sus etiquetas, activadores y
              cambios sin publicar se van a ver en la solapa GTM, solo para el equipo.
            </p>
            <GooglePicker
              kind="gtm"
              clientId={client.id}
              clientSlug={client.slug}
              options={containers.map((c) => ({
                value: c.path,
                label: `${c.name} · ${c.publicId}`,
                detail: [`Cuenta ${c.account}`, GTM_CONTAINER_KINDS[c.kind] ?? c.kind, c.domains.join(", ")].filter(Boolean).join(" · "),
                search: `${c.name} ${c.account} ${c.publicId} ${c.domains.join(" ")}`,
              }))}
              current={current}
              suggested={suggested}
            />
          </>
        ) : (
          <div className="connect-state">
            <p>El usuario del estudio no ve ningún contenedor de GTM. Pedí acceso de lectura al del cliente y volvé acá.</p>
          </div>
        )}
      </Card>
    </section>
  );
}
