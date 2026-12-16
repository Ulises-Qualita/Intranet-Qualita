// Google Analytics 4 (solapa GA4 de Tracking, solo equipo). Solo server.
//
// Las propiedades de los clientes están en la cuenta de Analytics del estudio. Se
// leen con la cuenta de servicio de lib/google.ts actuando como
// GOOGLE_ANALYTICS_USER (delegación de dominio, scope analytics.readonly en
// admin.google.com junto a los demás). Sin esa variable actúa como sí misma y hay
// que sumar su email como lector en cada propiedad.
// APIs habilitadas en el proyecto de Cloud: Google Analytics Data API (los
// números) y Google Analytics Admin API (la lista de propiedades).
//
// Cada cliente se vincula a una propiedad: provider 'ga4', account_ref =
// 'properties/123456789'. Todo se guarda 1 hora (GA4_TAG, que descarta Actualizar).
import { unstable_cache } from "next/cache";
import { googleAccessToken, GoogleAuthError, googleConfigured } from "./google";
import { type Period, previousPeriod } from "./period";

const DATA_API = "https://analyticsdata.googleapis.com/v1beta";
const ADMIN_API = "https://analyticsadmin.googleapis.com/v1beta";
const SCOPE = "https://www.googleapis.com/auth/analytics.readonly";
export const GA4_TAG = "ga4";
const TTL = 3600;

export const ga4Configured = () => googleConfigured();

export class Ga4Error extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly reason: string | null = null,
  ) {
    super(message);
  }
}

export function ga4ErrorMessage(e: unknown): string {
  if (e instanceof GoogleAuthError) {
    if (e.code === "unauthorized_client")
      return "Falta autorizar Analytics en la delegación de dominio: en admin.google.com → Seguridad → Controles de API → Delegación de todo el dominio, sumá el scope https://www.googleapis.com/auth/analytics.readonly a la cuenta de servicio (sin sacar los que ya tiene).";
    return `Google rechazó la cuenta de servicio: ${e.message}`;
  }
  if (e instanceof Ga4Error) {
    if (e.reason === "SERVICE_DISABLED" || e.reason === "accessNotConfigured")
      return "La API de Google Analytics no está habilitada en el proyecto de Cloud de la cuenta de servicio. Habilitá Google Analytics Data API y Google Analytics Admin API en console.cloud.google.com → APIs y servicios.";
    if (e.status === 403) return "La cuenta no tiene acceso a esa propiedad de GA4. Revisá que siga compartida con el usuario del estudio.";
    if (e.status === 404) return "GA4 no encontró la propiedad. Puede que la hayan borrado: elegí otra.";
    if (e.status === 429) return "GA4 está limitando las consultas. Probá de nuevo en un minuto.";
    return `GA4 respondió con un error (${e.status}).`;
  }
  return "No se pudo consultar GA4.";
}

