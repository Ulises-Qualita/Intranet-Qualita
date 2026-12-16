// Envíos del formulario web que manda n8n (POST /api/webhooks/formulario, tabla
// intranet_form_submissions, docs/sql/2026-12-16-envios-formulario.sql). Puro, sin
// consultas: lo usan el endpoint, el sync del CRM y la solapa META.
//
// Para qué sirven:
// - "No envió WhatsApp" en "Leads por anuncio y etapa": envíos sin lead en el CRM
//   (n8n busca el lead que nace con el WhatsApp precargado y no lo encontró).
// - El anuncio correcto del lead. Meta completa {{ad.name}} con el nombre que el
//   anuncio tenía al publicarse o duplicarse: un duplicado llega con el nombre del
//   original (Arteplac: WEB09 como WEB08). El id del conjunto (utm_term) no cambia,
//   y con los anuncios de ese conjunto en Meta se sabe cuál fue.

export type FormSubmission = {
  ref: string;
  submitted_at: string;
  showroom: string | null;
  utm_source: string | null;
  utm_medium: string | null;
  utm_campaign: string | null;
  utm_content: string | null;
  utm_term: string | null;
  ad_name: string | null;
  page_path: string | null;
  crm_lead_id: string | null;
};

const MAX = 500;
const text = (v: unknown): string | null => {
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  return s ? s.slice(0, MAX) : null;
};

// Lo que manda n8n: los campos del formulario y la URL de la página con su query.
// Los campos sueltos (lo que n8n escribe en el CRM) ganan sobre los de la URL; de
// la URL salen los que el formulario no manda (utm_campaign, utm_content, utm_term).
// No se guarda nada personal: lo que no está en esta lista se descarta.
export function parseSubmission(body: Record<string, unknown>): FormSubmission | { error: string } {
  const ref = text(body.id ?? body.ref ?? body.eventId);
  if (!ref) return { error: "Falta el id del envío (id)" };
  const at = Date.parse(String(body.fecha ?? body.submitted_at ?? ""));
  if (Number.isNaN(at)) return { error: "Falta la fecha del envío (fecha, ISO 8601)" };

  let query = new URLSearchParams();
  let path: string | null = null;
  const pageUrl = text(body.pageUrl ?? body.url);
  if (pageUrl) {
    try {
      const url = new URL(pageUrl.startsWith("http") ? pageUrl : `https://${pageUrl}`);
      query = url.searchParams;
      path = `${url.host}${url.pathname}`;
    } catch {
      // URL inválida: quedan los campos sueltos.
    }
  }
  const pick = (field: string, ...keys: string[]) =>
    text(keys.map((k) => body[k]).find((v) => text(v))) ?? text(query.get(field));
  const lead = text(body.kommo_lead_id ?? body.crm_lead_id ?? body.lead_id);

  return {
    ref,
    submitted_at: new Date(at).toISOString(),
    showroom: text(body.showroom),
    utm_source: pick("utm_source", "utm_source", "utmOrigen"),
    utm_medium: pick("utm_medium", "utm_medium", "utmMedio"),
    utm_campaign: pick("utm_campaign", "utm_campaign"),
    utm_content: pick("utm_content", "utm_content"),
    utm_term: pick("utm_term", "utm_term"),
    ad_name: pick("ad_name", "ad_name", "utmAdName"),
    page_path: path,
    crm_lead_id: lead && /^\d+$/.test(lead) ? lead : null,
  };
}

// Anuncio de Meta guardado (intranet_meta_ads): el nombre de hoy, su conjunto y
// los días con entrega.
export type MetaAdInfo = { id: string; name: string; adsetId: string; days: Set<string> };

