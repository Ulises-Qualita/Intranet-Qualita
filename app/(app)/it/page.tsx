import { Card, EmptyState, NoAccess } from "@/components/ui";
import { getAdminSession } from "@/lib/auth";
import { getTeam } from "@/lib/data";
import { todayISO } from "@/lib/format";
import type { PlanCard } from "@/lib/it-plan";
import { createClient, isMissingTable } from "@/lib/supabase/server";
import { PlanBoard } from "./plan-board";

// Plan de acción: el tablero manual del desarrollo de la intranet. Se lee con la
// sesión de la persona (la RLS solo deja a los administradores).
export default async function ItPlanPage() {
  if (!(await getAdminSession())) return <NoAccess />;

  const supabase = await createClient();
  const [{ data, error }, team] = await Promise.all([
    supabase
      .from("intranet_it_plan")
      .select("id, title, description, status, priority, assignee_id, due_date, steps, updated_at")
      .returns<PlanCard[]>(),
    getTeam(),
  ]);

  if (isMissingTable(error)) {
    return (
      <section className="view">
        <Card title="Plan de acción">
          <EmptyState>Falta correr docs/sql/2026-12-23-it-plan.sql en Supabase para usar el tablero.</EmptyState>
        </Card>
      </section>
    );
  }
  if (error) throw error;

  return (
    <section className="view">
      <PlanBoard
        cards={data ?? []}
        // Los inactivos van igual: una tarjeta vieja puede seguir a su nombre.
        members={team.map(({ id, name, avatarUrl, active }) => ({ id, name, avatarUrl, active }))}
        today={todayISO()}
      />
    </section>
  );
}
