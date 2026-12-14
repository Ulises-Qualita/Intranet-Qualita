import { ConversacionesView } from "@/app/(app)/clientes/[id]/conversaciones/conversaciones-view";
import { RangePicker } from "@/components/range-picker";
import { Topbar } from "@/components/topbar";
import { CLIENT_BASE, getClientZone } from "@/lib/client-zone";
import { readPeriod } from "@/lib/period";

export default async function MiEmpresaConversacionesPage({
  searchParams,
}: {
  searchParams: Promise<{ mes?: string; dias?: string; desde?: string; hasta?: string }>;
}) {
  const [zone, query] = await Promise.all([getClientZone(), searchParams]);
  if (!zone) return null;
  const period = readPeriod(query);
  // El equipo tiene el encabezado y el período en clientes/[id]/layout.tsx; acá van en el Topbar.
  return (
    <>
      <Topbar crumb={zone.client.name} title="Conversaciones">
        <RangePicker basePath={`${CLIENT_BASE}/conversaciones`} period={period} />
      </Topbar>
      <ConversacionesView c={zone.client} range={period} internal={false} />
    </>
  );
}
