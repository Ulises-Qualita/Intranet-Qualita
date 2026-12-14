import { notFound } from "next/navigation";
import { NoAccess } from "@/components/ui";
import { getAreaSession } from "@/lib/auth";
import { getClient } from "@/lib/data";
import { readPeriod } from "@/lib/period";
import { ConversacionesView } from "./conversaciones-view";

// Recorta por período: sin loading.tsx propio (ver PERIOD_TABS en el layout).
export default async function ConversacionesPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ mes?: string; dias?: string; desde?: string; hasta?: string; analisis?: string }>;
}) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const [session, c] = await Promise.all([getAreaSession("crm"), getClient(id)]);
  if (!session) return <NoAccess />;
  if (!c) notFound();
  return <ConversacionesView c={c} range={readPeriod(query)} analysisId={query.analisis} internal />;
}
