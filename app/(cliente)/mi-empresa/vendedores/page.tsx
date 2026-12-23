import { notFound } from "next/navigation";
import { SellersPanel } from "@/app/(app)/clientes/[id]/vendedores/sellers-panel";
import { Topbar } from "@/components/topbar";
import { CLIENT_BASE, getClientZone } from "@/lib/client-zone";
import { SELLERS_CLIENT } from "@/lib/sellers";

// La misma pantalla que el equipo, con su propia ruta de datos.
export default async function MiEmpresaVendedoresPage() {
  const zone = await getClientZone();
  if (!zone) return null;
  if (zone.client.slug !== SELLERS_CLIENT) notFound();
  return (
    <>
      <Topbar crumb={zone.client.name} title="Automatización" />
      <section className="view">
        <SellersPanel endpoint={`${CLIENT_BASE}/vendedores/datos`} />
      </section>
    </>
  );
}
