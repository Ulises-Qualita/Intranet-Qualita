import { notFound } from "next/navigation";
import { NoAccess } from "@/components/ui";
import { getAreaSession } from "@/lib/auth";
import { getClient } from "@/lib/data";
import { SELLERS_CLIENT } from "@/lib/sellers";
import { SellersPanel } from "./sellers-panel";

// Solo de Disegno Milano (tabForClient en lib/client-tabs.ts). Los datos se piden a n8n
// desde el navegador, por app/api/vendedores.
export default async function VendedoresPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [session, client] = await Promise.all([getAreaSession("clientes"), getClient(id)]);
  if (!session) return <NoAccess />;
  if (client?.slug !== SELLERS_CLIENT) notFound();
  return (
    <section className="view">
      <SellersPanel endpoint="/api/vendedores" />
    </section>
  );
}
