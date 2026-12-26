import { Card, EmptyState, NoAccess } from "@/components/ui";
import { getSession } from "@/lib/auth";
import { getTeam } from "@/lib/data";
import { todayISO } from "@/lib/format";
import { PLAN_SQL, type PlanTask } from "@/lib/it-plan";
import { createClient, isMissingTable } from "@/lib/supabase/server";
import { PlanView } from "./plan-view";

const BASE = "id, title, description, status, priority, assignee_id, due_date, steps, updated_at";

// Los tickets del plan, con la sesión de la persona (la RLS deja a cualquier perfil
// activo del equipo). `ready`: si ya se corrió el SQL de fechas e hitos; sin él, la
// base contesta que la columna no existe (42703) y se lee lo de antes.
async function getPlan() {
  const supabase = await createClient();
  const read = (columns: string) => supabase.from("intranet_it_plan").select(columns).returns<PlanTask[]>();
  const full = await read(`${BASE}, start_date, end_date, milestones`);
  if (full.error?.code !== "42703") return { ...full, ready: true };
  const old = await read(BASE);
  const data = old.data?.map((t) => ({ ...t, start_date: null, end_date: null, milestones: [] })) ?? null;
  return { data, error: old.error, ready: false };
}

// Plan de acción: los tickets del desarrollo de la intranet, en tabla o en Gantt.
export default async function ItPlanPage() {
  const session = await getSession();
  if (!session?.profile?.active) return <NoAccess />;

  const [{ data, error, ready }, team] = await Promise.all([getPlan(), getTeam()]);

  if (isMissingTable(error)) {
    return (
      <section className="view">
        <Card title="Plan de acción">
          <EmptyState>Falta correr {PLAN_SQL} en Supabase para usar el plan de acción.</EmptyState>
        </Card>
      </section>
    );
  }
  if (error) throw error;

  return (
    <section className="view">
      <PlanView
        tasks={data ?? []}
        // Los inactivos van igual: un ticket viejo puede seguir a su nombre.
        members={team.map(({ id, name, avatarUrl, active }) => ({ id, name, avatarUrl, active }))}
        today={todayISO()}
        ready={ready}
      />
    </section>
  );
}