// Filas de intranet_meta_ads → un anuncio por id, con el nombre del día más nuevo
// (las filas viejas conservan el nombre que tenía entonces).
export function metaAdsByAdset(
  rows: { ad_external_id: string | null; name: string; adset_external_id: string | null; as_of: string }[],
): Map<string, MetaAdInfo[]> {
  const byId = new Map<string, MetaAdInfo & { last: string }>();
  for (const r of rows) {
    if (!r.ad_external_id || !r.adset_external_id) continue;
    const ad = byId.get(r.ad_external_id) ?? {
      id: r.ad_external_id,
      name: r.name,
      adsetId: r.adset_external_id,
      days: new Set<string>(),
      last: "",
    };
    ad.days.add(r.as_of);
    if (r.as_of >= ad.last) {
      ad.last = r.as_of;
      ad.name = r.name;
      ad.adsetId = r.adset_external_id;
    }
    byId.set(r.ad_external_id, ad);
  }
  const out = new Map<string, MetaAdInfo[]>();
  for (const { last: _last, ...ad } of byId.values()) out.set(ad.adsetId, [...(out.get(ad.adsetId) ?? []), ad]);
  return out;
}

// Sin anuncio: vacío, "Sin anuncio" o la variable sin completar ("{{ad.name}}").
export const noAd = (name: string | null | undefined) => {
  const s = name?.trim() ?? "";
  return !s || s.toLowerCase() === "sin anuncio" || s.startsWith("{{");
};

const baseName = (s: string) => s.replace(/\s*-\s*copia$/i, "").trim().toLowerCase();
const arDay = (iso: string) => new Date(Date.parse(iso) - 3 * 3_600_000).toISOString().slice(0, 10);

// El anuncio de Meta del envío, por el conjunto (utm_term): el del conjunto que se
// llama como el que llegó (sin "- Copia"); si no, el único del conjunto con
// entrega ese día; si no, el único del conjunto. null si no se puede saber.
export function adFromAdset(sub: Pick<FormSubmission, "utm_term" | "ad_name" | "submitted_at">, ads: Map<string, MetaAdInfo[]>) {
  const term = sub.utm_term?.trim();
  if (!term || !/^\d{6,}$/.test(term)) return null;
  const inSet = ads.get(term) ?? [];
  if (!inSet.length) return null;
  const day = arDay(sub.submitted_at);
  const sent = sub.ad_name && !noAd(sub.ad_name) ? baseName(sub.ad_name) : null;
  const byName = (list: MetaAdInfo[]) => (sent ? list.filter((a) => baseName(a.name) === sent) : []);
  const delivering = inSet.filter((a) => a.days.has(day));
  for (const list of [byName(inSet), delivering, inSet]) if (list.length === 1) return list[0].name;
  return null;
}

// Anuncio del envío: el del conjunto o, si no, el que mandó el formulario.
export const submissionAd = (sub: FormSubmission, ads: Map<string, MetaAdInfo[]>) =>
  adFromAdset(sub, ads) ?? (noAd(sub.ad_name) ? null : sub.ad_name);

const META_SOURCE = /^(ig|fb|meta|facebook|instagram|an|msg|th)$/i;
export const isMetaSubmission = (sub: Pick<FormSubmission, "utm_source">) => META_SOURCE.test(sub.utm_source?.trim() ?? "");

// Margen para un lead creado poco antes del envío: la persona escribió por
// WhatsApp y después completó el formulario.
export const LEAD_BEFORE_SUBMISSION_MS = 15 * 60_000;

// Anuncio corregido por lead (external_id → nombre de Meta), para el sync del
// CRM. Solo los resueltos por el conjunto; con varios envíos del mismo lead,
// el último (n8n deja el anuncio del último). Con `createdAt` (external_id →
// creación del lead), solo leads nacidos con el envío (o hasta 15 min antes): un
// cliente viejo que vuelve a completar el formulario no cambia el anuncio de su
// lead de hace meses.
export function leadAdsFromSubmissions(
  subs: FormSubmission[],
  ads: Map<string, MetaAdInfo[]>,
  createdAt?: Map<string, string>,
): Map<string, string> {
  const out = new Map<string, string>();
  for (const sub of [...subs].sort((a, b) => a.submitted_at.localeCompare(b.submitted_at))) {
    if (!sub.crm_lead_id) continue;
    const created = createdAt?.get(sub.crm_lead_id);
    if (created && Date.parse(created) < Date.parse(sub.submitted_at) - LEAD_BEFORE_SUBMISSION_MS) continue;
    const ad = adFromAdset(sub, ads);
    if (ad) out.set(sub.crm_lead_id, ad);
  }
  return out;
}
