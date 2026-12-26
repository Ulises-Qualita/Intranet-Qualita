import { PLAN_PRIORITIES, PLAN_STATUSES, type PlanStatus, statusOf } from "@/lib/it-plan";
import type { TaskPriority } from "@/lib/tasks";

type Props<T> = { id?: string; value: T; label: string; disabled?: boolean; onChange: (value: T, id: string) => void };

// Estado y prioridad: una etiqueta de color que es un desplegable, igual en la tabla y en
// el panel. `ready` false = falta el SQL que suma "En prueba": no se ofrece.
export function StatusPill({ ready, value, label, onChange, ...rest }: Props<PlanStatus> & { ready: boolean }) {
  return (
    <span className="it-pill it-status" style={{ "--col": statusOf(value).color } as React.CSSProperties}>
      <select value={value} aria-label={label} onChange={(e) => onChange(e.target.value as PlanStatus, e.target.id)} {...rest}>
        {PLAN_STATUSES.filter((s) => ready || s.value !== "testing").map((s) => (
          <option key={s.value} value={s.value}>
            {s.label}
          </option>
        ))}
      </select>
    </span>
  );
}

export function PriorityPill({ value, label, onChange, ...rest }: Props<TaskPriority>) {
  return (
    <span className={`it-pill prio ${value}`}>
      <select value={value} aria-label={label} onChange={(e) => onChange(e.target.value as TaskPriority, e.target.id)} {...rest}>
        {PLAN_PRIORITIES.map((p) => (
          <option key={p.value} value={p.value}>
            {p.label}
          </option>
        ))}
      </select>
    </span>
  );
}
