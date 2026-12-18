"use client";

import { type KeyboardEvent, type PointerEvent, useState } from "react";

export type Series = { label: string; data: number[]; color: string; fillOpacity: number };

const value = (v: number) => v.toLocaleString("es-AR", { maximumFractionDigits: 2 });

// Gráfico de líneas por día. Al pasar el mouse (o el dedo) por cualquier parte se
// marca el punto más cercano en el eje: línea guía, puntos resaltados y una
// tarjeta con la fecha y el valor de cada serie (pedido 2026-12-18: "tendría que
// poder hacer hover en los puntos"). Con el foco, las flechas recorren los días.
export function LineChart({
  id,
  series,
  labels,
  height = 230,
}: {
  id: string;
  series: Series[];
  labels?: string[];
  height?: number;
}) {
  const [active, setActive] = useState<number | null>(null);

  const W = 640;
  const H = height - 20;
  const pad = 8;
  const len = Math.max(...series.map((s) => s.data.length));
  const max = Math.max(1, ...series.flatMap((s) => s.data)) * 1.15;
  const step = len > 1 ? (W - pad * 2) / (len - 1) : 0;
  const x = (i: number) => (len === 1 ? W / 2 : pad + i * step);
  const y = (v: number) => H - pad - (v / max) * (H - pad * 2);
  const line = (a: number[]) => a.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join(" ");
  const area = (a: number[]) => `${line(a)} L ${x(a.length - 1)} ${H - pad} L ${x(0)} ${H - pad} Z`;

  // El SVG se estira al ancho de la tarjeta (preserveAspectRatio="none"), así que
  // un <circle> saldría ovalado. Los puntos son trazos de largo cero con punta
  // redonda y vectorEffect: el trazo no se escala y quedan siempre redondos. Con
  // más de un mes de puntos se amontonan, así que ahí va solo la línea (el
  // resaltado del hover es HTML encima, en porcentajes, y también queda redondo).
  const dots = len <= 31;
  // Con muchas fechas, una marca intermedia en el eje ubica mejor.
  const axis = labels && labels.length > 8 ? [labels[0], labels[(labels.length - 1) >> 1], labels.at(-1)!] : labels;

  const pick = (e: PointerEvent<HTMLDivElement>) => {
    if (!len) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (!rect.width) return;
    const px = ((e.clientX - rect.left) / rect.width) * W;
    const i = len === 1 ? 0 : Math.round((px - pad) / step);
    setActive(Math.min(len - 1, Math.max(0, i)));
  };

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!len) return;
    const moves: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, Home: -len, End: len };
    if (e.key === "Escape") return setActive(null);
    if (!(e.key in moves)) return;
    e.preventDefault();
    setActive((i) => Math.min(len - 1, Math.max(0, (i ?? len - 1) + (i === null ? 0 : moves[e.key]))));
  };

  const at = active !== null ? x(active) / W : 0;
  // La tarjeta se corre hacia adentro en los bordes, para no salirse del gráfico.
  const shift = at < 0.18 ? "0%" : at > 0.82 ? "-100%" : "-50%";

  return (
    <>
      <div
        className="chart-box"
        style={{ height }}
        onPointerMove={pick}
        onPointerDown={pick}
        onPointerLeave={() => setActive(null)}
        onKeyDown={onKey}
        onFocus={() => setActive((i) => i ?? len - 1)}
        onBlur={() => setActive(null)}
        tabIndex={0}
        role="group"
        aria-label={`Gráfico de ${series.map((s) => s.label).join(" y ")}. Usá las flechas para recorrer los días.`}
      >
        <svg className="chart" style={{ height }} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden>
          <defs>
            {series.map((s, i) => (
              <linearGradient key={i} id={`${id}-${i}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor={s.color} stopOpacity={s.fillOpacity} />
                <stop offset="1" stopColor={s.color} stopOpacity="0" />
              </linearGradient>
            ))}
          </defs>
          {[0, 1, 2, 3].map((i) => {
            const gy = pad + i * ((H - pad * 2) / 3);
            return <line key={i} className="grid-line" x1={pad} y1={gy} x2={W - pad} y2={gy} />;
          })}
          {series.map((s, i) => (
            <path key={`a${i}`} d={area(s.data)} fill={`url(#${id}-${i})`} />
          ))}
          {active !== null && (
            <line className="chart-guide" x1={x(active)} y1={pad} x2={x(active)} y2={H - pad} vectorEffect="non-scaling-stroke" />
          )}
          {series.map((s, i) => (
            <path key={`l${i}`} d={line(s.data)} fill="none" stroke={s.color} strokeWidth="2.5" vectorEffect="non-scaling-stroke" />
          ))}
          {dots &&
            series.map((s, i) =>
              s.data.map((v, j) => (
                <path
                  key={`c${i}-${j}`}
                  d={`M${x(j).toFixed(1)} ${y(v).toFixed(1)}h0`}
                  stroke={s.color}
                  strokeWidth="7"
                  strokeLinecap="round"
                  vectorEffect="non-scaling-stroke"
                />
              )),
            )}
        </svg>

        {active !== null && (
          <>
            {series.map((s, i) =>
              s.data[active] === undefined ? null : (
                <span
                  key={i}
                  className="chart-dot"
                  style={{ left: `${(x(active) / W) * 100}%`, top: `${(y(s.data[active]) / H) * 100}%`, background: s.color }}
                />
              ),
            )}
            <div className="chart-tip" style={{ left: `${at * 100}%`, transform: `translateX(${shift})` }} aria-live="polite">
              {labels?.[active] && <b>{labels[active]}</b>}
              {series.map((s) =>
                s.data[active] === undefined ? null : (
                  <span key={s.label}>
                    <i style={{ background: s.color }} />
                    {s.label}
                    <em>{value(s.data[active])}</em>
                  </span>
                ),
              )}
            </div>
          </>
        )}
      </div>
      {axis && axis.length > 1 && (
        <div className="chart-axis">
          {axis.map((label, i) => (
            <span key={`${label}-${i}`}>{label}</span>
          ))}
        </div>
      )}
      {series.length > 1 && (
        <div className="legend">
          {series.map((s) => (
            <span key={s.label}>
              <i style={{ background: s.color }} />
              {s.label}
            </span>
          ))}
        </div>
      )}
    </>
  );
}
