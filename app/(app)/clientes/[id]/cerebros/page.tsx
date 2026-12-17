import { notFound } from "next/navigation";
import { NoAccess } from "@/components/ui";
import { getAreaSession } from "@/lib/auth";
import { countBrainSources } from "@/lib/brain-meetings";
import { BRAIN_AREAS } from "@/lib/brains";
import { getClient } from "@/lib/data";
import { BrainMap } from "./brain-map";

// Solapa Cerebros del panel interno de Qualita (lib/client-nav.ts): un cerebro por
// área del equipo (lib/brains.ts), con cuántas fuentes tiene cargadas. Sin título ni
// resumen arriba (pedido): el mapa habla solo.
export default async function CerebrosPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [session, client] = await Promise.all([getAreaSession("clientes"), getClient(id)]);
  if (!session) return <NoAccess />;
  if (!client?.internal) notFound();

  const areas = await Promise.all(BRAIN_AREAS.map(async (area) => ({ area, sources: await countBrainSources(area.key) })));

  return (
    <section className="view brains-view">
      <BrainMap areas={areas} base={`/clientes/${client.slug}/cerebros`} />
    </section>
  );
}
