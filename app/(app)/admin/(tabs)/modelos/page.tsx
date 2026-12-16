import { NoAccess } from "@/components/ui";
import { getAiConfig } from "@/lib/ai-config";
import { getAreaSession } from "@/lib/auth";
import { AiSettings } from "../../ai-settings";

// Modelo y esfuerzo de cada uso de Claude (pedido 2026-12-16: separado de Gastos).
// Lo ve el área admin; solo lo cambia el rol admin.
export default async function AdminModelosPage() {
  const session = await getAreaSession("admin");
  if (!session) return <NoAccess />;
  const aiConfig = await getAiConfig();
  return (
    <section className="view">
      <AiSettings config={aiConfig} canEdit={session.profile?.role === "admin"} />
    </section>
  );
}