async function call<T>(url: string, body?: unknown): Promise<T> {
  const user = process.env.GOOGLE_ANALYTICS_USER?.trim() || null;
  const token = await googleAccessToken(user, SCOPE);
  const res = await fetch(url, {
    method: body ? "POST" : "GET",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store",
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    console.error("[ga4]", res.status, url.replace(/^https:\/\/[^/]+/, ""), text.slice(0, 300));
    let reason: string | null = null;
    try {
      const err = JSON.parse(text)?.error;
      reason = err?.details?.find((d: { reason?: string }) => d?.reason)?.reason ?? err?.status ?? null;
    } catch {}
    throw new Ga4Error(text.slice(0, 200) || res.statusText, res.status, reason);
  }
  return (await res.json()) as T;
}

// ---------- Propiedades ----------

export type Ga4Property = {
  // "properties/123456789"
  property: string;
  name: string;
  account: string;
};

export const isGa4Property = (value: string) => /^properties\/\d+$/.test(value);
export const ga4PropertyId = (property: string) => property.replace("properties/", "");
export const ga4Url = (property: string) =>
  `https://analytics.google.com/analytics/web/#/p${ga4PropertyId(property)}/reports/intelligenthome`;

export async function fetchGa4Properties(): Promise<Ga4Property[]> {
  const out: Ga4Property[] = [];
  let pageToken: string | undefined;
  do {
    const body = await call<{
      accountSummaries?: { displayName?: string; propertySummaries?: { property: string; displayName?: string }[] }[];
      nextPageToken?: string;
    }>(`${ADMIN_API}/accountSummaries?pageSize=200${pageToken ? `&pageToken=${pageToken}` : ""}`);
    for (const a of body.accountSummaries ?? [])
      for (const p of a.propertySummaries ?? [])
        out.push({ property: p.property, name: p.displayName ?? p.property, account: a.displayName ?? "" });
    pageToken = body.nextPageToken;
  } while (pageToken);
  return out.sort((a, b) => a.account.localeCompare(b.account, "es") || a.name.localeCompare(b.name, "es"));
}

export const listGa4Properties = unstable_cache(fetchGa4Properties, ["ga4-properties"], { revalidate: 6 * TTL, tags: [GA4_TAG] });

// ---------- Informe ----------

export type Ga4Metrics = {
  sessions: number;
  users: number;
  newUsers: number;
  // 0–100
  engagementRate: number | null;
  keyEvents: number;
  views: number;
  // Segundos por sesión.
  avgDuration: number | null;
};
export type Ga4Day = { date: string; sessions: number; users: number; keyEvents: number };
export type Ga4Row = { key: string; sessions: number; users: number; keyEvents: number; engagementRate: number | null };
export type Ga4Event = { name: string; count: number };

export type Ga4Report = {
  current: { since: string; until: string };
  previous: { since: string; until: string; label: string };
  totals: Ga4Metrics;
  previousTotals: Ga4Metrics | null;
  daily: Ga4Day[];
  channels: Ga4Row[];
  sources: Ga4Row[];
  landings: Ga4Row[];
  devices: Ga4Row[];
  keyEvents: Ga4Event[];
};

type ApiReport = {
  rows?: { dimensionValues?: { value: string }[]; metricValues?: { value: string }[] }[];
};

const n = (v: string | undefined) => {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
};

const TOTAL_METRICS = ["sessions", "totalUsers", "newUsers", "engagementRate", "keyEvents", "screenPageViews", "averageSessionDuration"];
const ROW_METRICS = ["sessions", "totalUsers", "keyEvents", "engagementRate"];

function totalsOf(r: ApiReport | undefined): Ga4Metrics {
  const m = r?.rows?.[0]?.metricValues ?? [];
  const sessions = n(m[0]?.value);
  return {
    sessions,
    users: n(m[1]?.value),
    newUsers: n(m[2]?.value),
    engagementRate: sessions ? n(m[3]?.value) * 100 : null,
    keyEvents: n(m[4]?.value),
    views: n(m[5]?.value),
    avgDuration: sessions ? n(m[6]?.value) : null,
  };
}

function rowsOf(r: ApiReport | undefined): Ga4Row[] {
  return (r?.rows ?? []).map((row) => {
    const m = row.metricValues ?? [];
    const sessions = n(m[0]?.value);
    return {
      key: row.dimensionValues?.[0]?.value ?? "",
      sessions,
      users: n(m[1]?.value),
      keyEvents: n(m[2]?.value),
      engagementRate: sessions ? n(m[3]?.value) * 100 : null,
    };
  });
}

const report = (since: string, until: string, dimension: string | null, metrics: string[], limit = 0, extra: object = {}) => ({
  dateRanges: [{ startDate: since, endDate: until }],
  ...(dimension ? { dimensions: [{ name: dimension }] } : {}),
  metrics: metrics.map((name) => ({ name })),
  ...(dimension && dimension !== "date" ? { orderBys: [{ metric: { metricName: metrics[0] }, desc: true }] } : {}),
  ...(limit ? { limit } : {}),
  ...extra,
});

const today = () => new Date(Date.now() - 3 * 3_600_000).toISOString().slice(0, 10);

export async function fetchGa4Report(property: string, range: Period): Promise<Ga4Report> {
  // Un período que termina en el futuro (el mes en curso) se corta hoy.
  const until = range.until > today() ? today() : range.until;
  const cut: Period = until === range.until ? range : { ...range, until };
  const prev = previousPeriod(cut);
  const { since } = range;

  // De a 5 informes por pedido (el máximo de batchRunReports).
  const [a, b] = await Promise.all([
    call<{ reports?: ApiReport[] }>(`${DATA_API}/${property}:batchRunReports`, {
      requests: [
        report(since, until, null, TOTAL_METRICS),
        report(since, until, "date", ["sessions", "totalUsers", "keyEvents"]),
        report(since, until, "sessionDefaultChannelGroup", ROW_METRICS, 20),
        report(since, until, "sessionSourceMedium", ROW_METRICS, 25),
        report(since, until, "landingPagePlusQueryString", ROW_METRICS, 50),
      ],
    }),
    call<{ reports?: ApiReport[] }>(`${DATA_API}/${property}:batchRunReports`, {
      requests: [
        report(prev.since, prev.until, null, TOTAL_METRICS),
        report(since, until, "deviceCategory", ROW_METRICS, 10),
        report(since, until, "eventName", ["keyEvents"], 25, {
          metricFilter: { filter: { fieldName: "keyEvents", numericFilter: { operation: "GREATER_THAN", value: { int64Value: "0" } } } },
        }),
      ],
    }),
  ]);
  const [totals, daily, channels, sources, landings] = a.reports ?? [];
  const [previousTotals, devices, events] = b.reports ?? [];

  const before = totalsOf(previousTotals);
  return {
    current: { since, until },
    previous: { since: prev.since, until: prev.until, label: prev.label },
    totals: totalsOf(totals),
    previousTotals: before.sessions ? before : null,
    daily: (daily?.rows ?? [])
      .map((r) => {
        const d = r.dimensionValues?.[0]?.value ?? "";
        const m = r.metricValues ?? [];
        return {
          date: `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`,
          sessions: n(m[0]?.value),
          users: n(m[1]?.value),
          keyEvents: n(m[2]?.value),
        };
      })
      .sort((x, y) => x.date.localeCompare(y.date)),
    channels: rowsOf(channels),
    sources: rowsOf(sources),
    landings: rowsOf(landings),
    devices: rowsOf(devices),
    keyEvents: (events?.rows ?? []).map((r) => ({ name: r.dimensionValues?.[0]?.value ?? "", count: n(r.metricValues?.[0]?.value) })),
  };
}

export const getGa4Report = unstable_cache(fetchGa4Report, ["ga4-report-v1"], { revalidate: TTL, tags: [GA4_TAG] });

// ---------- Nombres para la pantalla ----------

export const GA4_DEVICES: Record<string, string> = { mobile: "Celular", desktop: "Computadora", tablet: "Tablet", "smart tv": "Smart TV" };

export const GA4_CHANNELS: Record<string, string> = {
  "Organic Search": "Búsqueda orgánica",
  "Paid Search": "Búsqueda paga",
  Direct: "Directo",
  "Organic Social": "Redes (orgánico)",
  "Paid Social": "Redes (pago)",
  Referral: "Referencias",
  Email: "Email",
  "Paid Other": "Otros pagos",
  Display: "Display",
  "Organic Video": "Video (orgánico)",
  "Paid Video": "Video (pago)",
  "Cross-network": "Varias redes",
  "Organic Shopping": "Shopping (orgánico)",
  "Paid Shopping": "Shopping (pago)",
  Affiliates: "Afiliados",
  "Mobile Push Notifications": "Notificaciones push",
  SMS: "SMS",
  Audio: "Audio",
  Unassigned: "Sin asignar",
};
