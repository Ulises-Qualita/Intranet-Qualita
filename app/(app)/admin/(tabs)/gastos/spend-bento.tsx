"use client";

import { useState } from "react";
import { Icon } from "@/components/icons";
import { EmptyState } from "@/components/ui";
import { type KindTotals, type UsageHistory, type UsageKind, type UserTotals, USAGE_KINDS } from "@/lib/agent/usage-kinds";
import { ESBIRROS } from "../../../esbirrillos/esbirros";
import { Robot } from "../../../esbirrillos/robot";

// Gastos de IA en bento (pedido 2026-12-16): el mes elegido arriba (total, por caso
// de uso), el historial de 12 meses en barras (tocar una elige el mes) y una
// tarjeta por caso de uso con quién lo usó ese mes. Los esbirrillos, en su tarjeta
// con los robots.
//
// Anthropic factura en dólares: se muestra en dólares, sin convertir.
const usd = (v: number) =>
  `US$ ${v.toLocaleString("es-AR", { minimumFractionDigits: v < 10 ? 2 : 0, maximumFractionDigits: v < 10 ? 2 : 0 })}`;
const int = (n: number) => n.toLocaleString("es-AR");

const monthName = (ym: string, style: "long" | "short" = "long") =>
  new Date(`${ym}-15T12:00:00Z`).toLocaleDateString("es-AR", { month: style, timeZone: "UTC" }).replace(".", "");
const monthLabel = (ym: string) => {
  const name = monthName(ym);
  return name.charAt(0).toUpperCase() + name.slice(1);
};

const unit = (kind: UsageKind, n: number) => {
  const [one, many] = USAGE_KINDS.find((k) => k.kind === kind)!.unit;
  return `${int(n)} ${n === 1 ? one : many}`;
};

