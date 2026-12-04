// Recorrido de cada oportunidad por las etapas del CRM: cuánto estuvo en cada una
// desde que se creó hasta el cierre. Puro, sin consultas: parte de los leads y del
// historial (getStageEvents de lib/crm-chats.ts). Lo usa el agente.
import type { StageEvent } from "./crm-chats";
import { ARCHIVED_STAGE } from "./crm-shared";
import type { Lead } from "./data";

// Una estadía en una etapa. `seconds` cuenta solo hasta el cierre (o hasta ahora,
// si sigue abierta); afterClose = entró a la etapa con el cierre o después.
export type StageStay = { stage: string; from: string; seconds: number; afterClose: boolean };

export type LeadOutcome = "ganada" | "perdida" | "rechazada" | "abierta";

export type LeadJourney = {
  lead: Lead;
  outcome: LeadOutcome;
  // null = abierta, o cerrada sin que se sepa cuándo.
  closedAt: string | null;
  // Desde la creación hasta el cierre (o hasta ahora si sigue abierta); null si no
  // se sabe cuándo cerró.
  totalSeconds: number | null;
  // false = el lead es anterior al historial guardado o no se sabe cuándo cerró:
  // sus tiempos por etapa no son confiables.
  complete: boolean;
  stays: StageStay[];
};

const NO_STAGE = "Sin etapa";

// Etapas que terminan la oportunidad aunque el CRM la deje abierta. Por defecto,
// las que se llaman así (Disegno: Rechazado, No califica); si el cliente eligió las
// suyas (lost_stages en los secrets del CRM), solo esas (Arteplac: RECHAZADA,
// Filtrados, NO CONTESTA).
export const DEFAULT_LOST = /rechazad|perdid|descartad|no califica/i;
const rejectedBy = (lostStages?: string[]) => (stage: string | null) =>
  !!stage && (lostStages?.length ? lostStages.includes(stage) : DEFAULT_LOST.test(stage));

// `events` como los da getStageEvents: del más viejo al más nuevo.
export function leadJourneys(
  leads: Lead[],
  events: StageEvent[],
  { wonStages = [], lostStages, now = Date.now() }: { wonStages?: string[]; lostStages?: string[]; now?: number } = {},
): LeadJourney[] {
  const isRejected = rejectedBy(lostStages);
  // Desde cuándo hay historial: de un lead anterior no se sabe dónde estuvo.
  const since = events.length ? Date.parse(events[0].at) : Infinity;
  const history = new Map<string, StageEvent[]>();
  for (const e of events) {
    const list = history.get(e.lead_id);
    if (list) list.push(e);
    else history.set(e.lead_id, [e]);
  }

  return leads.map((lead) => {
    const created = Date.parse(lead.created_at);
    const list = (lead.external_id && history.get(lead.external_id)) || [];

    // La etapa de arranque es el origen del primer cambio de etapa (archivar y
    // recuperar en Odoo no son cambios de etapa); sin cambios, la actual.
    const change = list.find((e) => e.to_stage !== ARCHIVED_STAGE && e.from_stage !== ARCHIVED_STAGE);
    let active = (change ? change.from_stage : lead.stage) ?? NO_STAGE;
    const entries = [{ stage: active, at: created }];
    for (const e of list) {
      if (e.to_stage !== ARCHIVED_STAGE && e.from_stage !== ARCHIVED_STAGE) active = e.to_stage ?? NO_STAGE;
      const stage = e.to_stage === ARCHIVED_STAGE ? ARCHIVED_STAGE : active;
      if (entries[entries.length - 1].stage !== stage) entries.push({ stage, at: Math.max(created, Date.parse(e.at)) });
    }

    const last = entries[entries.length - 1];
    const outcome: LeadOutcome =
      lead.status === "won"
        ? "ganada"
        : lead.status === "lost"
          ? "perdida"
          : isRejected(lead.stage)
            ? "rechazada"
            : "abierta";

    let closed: number | null = null;
    if (outcome === "ganada") {
      const won = lead.won_at ? Date.parse(lead.won_at) : entries.find((e) => wonStages.includes(e.stage))?.at;
      // La fecha de la planilla no tiene hora: puede caer antes que la creación.
      closed = won === undefined ? null : Math.max(created, won);
    } else if (outcome !== "abierta" && isRejected(last.stage)) {
      // Rechazada → Perdida es un solo cierre: vale la primera de la racha final.
      let i = entries.length - 1;
      while (i > 0 && isRejected(entries[i - 1].stage)) i--;
      closed = entries[i].at;
    } else if (outcome === "perdida" && entries.length > 1) {
      // Perdida en el CRM pero en una etapa que no está entre las de pérdida (Kommo
      // la pasa a su etapa de perdidas): el cierre es la entrada a esa última etapa.
      closed = last.at;
    }

    const end = closed ?? now;
    const known = outcome === "abierta" || closed !== null;
    return {
      lead,
      outcome,
      closedAt: closed === null ? null : new Date(closed).toISOString(),
      totalSeconds: known ? (end - created) / 1000 : null,
      complete: known && created >= since,
      stays: entries.map((e, i) => ({
        stage: e.stage,
        from: new Date(e.at).toISOString(),
        seconds: Math.max(0, (Math.min(end, entries[i + 1]?.at ?? now) - e.at) / 1000),
        afterClose: closed !== null && e.at >= closed,
      })),
    };
  });
}

// Tiempo de una oportunidad en cada etapa antes del cierre, sumando las veces que
// volvió a ella.
export function timeByStage(journey: LeadJourney): Map<string, { seconds: number; visits: number }> {
  const out = new Map<string, { seconds: number; visits: number }>();
  for (const s of journey.stays) {
    if (s.afterClose) continue;
    const total = out.get(s.stage) ?? { seconds: 0, visits: 0 };
    out.set(s.stage, { seconds: total.seconds + s.seconds, visits: total.visits + 1 });
  }
  return out;
}

// Promedio, mediana y percentil 90 de una lista de duraciones.
export function spread(values: number[]) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return {
    mean: sorted.reduce((a, b) => a + b, 0) / sorted.length,
    median: sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2,
    p90: sorted[Math.ceil(sorted.length * 0.9) - 1],
  };
}

// Promedio sin valores atípicos (Ciclo de venta, pedido 2026-12-04: "siempre
// promedio, pero quitando los atípicos"). Criterio de Tukey: quedan afuera los que
// caen a más de 1,5 rangos intercuartiles por debajo del primer cuartil o por
// encima del tercero (un lead que quedó olvidado meses en una etapa). Con menos de
// 4 valores no hay cuartiles que sirvan y se promedian todos.
export function typicalMean(values: number[]) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mean = (list: number[]) => list.reduce((a, b) => a + b, 0) / list.length;
  if (sorted.length < 4) return { mean: mean(sorted), count: sorted.length, dropped: 0 };
  const quantile = (q: number) => {
    const pos = (sorted.length - 1) * q;
    const lo = Math.floor(pos);
    return sorted[lo] + (sorted[Math.min(lo + 1, sorted.length - 1)] - sorted[lo]) * (pos - lo);
  };
  const q1 = quantile(0.25);
  const q3 = quantile(0.75);
  const fence = 1.5 * (q3 - q1);
  const kept = sorted.filter((v) => v >= q1 - fence && v <= q3 + fence);
  return { mean: mean(kept), count: kept.length, dropped: sorted.length - kept.length };
}
