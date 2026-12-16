import { EmptyState, Card, NoAccess } from "@/components/ui";
import { getUsageHistory } from "@/lib/agent/usage";
import { getAreaSession } from "@/lib/auth";
import { getTeam } from "@/lib/data";
import { SpendBento } from "./spend-bento";

// Gastos de IA de la intranet (pedido 2026-12-16: bento con el total, por mes y por
// caso de uso; los modelos pasaron a la solapa Modelos).
export default async function AdminGastosPage() {
  const session = await getAreaSession("admin");
  if (!session) return <NoAccess />;

  // El equipo, solo para ponerle nombre a cada usuario del consumo.
  const [members, history] = await Promise.all([getTeam(), getUsageHistory(12)]);

  if (history.sinTabla) {
    return (
      <section className="view">
        <Card title="Gasto de IA">
          <EmptyState label="Sin configurar">
            Falta crear la tabla de consumo: correr <code>docs/sql/2026-09-18-agente-uso.sql</code> en Supabase.
          </EmptyState>
        </Card>
      </section>
    );
  }

  return (
    <section className="view">
      <SpendBento history={history} names={Object.fromEntries(members.map((m) => [m.id, m.name]))} />
      <p className="usage-note">
        Estimado a partir de los tokens que devuelve la API, al precio por millón de cada modelo: no es la factura de
        Anthropic. En dólares, como factura Anthropic.
        {history.sinTipo &&
          " Todavía no se separa por caso de uso: correr docs/sql/2026-09-28-uso-por-tipo.sql en Supabase; hasta entonces todo figura como Agente Q."}
      </p>
    </section>
  );
}
