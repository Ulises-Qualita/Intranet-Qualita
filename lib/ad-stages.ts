// Leads del período por anuncio, según en qué etapa del CRM está cada uno hoy
// (card "Leads por anuncio y etapa" de la solapa META, pedido 2026-12-15). Puro,
// sin consultas: parte de getLeads y de la configuración del CRM.
import { DEFAULT_LOST } from "./crm-stages";
import type { Lead } from "./data";

// Avanzó: ganada o en una etapa de avance (advanced_stages). No contesta: una etapa
// que se llama así. Filtrados: perdida (estado del CRM o lost_stages) o filtrada.
// En proceso: el resto (las primeras etapas, bot incluido).
export type StageBucket = "advanced" | "progress" | "noAnswer" | "filtered";
export const STAGE_BUCKETS: StageBucket[] = ["advanced", "progress", "noAnswer", "filtered"];

export type BucketStats = { count: number; detail: { label: string; count: number }[] };
// `unsent`: envíos del formulario sin lead en el CRM ("No envió WhatsApp").
export type AdStageRow = {
  name: string;
  inMeta: boolean;
  leads: number;
  unsent: number;
  buckets: Record<StageBucket, BucketStats>;
};

export const NO_ANSWER = /no contesta|no responde|sin respuesta/i;
const FILTERED = /filtrad/i;
// Primera etapa que ya es un avance, si el cliente no eligió las suyas.
const DEFAULT_ADVANCED = /reuni|cotiz|presupuest|seguimiento|calificad[oa]\b|presentaci|propuesta|negociaci/i;

export type StageConfig = {
  stage_order?: string[];
  won_stages?: string[];
  lost_stages?: string[];
  bot_stages?: string[];
  advanced_stages?: string[];
  excluded_stages?: string[];
};

// Etapas de uso interno: no son un avance aunque estén al final del embudo.
const NOT_A_CUSTOMER = /equipo interno|proveedor/i;

const isLostStage = (stage: string, lost?: string[]) =>
  FILTERED.test(stage) || (lost?.length ? lost.includes(stage) : DEFAULT_LOST.test(stage));

// Etapas abiertas que cuentan como avance. Sin elegir: desde la primera que se
// llama como un avance (reunión, cotización, seguimiento…) hasta el final del
// embudo, sin las de pérdida ni "no contesta".
export function advancedStages(config: StageConfig | null | undefined): string[] {
  if (config?.advanced_stages?.length) return config.advanced_stages;
  const order = config?.stage_order ?? [];
  const start = order.findIndex((s) => DEFAULT_ADVANCED.test(s));
  if (start < 0) return [];
  return order
    .slice(start)
    .filter(
      (s) =>
        !NO_ANSWER.test(s) &&
        !isLostStage(s, config?.lost_stages) &&
        !NOT_A_CUSTOMER.test(s) &&
        !config?.excluded_stages?.includes(s),
    );
}

export function stageClassifier(config: StageConfig | null | undefined) {
  const advanced = new Set(advancedStages(config));
  const won = new Set(config?.won_stages ?? []);
  const bot = new Set(config?.bot_stages ?? []);
  return (lead: Lead): { bucket: StageBucket; label: string } => {
    const stage = lead.stage?.trim() ?? "";
    if (lead.status === "won" || won.has(stage)) return { bucket: "advanced", label: "venta" };
    if (stage && NO_ANSWER.test(stage)) return { bucket: "noAnswer", label: stage.toLowerCase() };
    if (lead.status === "lost" || (stage && isLostStage(stage, config?.lost_stages)))
      return { bucket: "filtered", label: stage ? stage.toLowerCase() : "perdida" };
    if (advanced.has(stage)) return { bucket: "advanced", label: stage.toLowerCase() };
    return { bucket: "progress", label: bot.has(stage) ? "bot" : stage ? stage.toLowerCase() : "sin etapa" };
  };
}

const META_SOURCE = /meta|facebook|instagram/i;
const OTHER_PLATFORM = /google/i;

const emptyRow = (name: string, inMeta: boolean): AdStageRow => ({
  name,
  inMeta,
  leads: 0,
  unsent: 0,
  buckets: {
    advanced: { count: 0, detail: [] },
    progress: { count: 0, detail: [] },
    noAnswer: { count: 0, detail: [] },
    filtered: { count: 0, detail: [] },
  },
});

function add(row: AdStageRow, { bucket, label }: { bucket: StageBucket; label: string }) {
  row.leads += 1;
  const stats = row.buckets[bucket];
  stats.count += 1;
  const item = stats.detail.find((d) => d.label === label);
  if (item) item.count += 1;
  else stats.detail.push({ label, count: 1 });
}

// `leads`: las creadas en el período (crmPeriod(...).leads). `resolve` pasa el
// anuncio del CRM al nombre de Meta (metaAdResolver). Un anuncio que no está en
// Meta va igual, marcado, salvo que el lead venga de Google. Los leads de Meta sin
// anuncio cargado van aparte (`unidentified`). `unsent`: envíos del formulario
// del período que no llegaron a ser lead (lib/form-submissions.ts), con su
// anuncio (`submissionAd`) y si vinieron de Meta.
export function leadsByAdStage(
  leads: Lead[],
  resolve: (crmName: string) => string | null,
  config: StageConfig | null | undefined,
  unsent: { ad: string | null; meta: boolean }[] = [],
): { rows: AdStageRow[]; unidentified: AdStageRow | null } {
  const classify = stageClassifier(config);
  const rows = new Map<string, AdStageRow>();
  const unidentified = emptyRow("Meta · sin anuncio identificado", true);

  for (const lead of leads) {
    const ad = lead.ad?.trim();
    const source = lead.source ?? "";
    // "{{ad.name}}": el parámetro de la URL del anuncio llegó sin completar.
    if (!ad || ad.toLowerCase() === "sin anuncio" || ad.startsWith("{{")) {
      if (META_SOURCE.test(source)) add(unidentified, classify(lead));
      continue;
    }
    const metaName = resolve(ad);
    if (!metaName && OTHER_PLATFORM.test(source)) continue;
    const name = metaName ?? ad;
    const row = rows.get(name) ?? emptyRow(name, !!metaName);
    rows.set(name, row);
    add(row, classify(lead));
  }

  for (const sub of unsent) {
    const metaName = sub.ad ? resolve(sub.ad) : null;
    if (!metaName && !sub.meta) continue;
    const row = metaName ? (rows.get(metaName) ?? emptyRow(metaName, true)) : unidentified;
    if (metaName) rows.set(metaName, row);
    row.unsent += 1;
  }

  for (const row of [...rows.values(), unidentified])
    for (const b of STAGE_BUCKETS) row.buckets[b].detail.sort((x, y) => y.count - x.count);
  return {
    rows: [...rows.values()].sort(
      (a, b) => b.leads + b.unsent - (a.leads + a.unsent) || b.buckets.advanced.count - a.buckets.advanced.count,
    ),
    unidentified: unidentified.leads || unidentified.unsent ? unidentified : null,
  };
}