export function SpendBento({ history, names }: { history: UsageHistory; names: Record<string, string> }) {
  const { months } = history;
  const [selected, setSelected] = useState(months.length - 1);
  const cur = months[selected];
  const prev = selected > 0 ? months[selected - 1] : null;
  const isCurrent = selected === months.length - 1;
  const active = months.filter((m) => m.total.usos > 0);
  const avg = active.length ? history.total.costUsd / active.length : 0;
  const kinds = history.sinTipo ? USAGE_KINDS.filter((k) => k.kind === "agente") : USAGE_KINDS;
  const ranking = kinds
    .map((k) => ({ ...k, ...cur.byKind[k.kind] }))
    .sort((a, b) => b.costUsd - a.costUsd);
  const maxKind = Math.max(...ranking.map((r) => r.costUsd), 0);
  // Los esbirros tienen su tarjeta con los robots en vez de la de caso de uso.
  const esb = cur.byKind.esbirro ?? { costUsd: 0, usos: 0 };
  const esbUsers = cur.usersByKind.esbirro ?? [];
  // Cada robot con lo que gastó en el mes, de más a menos.
  const zero = { costUsd: 0, usos: 0 };
  const esbRows = ESBIRROS.map((e) => ({ e, t: cur.byEsbirro?.[e.key] ?? zero })).sort((x, y) => y.t.costUsd - x.t.costUsd);
  const esbMax = Math.max(0, ...esbRows.map((r) => r.t.costUsd));
  const unknown = cur.byEsbirro?.[""] ?? zero;

  return (
    <div className="gx-bento">
      <div className="card kpi hero gx-hero">
        <div className="top">
          <span className="label">
            Gasto de la intranet · {monthLabel(cur.month)}
            {isCurrent ? " (en curso)" : ""}
          </span>
          <span className="ico">
            <Icon name="money" />
          </span>
        </div>
        <div className="val">{usd(cur.total.costUsd)}</div>
        <div className="delta flat gx-hero-sub">
          {int(cur.total.usos)} {cur.total.usos === 1 ? "uso" : "usos"}
          {prev ? ` · ${monthLabel(prev.month)}: ${usd(prev.total.costUsd)}` : ""}
        </div>
      </div>

      <div className="card kpi gx-year">
        <div className="top">
          <span className="label">Últimos 12 meses</span>
          <span className="ico">
            <Icon name="calendar" />
          </span>
        </div>
        <div className="val">{usd(history.total.costUsd)}</div>
        <div className="delta flat">
          {active.length ? `${usd(avg)} por mes con consumo · ${int(history.total.usos)} usos` : "Sin consumo registrado"}
        </div>
      </div>

      <div className="card pad-lg gx-months">
        <div className="card-h">
          <h3>Gasto por mes</h3>
          <span className="hint">tocá un mes para ver su detalle</span>
        </div>
        <MonthBars history={history} selected={selected} onSelect={setSelected} />
      </div>

      <div className="card pad-lg gx-kinds">
        <div className="card-h">
          <h3>Por caso de uso</h3>
          <span className="hint">{monthLabel(cur.month)}</span>
        </div>
        {cur.total.usos ? (
          <ul className="gx-rank">
            {ranking.map((r) => (
              <li key={r.kind} className={r.usos ? "" : "off"}>
                <div className="gx-rank-top">
                  <span>{r.title}</span>
                  <b>{r.usos ? usd(r.costUsd) : "—"}</b>
                </div>
                <div className="gx-rank-bar">
                  <i style={{ width: maxKind ? `${(r.costUsd / maxKind) * 100}%` : 0 }} />
                </div>
                <small>
                  {r.usos
                    ? `${unit(r.kind, r.usos)} · ${Math.round((r.costUsd * 100) / (cur.total.costUsd || 1))}% del mes`
                    : "Sin uso"}
                </small>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState label="Sin datos">No hubo consumo de IA en {monthName(cur.month)}.</EmptyState>
        )}
      </div>

      {kinds.filter((k) => k.kind !== "esbirro").map((k) => (
        <KindTile
          key={k.kind}
          kind={k.kind}
          title={k.title}
          month={cur.month}
          usage={cur.byKind[k.kind]}
          users={cur.usersByKind[k.kind]}
          names={names}
        />
      ))}

      <div className="card pad-lg gx-esb">
        <div className="card-h">
          <h3>Esbirrillos</h3>
          <b className="gx-kind-v">{esb.usos ? usd(esb.costUsd) : "—"}</b>
        </div>
        {history.sinEsbirro && esb.usos > 0 && (
          <p className="gx-esb-warn">Para separar por esbirro falta correr docs/sql/2026-12-18-uso-por-esbirro.sql en Supabase.</p>
        )}
        <ul className="gx-esb-bots">
          {esbRows.map(({ e, t }) => (
            <li key={e.key} className={t.usos ? undefined : "off"} title={e.agent}>
              <span className="gx-esb-bot" style={{ background: `${e.color}1f` }}>
                <Robot esbirro={e} />
              </span>
              <span className="gx-esb-txt">
                <span className="gx-esb-top">
                  <b>{e.nick}</b>
                  <strong>{t.usos ? usd(t.costUsd) : "—"}</strong>
                </span>
                <span className="gx-rank-bar">
                  <i style={{ width: `${esbMax ? (t.costUsd / esbMax) * 100 : 0}%`, background: e.color }} />
                </span>
                <small>{t.usos ? `${unit("esbirro", t.usos)} · ${usd(t.costUsd / t.usos)} c/u` : "Sin pedidos"}</small>
              </span>
            </li>
          ))}
        </ul>
        <p className="gx-esb-note">
          {esb.usos
            ? [
                `${unit("esbirro", esb.usos)} en ${monthName(cur.month)}`,
                unknown.usos ? `${usd(unknown.costUsd)} sin identificar (de antes de separar por esbirro)` : null,
                esbUsers.length ? `Los usaron: ${esbUsers.map((u) => names[u.userId] ?? "Sin nombre").join(", ")}` : null,
              ]
                .filter(Boolean)
                .join(" · ")
            : `Nadie le pidió nada a un esbirro en ${monthName(cur.month)}.`}
        </p>
      </div>
    </div>
  );
}

// Barras por mes, una sola serie: el elegido en magenta pleno, el resto atenuado.
// El monto va solo sobre el elegido; el de cada uno, al pasar el mouse o con foco.
function MonthBars({
  history,
  selected,
  onSelect,
}: {
  history: UsageHistory;
  selected: number;
  onSelect: (i: number) => void;
}) {
  const max = Math.max(...history.months.map((m) => m.total.costUsd), 0);
  if (!max) return <EmptyState label="Sin datos">Todavía no hay consumo de IA registrado.</EmptyState>;
  return (
    <div className="gx-bars" role="group" aria-label="Gasto por mes">
      {history.months.map((m, i) => {
        const top = USAGE_KINDS.map((k) => ({ title: k.title, ...m.byKind[k.kind] }))
          .filter((k) => k.usos)
          .sort((a, b) => b.costUsd - a.costUsd)
          .slice(0, 3);
        return (
          <button
            key={m.month}
            type="button"
            className={`gx-bar${i === selected ? " on" : ""}`}
            aria-pressed={i === selected}
            aria-label={`${monthLabel(m.month)}: ${usd(m.total.costUsd)}`}
            onClick={() => onSelect(i)}
          >
            <span className="gx-bar-col">
              {i === selected && <span className="gx-bar-val">{usd(m.total.costUsd)}</span>}
              <i style={{ height: `${Math.max((m.total.costUsd / max) * 100, m.total.usos ? 3 : 0)}%` }} />
            </span>
            <span className="gx-bar-m">{monthName(m.month, "short")}</span>
            <span className="gx-tip" role="tooltip">
              <b>
                {monthLabel(m.month)} {m.month.slice(0, 4)}
              </b>
              <span className="gx-tip-row">
                <span>Total</span>
                <b>{usd(m.total.costUsd)}</b>
              </span>
              {top.map((t) => (
                <span key={t.title} className="gx-tip-row">
                  <span>{t.title}</span>
                  <b>{usd(t.costUsd)}</b>
                </span>
              ))}
              {!m.total.usos && <span className="gx-tip-row">Sin consumo</span>}
            </span>
          </button>
        );
      })}
    </div>
  );
}

// Una tarjeta por caso de uso: lo del mes elegido y quién lo usó (como estaba
// antes del bento: por usuario, no por mes).
function KindTile({
  kind,
  title,
  month,
  usage,
  users,
  names,
}: {
  kind: UsageKind;
  title: string;
  month: string;
  usage: KindTotals;
  users: UserTotals[];
  names: Record<string, string>;
}) {
  return (
    <div className="card pad-lg gx-kind">
      <div className="gx-kind-h">
        <div>
          <span className="gx-kind-t">{title}</span>
          <span className="gx-kind-s">
            {usage.usos ? `${unit(kind, usage.usos)} · ${usd(usage.costUsd / usage.usos)} c/u` : monthLabel(month)}
          </span>
        </div>
        <b className="gx-kind-v">{usage.usos ? usd(usage.costUsd) : "—"}</b>
      </div>
      {users.length ? (
        <div className="usage-people gx-kind-people q-scroll">
          {users.map((u) => (
            <div key={u.userId}>
              <div className="usage-who">
                <b>{names[u.userId] ?? "Usuario dado de baja"}</b>
                <span>{unit(kind, u.usos)}</span>
              </div>
              <b className="usage-amount">{usd(u.costUsd)}</b>
            </div>
          ))}
        </div>
      ) : (
        <p className="gx-kind-empty">Nadie lo usó en {monthName(month)}.</p>
      )}
    </div>
  );
}
