import { SeoView } from "@/app/(app)/clientes/[id]/seo/seo-view";
import { RangePicker } from "@/components/range-picker";
import { Topbar } from "@/components/topbar";
import { CLIENT_BASE, getClientZone } from "@/lib/client-zone";
import { readPeriod } from "@/lib/period";

export default async function MiEmpresaSeoPage({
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
      <Topbar crumb={zone.client.name} title="SEO">
        <RangePicker basePath={`${CLIENT_BASE}/seo`} period={period} />
      </Topbar>
      <SeoView client={zone.client} period={period} internal={false} />
    </>
  );
}
