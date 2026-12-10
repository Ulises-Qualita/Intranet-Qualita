"use client";

import Link from "next/link";
import { Fragment, type ReactNode } from "react";
import { Icon } from "@/components/icons";
import { filtersLabel, hasFilters } from "@/lib/conversation-filters";
import {
  type ChannelReport,
  type ConversationAnalysis,
  type ConversationBreakdown,
  type ConversationPattern,
  categoryLabel,
  PATTERN_CATEGORIES,
} from "@/lib/conversation-report";

const created = new Intl.DateTimeFormat("es-AR", {
  timeZone: "America/Argentina/Buenos_Aires",
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});
const num = (n: number) => n.toLocaleString("es-AR");

// Un grupo de conversaciones que se puede llevar a la lista (patrón o segmento).
type Group = { title: string; keys: string[] };

// "**negrita**" de Claude, sin el resto del markdown.
function Rich({ text }: { text: string }) {
  return (
    <>
      {text
        .split("**")
        .map((part, i) =>
          i % 2 ? <b key={i}>{part}</b> : <Fragment key={i}>{part}</Fragment>,
        )}
    </>
  );
}

// Informe de "Analizar con Claude" como tablero: titular y cifras, canales, los
// repartos que pidió el foco (cruzados por canal), patrones en barras por canal
// (se despliegan con el detalle). Las citas abren su conversación en el
// chat de abajo; canales, celdas y patrones filtran la lista.
export function ConversationReportView({
  analysis,
  closeHref,
  onOpen,
  onPattern,
}: {
  analysis: ConversationAnalysis;
  closeHref: string;
  onOpen: (key: string, name: string) => void;
  onPattern: (group: Group) => void;
}) {
  const r = analysis.result;
  const total = analysis.analyzed;
  const pct = (n: number) => (total ? Math.round((n * 100) / total) : 0);
  const patterns = [...r.patterns].sort((a, b) => b.count - a.count);
  const maxCount = Math.max(1, ...patterns.map((p) => p.count));
  const usedCategories = PATTERN_CATEGORIES.filter((c) =>
    patterns.some((p) => p.category === c.id),
  );
  const channels = r.channels ? channelIndex(r.channels) : null;

  return (
    <article
      className="card pad-lg conv-report cr"
      aria-labelledby="conv-report-title"
    >
      <header className="conv-report-head">
        <div>
          <span className="conv-report-kicker">
            <Icon name="sparkles" size={14} />
            Análisis con Claude
          </span>
          <h3 id="conv-report-title">
            Conversaciones de {analysis.periodLabel}
          </h3>
          <p>
            {created.format(new Date(analysis.createdAt))}
            {hasFilters(analysis.filters)
              ? ` · ${filtersLabel(analysis.filters)}`
              : ""}
          </p>
        </div>
        <Link className="act-btn" href={closeHref} scroll={false}>
          <Icon name="close" size={14} />
          Cerrar
        </Link>
      </header>

      {/* Lo principal + cifras */}
      <section className="cr-hero">
        <div className="cr-headline">
          <span className="cr-label">Lo principal</span>
          <Headline text={r.summary} />
          {r.highlights && r.highlights.length > 0 && (
            <ul className="cr-highlights">
              {r.highlights.map((h, i) => (
                <li key={i}>
                  <Rich text={h} />
                </li>
              ))}
            </ul>
          )}
          {analysis.focus && (
            <details className="cr-more">
              <summary>Foco de este análisis</summary>
              <p>{analysis.focus}</p>
            </details>
          )}
        </div>
        <div className="cr-kpis">
          <Stat
            label="Conversaciones leídas"
            value={num(total)}
            note={
              total < analysis.conversations
                ? `de ${num(analysis.conversations)} con mensajes en el período`
                : undefined
            }
          />
          <Stat
            label="Mensajes"
            value={num(analysis.messages)}
            note={
              total
                ? `${Math.round(analysis.messages / total)} por conversación`
                : undefined
            }
          />
          {r.waiting !== undefined && (
            <Stat
              label="Esperando respuesta"
              value={num(r.waiting)}
              note={`${pct(r.waiting)}% de las leídas`}
              tone={r.waiting ? "warn" : undefined}
            />
          )}
          <Stat label="Patrones" value={num(patterns.length)} />
        </div>
      </section>

      {r.channels && <Channels report={r.channels} onPick={onPattern} />}

      {r.breakdowns?.map((b, i) =>
        channels ? (
          <CrossBreakdown
            key={i}
            breakdown={b}
            channels={channels}
            onPick={onPattern}
          />
        ) : (
          <Breakdown key={i} breakdown={b} total={total} onPick={onPattern} />
        ),
      )}

      {/* Patrones */}
      {patterns.length > 0 && (
        <section className="cr-sec">
          <div className="cr-sec-head">
            <h4>Patrones</h4>
            <p>
              En cuántas conversaciones aparece cada uno
              {channels ? ", con el color de su canal" : ""}. Tocá uno para ver
              el detalle.
            </p>
          </div>
          <div className="cr-legends">
            {channels && (
              <ul className="cr-legend" aria-label="Canales">
                {channels.list
                  .filter((c) => c.total > 0)
                  .map((c) => (
                    <li key={c.id}>
                      <i className={`cr-swatch s${c.slot}`} aria-hidden />
                      {c.label}
                    </li>
                  ))}
                {channels.hasExcluded && (
                  <li>
                    <i className="cr-swatch rest" aria-hidden />
                    Interno
                  </li>
                )}
              </ul>
            )}
            {usedCategories.length > 1 && (
              <ul className="cr-legend" aria-label="Categorías">
                {usedCategories.map((c) => (
                  <li key={c.id}>
                    <span className={`conv-cat ${c.id}`}>{c.label}</span>
                    {patterns.filter((p) => p.category === c.id).length}
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="cr-patterns">
            {patterns.map((p, i) => (
              <PatternRow
                key={i}
                pattern={p}
                pct={pct(p.count)}
                width={(p.count * 100) / maxCount}
                total={total}
                channels={channels}
                onOpen={onOpen}
                onPattern={onPattern}
              />
            ))}
          </div>
        </section>
      )}

      {r.caveats && (
        <p className="conv-report-caveats">
          <Icon name="eye" size={13} /> {r.caveats}
        </p>
      )}
    </article>
  );
}

// Canal de cada conversación del informe (lo calculó el código al analizar).
type ChannelInfo = { id: string; label: string; slot: number; total: number };
type ChannelIndex = {
  list: ChannelInfo[];
  of: Map<string, number>;
  hasExcluded: boolean;
};
const EXCLUDED = -1;

function channelIndex(report: ChannelReport): ChannelIndex {
  const of = new Map<string, number>();
  report.channels.forEach((c, slot) => c.keys.forEach((k) => of.set(k, slot)));
  report.excluded.keys.forEach((k) => of.set(k, EXCLUDED));
  return {
    list: report.channels.map((c, slot) => ({
      id: c.id,
      label: c.label,
      slot,
      total: c.count,
    })),
    of,
    hasExcluded: report.excluded.count > 0,
  };
}

// Cuántas de estas claves hay en cada canal (y las internas aparte).
function splitByChannel(keys: string[], channels: ChannelIndex) {
  const bySlot = new Map<number, string[]>();
  for (const k of keys) {
    const slot = channels.of.get(k);
    if (slot === undefined) continue;
    const list = bySlot.get(slot);
    if (list) list.push(k);
    else bySlot.set(slot, [k]);
  }
  return bySlot;
}

// El titular. Los primeros informes traen un párrafo: se muestra la primera
// oración y el resto se despliega.
function Headline({ text }: { text: string }) {
  const cut = text.length > 220 ? text.search(/[.!?](\s|$)/) : -1;
  if (cut < 0 || cut > text.length - 20) {
    return (
      <p className="lead">
        <Rich text={text} />
      </p>
    );
  }
  return (
    <>
      <p className="lead">
        <Rich text={text.slice(0, cut + 1)} />
      </p>
      <details className="cr-more">
        <summary>Leer todo</summary>
        <p>
          <Rich text={text.slice(cut + 1).trim()} />
        </p>
      </details>
    </>
  );
}

// Por dónde llegan: los 4 canales (lib/conversation-channels.ts), calculados por
// el código. Cada tarjeta filtra la lista a sus conversaciones.
function Channels({
  report,
  onPick,
}: {
  report: ChannelReport;
  onPick: (g: Group) => void;
}) {
  const total = report.channels.reduce((n, c) => n + c.count, 0);
  const pct = (n: number) => (total ? Math.round((n * 100) / total) : 0);
  return (
    <section className="cr-sec">
      <div className="cr-sec-head">
        <h4>Por dónde llegan</h4>
        <p>
          {num(total)} conversaciones, según el mensaje con que arrancan (el
          precargado de cada link).
        </p>
      </div>
      <div
        className="cr-stack"
        role="img"
        aria-label={report.channels
          .map((c) => `${c.label}: ${c.count}`)
          .join(", ")}
      >
        {report.channels
          .map((c, i) => ({ ...c, slot: i }))
          .filter((c) => c.count > 0)
          .map((c) => (
            <span
              key={c.id}
              className={`cr-seg s${c.slot}`}
              style={{ flexGrow: c.count }}
              title={`${c.label}: ${c.count} (${pct(c.count)}%)`}
            />
          ))}
      </div>
      <div className="cr-channels">
        {report.channels.map((c, i) => (
          <button
            key={c.id}
            type="button"
            className="cr-channel"
            disabled={!c.count}
            onClick={() => onPick({ title: c.label, keys: c.keys })}
            title={c.count ? "Ver estas conversaciones en la lista" : undefined}
          >
            <span className="cr-channel-name">
              <i className={`cr-swatch s${i}`} aria-hidden />
              {c.label}
            </span>
            <b>{num(c.count)}</b>
            <small>
              {pct(c.count)}%{c.waiting ? ` · ${num(c.waiting)} esperando` : ""}
            </small>
          </button>
        ))}
      </div>
      {report.excluded.count > 0 && (
        <button
          type="button"
          className="cr-excluded"
          onClick={() =>
            onPick({ title: "Etapas excluidas", keys: report.excluded.keys })
          }
        >
          Sin contar {num(report.excluded.count)}{" "}
          {report.excluded.count === 1 ? "chat" : "chats"} de{" "}
          {report.excluded.stages.join(", ")}
        </button>
      )}
    </section>
  );
}

function Stat({
  label,
  value,
  note,
  tone,
}: {
  label: string;
  value: string;
  note?: string;
  tone?: "warn";
}) {
  return (
    <div className={`cr-stat${tone ? ` ${tone}` : ""}`}>
      <span>{label}</span>
      <b>{value}</b>
      {note && <small>{note}</small>}
    </div>
  );
}

// Un reparto que pidió el foco (p. ej. hasta dónde llega cada lead), cruzado por
// canal: cada columna es un canal y el % es sobre las conversaciones de ese canal,
// así "Llega a reunión" en Instagram nunca pasa del total de Instagram. Lo que
// Claude no puso en ningún grupo queda en "Sin clasificar". Cada celda filtra la
// lista a esas conversaciones.
function CrossBreakdown({
  breakdown,
  channels,
  onPick,
}: {
  breakdown: ConversationBreakdown;
  channels: ChannelIndex;
  onPick: (g: Group) => void;
}) {
  const cols = channels.list.filter((c) => c.total > 0);
  const rows = breakdown.segments.map((s) => ({
    label: s.label,
    cells: splitByChannel(s.keys, channels),
  }));
  const placed = new Map<number, number>();
  for (const row of rows)
    for (const c of cols)
      placed.set(
        c.slot,
        (placed.get(c.slot) ?? 0) + (row.cells.get(c.slot)?.length ?? 0),
      );
  const unplaced = cols.map((c) =>
    Math.max(0, c.total - (placed.get(c.slot) ?? 0)),
  );
  const grand = cols.reduce((n, c) => n + c.total, 0);
  const rowTotal = (cells: Map<number, string[]>) =>
    cols.reduce((n, c) => n + (cells.get(c.slot)?.length ?? 0), 0);

  return (
    <section className="cr-sec">
      <div className="cr-sec-head">
        <h4>{breakdown.title}</h4>
        <p>
          Por canal: el % es sobre las conversaciones de cada canal. Tocá un
          número para verlas.
        </p>
      </div>
      <div className="cr-xwrap q-scroll">
        <table className="cr-xtab">
          <thead>
            <tr>
              <th scope="col" />
              {cols.map((c) => (
                <th key={c.id} scope="col">
                  <span className="cr-xhead">
                    <i className={`cr-swatch s${c.slot}`} aria-hidden />
                    {c.label}
                  </span>
                  <small>{num(c.total)}</small>
                </th>
              ))}
              <th scope="col" className="cr-xtotal">
                <span className="cr-xhead">Total</span>
                <small>{num(grand)}</small>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const sum = rowTotal(row.cells);
              return (
                <tr key={row.label}>
                  <th scope="row">{row.label}</th>
                  {cols.map((c) => {
                    const keys = row.cells.get(c.slot) ?? [];
                    const share = c.total ? keys.length / c.total : 0;
                    return (
                      <td key={c.id}>
                        {keys.length ? (
                          <button
                            type="button"
                            className="cr-xcell"
                            style={
                              {
                                "--heat": share.toFixed(2),
                              } as React.CSSProperties
                            }
                            onClick={() =>
                              onPick({
                                title: `${row.label} · ${c.label}`,
                                keys,
                              })
                            }
                            title={`${keys.length} de ${c.total} de ${c.label}`}
                          >
                            <b>{num(keys.length)}</b>
                            <small>{Math.round(share * 100)}%</small>
                          </button>
                        ) : (
                          <span className="cr-xzero">0</span>
                        )}
                      </td>
                    );
                  })}
                  <td className="cr-xtotal">
                    <b>{num(sum)}</b>
                    <small>
                      {grand ? Math.round((sum * 100) / grand) : 0}%
                    </small>
                  </td>
                </tr>
              );
            })}
            {unplaced.some((n) => n > 0) && (
              <tr className="cr-xrest">
                <th scope="row">Sin clasificar</th>
                {cols.map((c, i) => (
                  <td key={c.id}>
                    <span className="cr-xzero">{num(unplaced[i])}</span>
                  </td>
                ))}
                <td className="cr-xtotal">
                  <span className="cr-xzero">
                    {num(unplaced.reduce((a, b) => a + b, 0))}
                  </span>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

// Reparto de informes sin canales (anteriores al 2026-12-10): barra apilada.
function Breakdown({
  breakdown,
  total,
  onPick,
}: {
  breakdown: ConversationBreakdown;
  total: number;
  onPick: (g: Group) => void;
}) {
  const counted = breakdown.segments.reduce((n, s) => n + s.count, 0);
  const rest = Math.max(0, total - counted);
  const segments = [
    ...breakdown.segments.map((s, i) => ({ ...s, slot: i % 7 })),
    ...(rest
      ? [
          {
            label: "Sin clasificar",
            count: rest,
            keys: [] as string[],
            slot: -1,
          },
        ]
      : []),
  ];
  const pct = (n: number) => (total ? Math.round((n * 100) / total) : 0);
  return (
    <section className="cr-sec">
      <div className="cr-sec-head">
        <h4>{breakdown.title}</h4>
        <p>Sobre {num(total)} conversaciones leídas.</p>
      </div>
      <div
        className="cr-stack"
        role="img"
        aria-label={segments.map((s) => `${s.label}: ${s.count}`).join(", ")}
      >
        {segments
          .filter((s) => s.count > 0)
          .map((s) => (
            <span
              key={s.label}
              className={`cr-seg ${s.slot < 0 ? "rest" : `s${s.slot}`}`}
              style={{ flexGrow: s.count }}
              title={`${s.label}: ${s.count} (${pct(s.count)}%)`}
            />
          ))}
      </div>
      <ul className="cr-seg-legend">
        {segments.map((s) => {
          const body: ReactNode = (
            <>
              <i
                className={`cr-swatch ${s.slot < 0 ? "rest" : `s${s.slot}`}`}
                aria-hidden
              />
              <span className="cr-seg-name">{s.label}</span>
              <b>{num(s.count)}</b>
              <small>{pct(s.count)}%</small>
            </>
          );
          return (
            <li key={s.label}>
              {s.keys.length ? (
                <button
                  type="button"
                  onClick={() =>
                    onPick({
                      title: `${breakdown.title}: ${s.label}`,
                      keys: s.keys,
                    })
                  }
                  title="Ver estas conversaciones en la lista"
                >
                  {body}
                </button>
              ) : (
                <div>{body}</div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function PatternRow({
  pattern: p,
  pct,
  width,
  total,
  channels,
  onOpen,
  onPattern,
}: {
  pattern: ConversationPattern;
  pct: number;
  width: number;
  total: number;
  channels: ChannelIndex | null;
  onOpen: (key: string, name: string) => void;
  onPattern: (g: Group) => void;
}) {
  const split = channels ? splitByChannel(p.keys, channels) : null;
  const parts =
    split && channels
      ? [
          ...channels.list.map((c) => ({ slot: c.slot, label: c.label })),
          { slot: EXCLUDED, label: "Interno" },
        ]
          .map((c) => ({ ...c, keys: split.get(c.slot) ?? [] }))
          .filter((c) => c.keys.length)
      : [];
  const channelName = (key: string) => {
    const slot = channels?.of.get(key);
    if (slot === undefined || !channels) return null;
    return slot === EXCLUDED ? "Interno" : channels.list[slot].label;
  };

  return (
    <details className="cr-pat">
      <summary title={`${p.count} de ${total} conversaciones`}>
        <span className={`conv-cat ${p.category}`}>
          {categoryLabel(p.category)}
        </span>
        <span className="cr-pat-title">{p.title}</span>
        <span className="cr-pat-bar" aria-hidden>
          {parts.length ? (
            <span
              className="cr-pat-stack"
              style={{ width: `${Math.max(width, 2)}%` }}
            >
              {parts.map((c) => (
                <span
                  key={c.slot}
                  className={`cr-seg ${c.slot === EXCLUDED ? "rest" : `s${c.slot}`}`}
                  style={{ flexGrow: c.keys.length }}
                />
              ))}
            </span>
          ) : (
            <span style={{ width: `${Math.max(width, 2)}%` }} />
          )}
        </span>
        <span className="cr-pat-num">
          <b>{num(p.count)}</b> <small>{pct}%</small>
        </span>
        <Icon name="chevron" size={14} />
      </summary>
      <div className="cr-pat-body">
        <p>
          <Rich text={p.description} />
        </p>
        {parts.length > 0 && (
          <ul className="cr-pat-channels" aria-label="Por canal">
            {parts.map((c) => (
              <li key={c.slot}>
                <button
                  type="button"
                  onClick={() =>
                    onPattern({
                      title: `${p.title} · ${c.label}`,
                      keys: c.keys,
                    })
                  }
                  title="Ver estas conversaciones en la lista"
                >
                  <i
                    className={`cr-swatch ${c.slot === EXCLUDED ? "rest" : `s${c.slot}`}`}
                    aria-hidden
                  />
                  {c.label}
                  <b>{num(c.keys.length)}</b>
                </button>
              </li>
            ))}
          </ul>
        )}
        {p.examples.length > 0 && (
          <ul className="conv-quotes">
            {p.examples.map((q, j) => {
              const channel = channelName(q.key);
              return (
                <li key={j}>
                  <button
                    type="button"
                    onClick={() => onOpen(q.key, q.name)}
                    title={`Abrir la conversación de ${q.name}`}
                  >
                    <q>{q.quote}</q>
                    <span>
                      {q.name}
                      {channel ? ` · ${channel}` : ""}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        <div className="cr-pat-foot">
          <p className="conv-pattern-rec">
            <Icon name="target" size={14} />
            {p.recommendation}
          </p>
          {p.keys.length > 0 && (
            <button
              type="button"
              className="act-btn"
              onClick={() => onPattern(p)}
            >
              <Icon name="list" size={14} />
              Ver{" "}
              {p.keys.length === 1 ? "la conversación" : `las ${p.keys.length}`}
            </button>
          )}
        </div>
      </div>
    </details>
  );
}
