"use client";

import { useLayoutEffect, useRef } from "react";
import { type Span, dayNumber, deadlineOf, ganttBar, ganttLabel, ganttMonths, ganttRange, groupByAssignee, isoOf } from "@/lib/it-gantt";
import { type PlanTask, statusOf } from "@/lib/it-plan";
import type { PlanMember } from "./plan-view";
import { planDate } from "./plan-table";

// Ancho de un día; globals.css usa el mismo para las líneas de las semanas (--day).
const DAY_W = 8;
const px = (days: number) => days * DAY_W;
const box = (s: Span) => ({ left: px(s.from), width: px(s.to - s.from) });

// Las barras son un dibujo (aria-hidden): la misma información va en texto en cada
// fila, junto al nombre, que es un botón y abre el detalle.
export function PlanGantt({ tasks, members, today, onOpen }: { tasks: PlanTask[]; members: PlanMember[]; today: string; onOpen: (task: PlanTask) => void }) {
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
      <div className="gt-legend">
        <ul>
          <li>
            <i className="gt-k-main" aria-hidden /> Inicio a fin previsto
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
          <li>
            <i className="gt-k-blocked" aria-hidden /> Bloqueado
          </li>
        </ul>
        <button type="button" className="act-btn" onClick={() => goToday("smooth")}>
          Ir a hoy
        </button>
      </div>

      <div className="gantt q-scroll" ref={scroller} role="region" aria-label="Gantt del plan de acción" tabIndex={0}>
        <div className="gt-in" style={{ "--day": `${DAY_W}px`, "--track": `${px(range.weeks * 7)}px`, "--now": `${px(now + 0.5)}px` } as React.CSSProperties}>
          <div className="gt-head" aria-hidden>
            <div className="gt-corner">Semana del lunes</div>
            <div className="gt-axis">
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
                  <span key={w}>{Number(isoOf(range.from + w * 7).slice(8))}</span>
                ))}
              </div>
              <b className="gt-today">Hoy</b>
            </div>
          </div>

          {groupByAssignee(tasks, members).map((g) => (
            <section key={g.id} aria-labelledby={`gantt-${g.id}`}>
              <h3 className="gt-group" id={`gantt-${g.id}`}>
                <span>{g.name}</span>
              </h3>
              <ul>
                {g.tasks.map((t) => (
                  <GanttRow key={t.id} task={t} range={range} now={now} today={today} onOpen={() => onOpen(t)} />
                ))}
              </ul>
            </section>
          ))}
        </div>
      </div>
    </>
  );
}

function GanttRow({ task: t, range, now, today, onOpen }: { task: PlanTask; range: ReturnType<typeof ganttRange>; now: number; today: string; onOpen: () => void }) {
  const bar = ganttBar(t, range);
  const label = ganttLabel(t, today);
  const facts = [
    label,
    t.start_date && `inicio ${planDate(t.start_date, today)}`,
    t.end_date && `fin previsto ${planDate(t.end_date, today)}`,
    t.due_date && `entrega ${planDate(t.due_date, today)}`,
    ...t.milestones.map((m) => `hito ${m.name}, ${planDate(m.date, today)}${m.done ? ", hecho" : ""}`),
  ].filter(Boolean);

  return (
    // El clic vale en toda la fila; con teclado, el botón del nombre (su clic sube hasta acá).
    <li className={`gt-row ${t.status}`} onClick={onOpen}>
      <div className="gt-name">
        <button type="button" title={t.title}>
          <i style={{ background: statusOf(t.status).color }} aria-hidden />
          <span>{t.title}</span>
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
        <span className={`gt-label${deadlineOf(t, today).late ? " late" : ""}`} style={{ left: px(bar.labelAt ?? now + 0.5) }}>
          {bar.labelAt === null && !bar.outside ? "Sin fecha" : label}
          {bar.outside && " (fechas fuera del gráfico)"}
        </span>
      </div>
    </li>
  );
}
