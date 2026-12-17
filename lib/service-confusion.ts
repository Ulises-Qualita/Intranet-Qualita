// Tasa de confusión de servicio (solapa Social Listening): de las consultas del
// período, qué parte entendió mal qué hace el cliente (a Disegno Milano le piden
// albañilería). Acá, la cuenta y los tipos, sin nada de server; la lectura de los
// chats con Claude está en lib/service-confusion-ai.ts.
import type { Lead } from "./data";

// El criterio del cliente para leer sus conversaciones (intranet_conversation_criteria).
export type ConversationCriterion = {
  text: string;
  // Qué ofrece y qué no ofrece: con esto se decide si un lead se confundió.
  services: string;
  notOffered: string;
};

export const EMPTY_CRITERION: ConversationCriterion = { text: "", services: "", notOffered: "" };

// - entendio: pidió algo que el cliente ofrece.
// - confundido: pidió algo que no ofrece.
// - sin_definir: no llegó a decir qué buscaba ("Hola, info").
// - no_consulta: proveedor, postventa, búsqueda de trabajo, chat interno.
// - sin_chat: no hay mensajes suyos guardados.
export const VERDICTS = ["entendio", "confundido", "sin_definir", "no_consulta", "sin_chat"] as const;
export type Verdict = (typeof VERDICTS)[number];

export type ServiceCheck = {
  lead_id: string;
  verdict: Verdict;
  requested: string;
  evidence: string;
  messages: number;
  criterion_hash: string;
};

export type ConfusionRow = { name: string; total: number; confused: number; rate: number };
export type ConfusionCase = { leadId: string; name: string; createdAt: string; ad: string | null; requested: string; evidence: string };

export type ConfusionStats = {
  // Consultas evaluadas: entendió + confundido + sin definir. Es el denominador.
  total: number;
  confused: number;
  unclear: number;
  // null sin consultas evaluadas.
  rate: number | null;
  // Fuera de la cuenta.
  notInquiry: number;
  noChat: number;
  // Todavía sin analizar con el criterio actual.
  pending: number;
  byAd: ConfusionRow[];
  // Las que no traen anuncio (orgánico, WhatsApp directo). null si no hay.
  noAd: ConfusionRow | null;
  // Qué pidieron los confundidos, de más a menos.
  topics: { name: string; count: number }[];
  cases: ConfusionCase[];
};

// Kommo de Arteplac carga "Sin anuncio" para lo orgánico: no es un anuncio.
const adName = (ad: string | null) => {
  const name = ad?.trim();
  return name && name.toLowerCase() !== "sin anuncio" ? name : null;
};

const share = (part: number, total: number) => (part * 100) / total;

// `leads`: los creados en el período que cuentan. `resolveAd` pasa el nombre corto
// del CRM al de Meta (metaAdResolver de lib/data.ts).
export function confusionStats(
  leads: Pick<Lead, "external_id" | "name" | "ad" | "created_at">[],
  checks: ServiceCheck[],
  hash: string,
  resolveAd: (name: string) => string | null = () => null,
): ConfusionStats {
  const byLead = new Map(checks.filter((c) => c.criterion_hash === hash).map((c) => [c.lead_id, c]));
  const count = { entendio: 0, confundido: 0, sin_definir: 0, no_consulta: 0, sin_chat: 0 };
  const ads = new Map<string | null, { total: number; confused: number }>();
  const topics = new Map<string, { name: string; count: number }>();
  const cases: ConfusionCase[] = [];
  let pending = 0;

  for (const lead of leads) {
    const check = lead.external_id ? byLead.get(lead.external_id) : undefined;
    if (!check) {
      pending++;
      continue;
    }
    count[check.verdict]++;
    if (check.verdict === "no_consulta" || check.verdict === "sin_chat") continue;

    const crmAd = adName(lead.ad);
    const ad = crmAd && (resolveAd(crmAd) ?? crmAd);
    const row = ads.get(ad) ?? { total: 0, confused: 0 };
    row.total++;
    ads.set(ad, row);
    if (check.verdict !== "confundido") continue;

    row.confused++;
    const name = check.requested.trim() || "Sin detalle";
    const topic = topics.get(name.toLowerCase()) ?? { name, count: 0 };
    topic.count++;
    topics.set(name.toLowerCase(), topic);
    cases.push({ leadId: check.lead_id, name: lead.name, createdAt: lead.created_at, ad, requested: name, evidence: check.evidence });
  }

  const total = count.entendio + count.confundido + count.sin_definir;
  const toRow = (name: string, r: { total: number; confused: number }): ConfusionRow => ({ name, ...r, rate: share(r.confused, r.total) });
  const noAd = ads.get(null);
  return {
    total,
    confused: count.confundido,
    unclear: count.sin_definir,
    rate: total ? share(count.confundido, total) : null,
    notInquiry: count.no_consulta,
    noChat: count.sin_chat,
    pending,
    byAd: [...ads]
      .flatMap(([name, r]) => (name === null ? [] : [toRow(name, r)]))
      // Más confundidos primero y no más tasa: 1 de 1 (100 %) no dice más que 8 de 40.
      .sort((a, b) => b.confused - a.confused || b.rate - a.rate || b.total - a.total),
    noAd: noAd ? toRow("Sin anuncio", noAd) : null,
    topics: [...topics.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "es")),
    cases: cases.sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
  };
}

// ¿Hay que leer este lead (de nuevo)? Nunca leído, leído con otros servicios, o
// no se sabía qué buscaba y desde entonces hay más mensajes.
export function needsCheck(check: ServiceCheck | undefined, hash: string, messages: number) {
  if (!check || check.criterion_hash !== hash) return true;
  return (check.verdict === "sin_definir" || check.verdict === "sin_chat") && messages > check.messages;
}
