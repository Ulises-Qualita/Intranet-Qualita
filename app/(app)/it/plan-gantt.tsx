"use client";

import { useLayoutEffect, useRef } from "react";
import { UserAvatar } from "@/components/user-avatar";
import { type Span, dayNumber, deadlineOf, ganttBar, ganttLabel, ganttMonths, ganttRange, groupByAssignee, isoOf } from "@/lib/it-gantt";
import { type PlanTask, statusOf, stepsProgress } from "@/lib/it-plan";
import type { PlanMember } from "./plan-view";
import { planDate } from "./plan-table";

// Ancho de un día; globals.css usa el mismo para las líneas de las semanas (--day).
const DAY_W = 8;
const px = (days: number) => days * DAY_W;
const box = (s: Span) => ({ left: px(s.from), width: px(s.to - s.from) });

// Las barras son un dibujo (aria-hidden): la misma información va en texto en cada
// fila, junto al nombre, que es un botón y abre el detalle.
export function PlanGantt({
  tasks,
  members,
  today,
  openId,
  onOpen,
}: {
  tasks: PlanTask[];
  members: PlanMember[];
  today: string;
  // El ticket abierto en el panel.
  openId: string | null;
  onOpen: (task: PlanTask) => void;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const range = ganttRange(tasks, today);
  const now = dayNumber(today) - range.from;

  // Hoy, en el medio de lo que se ve al lado de los nombres.
  function goToday(behavior: ScrollBehavior) {
    const el = scroller.current;
    const names = el?.querySelector<HTMLElement>(".gt-corner")?.offsetWidth ?? 0;
    el?.scrollTo({ left: px(now) - (el.clientWidth - names) / 2, behavior });
  }
  // También si una fecha nueva corre el comienzo del gráfico.
  useLayoutEffect(() => goToday("instant"), [range.from]); // eslint-disable-line react-hooks/exhaustive-deps -- solo al abrir y al correrse el eje

  return (
    <>
      <div className="gantt q-scroll" ref={scroller} role="region" aria-label="Gantt del plan de acción" tabIndex={0}>
        <div className="gt-in" style={{ "--day": `${DAY_W}px`, "--track": `${px(range.weeks * 7)}px`, "--now": `${px(now + 0.5)}px`, "--week": `${px(Math.floor(now / 7) * 7)}px` } as React.CSSProperties}>
          <div className="gt-head">
            <div className="gt-corner">
              <button type="button" className="act-btn" onClick={() => goToday("smooth")}>
                Ir a hoy
              </button>
            </div>
            <div className="gt-axis" aria-hidden>
              <div className="gt-months">
                {ganttMonths(range).map((m) => (
                  <div key={m.key} style={{ width: px(m.weeks * 7) }}>
                    {/* Una sola semana no da lugar para el nombre entero. */}
                    <span>{m.weeks === 1 ? m.label.slice(0, 3) : m.label}</span>
                  </div>
                ))}
              </div>
              <div className="gt-weeks">
                {Array.from({ length: range.weeks }, (_, w) => (
                  <span key={w} className={w === Math.floor(now / 7) ? "on" : undefined}>{Number(isoOf(range.from + w * 7).slice(8))}</span>
                ))}
              </div>
              <b className="gt-today">Hoy</b>
            </div>
          </div>

          {groupByAssignee(tasks, members).map((g) => {
            const person = members.find((m) => m.id === g.id);
            return (
              <section key={g.id} aria-labelledby={`gantt-${g.id}`}>
                <h3 className="gt-group" id={`gantt-${g.id}`}>
                  <span>
                    {person && <UserAvatar className="av" name={person.name} avatarUrl={person.avatarUrl} />}
                    {g.name}
                    <small>
                      {g.tasks.length} {g.tasks.length === 1 ? "ticket" : "tickets"}
                    </small>
                  </span>
                </h3>
                <ul>
                  {g.tasks.map((t) => (
                    <GanttRow key={t.id} task={t} range={range} now={now} today={today} open={t.id === openId} onOpen={() => onOpen(t)} />
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      </div>
      <div className="gt-legend">
        <ul>
          <li>
            <i className="gt-k-main" aria-hidden /> Inicio a fin previsto (color del estado)
          </li>
          <li>
            <i className="gt-k-margin" aria-hidden /> Margen o prueba
          </li>
          <li>
            <i className="gt-k-due" aria-hidden /> Entrega
          </li>
          <li>
            <i className="gt-k-dia" aria-hidden /> Hito
          </li>
          <li>
            <i className="gt-k-dia done" aria-hidden /> Hito hecho
          </li>
        </ul>
      </div>
    </>
  );
}

function GanttRow({
  task: t,
  range,
  now,
  today,
  open,
  onOpen,
}: {
  task: PlanTask;
  range: ReturnType<typeof ganttRange>;
  now: number;
  today: string;
  open: boolean;
  onOpen: () => void;
}) {
  const bar = ganttBar(t, range);
  const limit = deadlineOf(t, today);
  const progress = stepsProgress(t.steps);
  const { label: status, color } = statusOf(t.status);
  const facts = [
    ganttLabel(t, today),
    t.start_date && `inicio ${planDate(t.start_date, today)}`,
    t.end_date && `fin previsto ${planDate(t.end_date, today)}`,
    t.due_date && `entrega ${planDate(t.due_date, today)}`,
    ...t.milestones.map((m) => `hito ${m.name}, ${planDate(m.date, today)}${m.done ? ", hecho" : ""}`),
  ].filter(Boolean);

  return (
    // El clic vale en toda la fila; con teclado, el botón del nombre (su clic sube hasta acá).
    <li className={`gt-row ${t.status}${open ? " on" : ""}`} style={{ "--col": color } as React.CSSProperties} onClick={onOpen}>
      <div className="gt-name">
        <button type="button" title={t.title}>
          <b>{t.title}</b>
          <small aria-hidden>
            <i />
            {status}
            {progress.total > 0 && `, ${progress.done} de ${progress.total} pasos`}
          </small>
          <span className="sr-only">. {facts.join("; ")}</span>
        </button>
      </div>
      <div className="gt-track" aria-hidden>
        {bar.main && <span className="gt-main" style={box(bar.main)} />}
        {bar.margin && <span className="gt-margin" style={box(bar.margin)} />}
        {bar.due !== null && <span className="gt-due" style={{ left: px(bar.due + 1) }} />}
        {bar.milestones.map((m) => (
          <span key={m.id} className={`gt-dia${m.done ? " done" : ""}`} style={{ left: px(m.at + 0.5) }} title={m.name} />
        ))}
        <span className={`gt-label${limit.late ? " late" : bar.labelAt === null ? " none" : ""}`} style={{ left: px(bar.labelAt ?? now + 0.5) }}>
          {bar.labelAt === null && !bar.outside ? "Sin fecha" : limit.text || status}
          {bar.outside && " (fechas fuera del gráfico)"}
        </span>
      </div>
    </li>
  );
}
