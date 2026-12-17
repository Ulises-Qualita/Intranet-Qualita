import { notFound } from "next/navigation";
import { NoAccess } from "@/components/ui";
import { getAreaSession } from "@/lib/auth";
import { canAccess } from "@/lib/auth-shared";
import { getClient } from "@/lib/data";
import { readPeriod } from "@/lib/period";
import { ListeningView } from "./listening-view";

// Recorta por período: sin loading.tsx propio (ver PERIOD_TABS en el layout).
export default async function SocialListeningPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ mes?: string; dias?: string; desde?: string; hasta?: string }>;
}) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const [session, c] = await Promise.all([getAreaSession("crm"), getClient(id)]);
  if (!session) return <NoAccess />;
  if (!c) notFound();
  return <ListeningView c={c} range={readPeriod(query)} seesMeta={canAccess(session.profile, "meta")} />;
}
