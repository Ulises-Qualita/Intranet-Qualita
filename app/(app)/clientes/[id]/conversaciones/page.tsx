import { notFound } from "next/navigation";
import { NoAccess } from "@/components/ui";
import { WorkInProgress } from "@/components/work-in-progress";
import { getAreaSession } from "@/lib/auth";
import { getClient } from "@/lib/data";

// Conversaciones (sub-solapa de Tracking, solo equipo). Pedida vacía por ahora
// (2026-12-04): muestra el cartel de "en proceso".
export default async function ConversacionesPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [session, c] = await Promise.all([getAreaSession("crm"), getClient(id)]);
  if (!session) return <NoAccess />;
  if (!c) notFound();
  return <WorkInProgress title="Conversaciones" />;
}
