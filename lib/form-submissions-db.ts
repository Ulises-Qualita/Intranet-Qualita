// Lecturas de los envíos del formulario (lib/form-submissions.ts) y de los
// conjuntos de los anuncios de Meta. Solo server, con service_role: llamar
// después de validar el acceso al cliente (la cuenta del cliente no lee
// intranet_form_submissions por RLS).
import type { Period } from "./period";
import { type FormSubmission, type MetaAdInfo, metaAdsByAdset } from "./form-submissions";
import { createAdminClient, isMissingTable } from "./supabase/server";

const PAGE = 1000;
const missingColumn = (e: { code?: string } | null) => e?.code === "42703" || e?.code === "PGRST204";

const SUBMISSION_COLUMNS =
  "ref, submitted_at, showroom, utm_source, utm_medium, utm_campaign, utm_content, utm_term, ad_name, page_path, crm_lead_id";

// Envíos desde `since` (ISO), o los del período (días en hora argentina). Sin la
// tabla, ninguno.
export async function getFormSubmissions(clientId: string, range: Period | { sinceIso: string }): Promise<FormSubmission[]> {
  const db = createAdminClient();
  const from = "sinceIso" in range ? range.sinceIso : `${range.since}T00:00:00-03:00`;
  const out: FormSubmission[] = [];
  for (let page = 0; ; page++) {
    let q = db
      .from("intranet_form_submissions")
      .select(SUBMISSION_COLUMNS)
      .eq("client_id", clientId)
      .gte("submitted_at", from)
      .order("submitted_at")
      .range(page * PAGE, page * PAGE + PAGE - 1);
    if (!("sinceIso" in range)) {
      const next = new Date(Date.parse(`${range.until}T00:00:00-03:00`) + 86_400_000).toISOString();
      q = q.lt("submitted_at", next);
    }
    const { data, error } = await q.returns<FormSubmission[]>();
    if (error) {
      if (isMissingTable(error)) return [];
      throw error;
    }
    out.push(...(data ?? []));
    if (!data || data.length < PAGE) return out;
  }
}

// Anuncios de Meta por conjunto, de lo guardado desde `sinceDay` (YYYY-MM-DD).
// Sin la columna del conjunto, vacío.
export async function getMetaAdsets(clientId: string, sinceDay: string): Promise<Map<string, MetaAdInfo[]>> {
  const db = createAdminClient();
  type Row = { ad_external_id: string | null; name: string; adset_external_id: string | null; as_of: string };
  const rows: Row[] = [];
  for (let page = 0; ; page++) {
    const { data, error } = await db
      .from("intranet_meta_ads")
      .select("ad_external_id, name, adset_external_id, as_of")
      .eq("client_id", clientId)
      .gte("as_of", sinceDay)
      .not("adset_external_id", "is", null)
      .order("as_of")
      .range(page * PAGE, page * PAGE + PAGE - 1)
      .returns<Row[]>();
    if (error) {
      if (missingColumn(error)) return new Map();
      throw error;
    }
    rows.push(...(data ?? []));
    if (!data || data.length < PAGE) break;
  }
  return metaAdsByAdset(rows);
}
