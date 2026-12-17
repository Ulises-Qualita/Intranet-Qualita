// Google Analytics 4 (solapa GA4 de Web, solo equipo). Solo server.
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
import { contactEvents, type EventCount } from "./measurement";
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
  // Sesiones con interacción, y su parte del total (0–100).
  engaged: number;
  engagementRate: number | null;
  views: number;
  // Segundos por sesión.
  avgDuration: number | null;
  // Sesiones con al menos un evento de contacto (contactEvents de
  // lib/measurement.ts). Por sesión y no por evento: un mismo envío puede mandar dos.
  contacts: number;
};
export type Ga4Day = { date: string; sessions: number };
export type Ga4Row = { key: string; sessions: number; contacts: number; engagementRate: number | null };
export type Ga4Page = { path: string; views: number; users: number; seconds: number | null };
export type Ga4Event = EventCount & { sessions: number; previous: number };

export type Ga4Report = {
  current: { since: string; until: string };
  previous: { since: string; until: string; label: string };
  totals: Ga4Metrics;
  previousTotals: Ga4Metrics | null;
  // Los eventos que se cuentan como contacto y si salen de los marcados como clave.
  contacts: { names: string[]; marked: boolean };
  daily: Ga4Day[];
  channels: Ga4Row[];
  sources: Ga4Row[];
  campaigns: Ga4Row[];
  landings: Ga4Row[];
  devices: Ga4Row[];
  cities: Ga4Row[];
  visitors: Ga4Row[];
  pages: Ga4Page[];
  // Sesiones por día de la semana (0 = domingo) y hora, en la zona de la propiedad.
  hours: { day: number; hour: number; sessions: number }[];
  events: Ga4Event[];
  // Sesiones que empezaron a completar un formulario (evento form_start).
  formStarts: number;
  hosts: { key: string; sessions: number }[];
  unpaid: { channel: string; campaign: string; source: string; sessions: number }[];
};

type ApiRow = { dimensionValues?: { value: string }[]; metricValues?: { value: string }[] };
type ApiReport = { rows?: ApiRow[] };

const n = (v: string | undefined) => {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
};

const TOTAL_METRICS = ["sessions", "totalUsers", "newUsers", "engagementRate", "engagedSessions", "screenPageViews", "averageSessionDuration"];
const ROW_METRICS = ["sessions", "engagementRate"];

function totalsOf(r: ApiReport | undefined, contacts: number): Ga4Metrics {
  const m = r?.rows?.[0]?.metricValues ?? [];
  const sessions = n(m[0]?.value);
  return {
    sessions,
    users: n(m[1]?.value),
    newUsers: n(m[2]?.value),
    engagementRate: sessions ? n(m[3]?.value) * 100 : null,
    engaged: n(m[4]?.value),
    views: n(m[5]?.value),
    avgDuration: sessions ? n(m[6]?.value) : null,
    contacts,
  };
}

const dim = (row: ApiRow, i = 0) => row.dimensionValues?.[i]?.value ?? "";
const met = (row: ApiRow, i = 0) => n(row.metricValues?.[i]?.value);

// Filas por dimensión, con las sesiones con contacto que vienen en otro informe.
function rowsOf(r: ApiReport | undefined, contacts: ApiReport | undefined): Ga4Row[] {
  const by = new Map((contacts?.rows ?? []).map((row) => [dim(row), met(row)]));
  return (r?.rows ?? []).map((row) => ({
    key: dim(row),
    sessions: met(row),
    contacts: by.get(dim(row)) ?? 0,
    engagementRate: met(row) ? met(row, 1) * 100 : null,
  }));
}

const report = (since: string, until: string, dimensions: string | string[] | null, metrics: string[], limit = 0, extra: object = {}) => {
  const dims = dimensions === null ? [] : [dimensions].flat();
  return {
    dateRanges: [{ startDate: since, endDate: until }],
    ...(dims.length ? { dimensions: dims.map((name) => ({ name })) } : {}),
    metrics: metrics.map((name) => ({ name })),
    ...(dims.length && dims[0] !== "date" ? { orderBys: [{ metric: { metricName: metrics[0] }, desc: true }] } : {}),
    ...(limit ? { limit } : {}),
    ...extra,
  };
};

const inList = (fieldName: string, values: string[]) => ({ dimensionFilter: { filter: { fieldName, inListFilter: { values } } } });

const today = () => new Date(Date.now() - 3 * 3_600_000).toISOString().slice(0, 10);

export async function fetchGa4Report(property: string, range: Period): Promise<Ga4Report> {
  // Un período que termina en el futuro (el mes en curso) se corta hoy.
  const until = range.until > today() ? today() : range.until;
  const cut: Period = until === range.until ? range : { ...range, until };
  const prev = previousPeriod(cut);
  const { since } = range;

  // De a 5 informes por pedido (el máximo de batchRunReports).
  const batch = async (requests: object[]) =>
    (await call<{ reports?: ApiReport[] }>(`${DATA_API}/${property}:batchRunReports`, { requests })).reports ?? [];
  const now = (dimensions: string | string[] | null, metrics: string[], limit = 0, extra: object = {}) =>
    report(since, until, dimensions, metrics, limit, extra);

  const [a, b, c, d] = await Promise.all([
    batch([
      now(null, TOTAL_METRICS),
      now("date", ["sessions"]),
      now("sessionDefaultChannelGroup", ROW_METRICS, 20),
      now("sessionSourceMedium", ROW_METRICS, 15),
      // Sin la query: con fbclid y las UTM cada visita era una página distinta.
      now("landingPage", ROW_METRICS, 15),
    ]),
    batch([
      report(prev.since, prev.until, null, TOTAL_METRICS),
      now("deviceCategory", ROW_METRICS, 10),
      now("eventName", ["eventCount", "sessions", "keyEvents"], 100),
      report(prev.since, prev.until, "eventName", ["eventCount"], 200),
      now("hostName", ["sessions"], 20),
    ]),
    batch([
      now("sessionCampaignName", ROW_METRICS, 20),
      now("city", ROW_METRICS, 10),
      now("newVsReturning", ROW_METRICS, 5),
      now(["dayOfWeek", "hour"], ["sessions"], 168),
      now("pagePath", ["screenPageViews", "activeUsers", "userEngagementDuration"], 15),
    ]),
    batch([
      now(["sessionDefaultChannelGroup", "sessionCampaignName", "sessionSourceMedium"], ["sessions"], 100, inList("sessionDefaultChannelGroup", ["Organic Social", "Unassigned"])),
    ]),
  ]);
  const [totals, daily, channels, sources, landings] = a;
  const [previousTotals, devices, events, previousEvents, hosts] = b;
  const [campaigns, cities, visitors, hours, pages] = c;

  const counts = (events?.rows ?? []).map((r) => ({ name: dim(r), count: met(r), sessions: met(r, 1), keyEvents: met(r, 2) }));
  const before = new Map((previousEvents?.rows ?? []).map((r) => [dim(r), met(r)]));
  const contacts = contactEvents(counts);

  // Las sesiones con contacto van aparte: hay que saber antes qué eventos cuentan.
  const only = inList("eventName", contacts.names);
  const by = (dimension: string | null, limit = 0) => now(dimension, ["sessions"], limit, only);
  const [e, f] = contacts.names.length
    ? await Promise.all([
        batch([
          by(null),
          report(prev.since, prev.until, null, ["sessions"], 0, only),
          by("sessionDefaultChannelGroup", 50),
          by("sessionSourceMedium", 250),
          by("landingPage", 250),
        ]),
        batch([by("sessionCampaignName", 250), by("deviceCategory", 10), by("city", 250), by("newVsReturning", 5)]),
      ])
    : [[], []];
  const first = (r: ApiReport | undefined) => (r?.rows?.[0] ? met(r.rows[0]) : 0);

  const old = totalsOf(previousTotals, first(e[1]));
  return {
    current: { since, until },
    previous: { since: prev.since, until: prev.until, label: prev.label },
    totals: totalsOf(totals, first(e[0])),
    previousTotals: old.sessions ? old : null,
    contacts,
    daily: (daily?.rows ?? [])
      .map((r) => ({ date: dim(r).replace(/^(\d{4})(\d{2})(\d{2})$/, "$1-$2-$3"), sessions: met(r) }))
      .sort((x, y) => x.date.localeCompare(y.date)),
    channels: rowsOf(channels, e[2]),
    sources: rowsOf(sources, e[3]),
    landings: rowsOf(landings, e[4]),
    campaigns: rowsOf(campaigns, f[0]),
    devices: rowsOf(devices, f[1]),
    cities: rowsOf(cities, f[2]),
    visitors: rowsOf(visitors, f[3]),
    pages: (pages?.rows ?? []).map((r) => ({ path: dim(r), views: met(r), users: met(r, 1), seconds: met(r, 1) ? met(r, 2) / met(r, 1) : null })),
    hours: (hours?.rows ?? []).map((r) => ({ day: Number(dim(r)), hour: Number(dim(r, 1)), sessions: met(r) })),
    events: counts.map((x) => ({ ...x, previous: before.get(x.name) ?? 0 })),
    formStarts: counts.find((x) => x.name === "form_start")?.sessions ?? 0,
    hosts: (hosts?.rows ?? []).map((r) => ({ key: dim(r), sessions: met(r) })),
    unpaid: (d[0]?.rows ?? []).map((r) => ({ channel: dim(r), campaign: dim(r, 1), source: dim(r, 2), sessions: met(r) })),
  };
}

export const getGa4Report = unstable_cache(fetchGa4Report, ["ga4-report-v2"], { revalidate: TTL, tags: [GA4_TAG] });

// Personas en el sitio en los últimos 30 minutos. Un minuto de caché: es un extra.
export const getGa4Active = unstable_cache(
  async (property: string) => {
    const r = await call<ApiReport>(`${DATA_API}/${property}:runRealtimeReport`, { metrics: [{ name: "activeUsers" }] });
    return r.rows?.[0] ? met(r.rows[0]) : 0;
  },
  ["ga4-active"],
  { revalidate: 60, tags: [GA4_TAG] },
);

// ---------- Para la revisión del contenedor (solapa GTM) ----------

// Los IDs de medición (G-…) de una propiedad.
export async function fetchGa4MeasurementIds(property: string): Promise<string[]> {
  const { dataStreams = [] } = await call<{ dataStreams?: { webStreamData?: { measurementId?: string } }[] }>(`${ADMIN_API}/${property}/dataStreams?pageSize=200`);
  return dataStreams.map((s) => s.webStreamData?.measurementId).filter((id): id is string => !!id);
}
export const getGa4MeasurementIds = unstable_cache(fetchGa4MeasurementIds, ["ga4-streams"], { revalidate: 6 * TTL, tags: [GA4_TAG] });

// Los eventos de los últimos 7 días.
export async function fetchGa4WeekEvents(property: string): Promise<EventCount[]> {
  const r = await call<ApiReport>(`${DATA_API}/${property}:runReport`, report("7daysAgo", "today", "eventName", ["eventCount", "keyEvents"], 100));
  return (r.rows ?? []).map((row) => ({ name: dim(row), count: met(row), keyEvents: met(row, 1) }));
}
export const getGa4WeekEvents = unstable_cache(fetchGa4WeekEvents, ["ga4-week-events"], { revalidate: TTL, tags: [GA4_TAG] });

// A qué propiedad de la cuenta pertenece un ID de medición. Recorre todas: se usa
// solo cuando el del contenedor no coincide con la propiedad vinculada.
export async function findGa4Property(measurementIds: string[]): Promise<Ga4Property | null> {
  const all = await listGa4Properties();
  const ids = await Promise.all(all.map((p) => getGa4MeasurementIds(p.property).catch(() => [] as string[])));
  return all.find((_, i) => ids[i].some((id) => measurementIds.includes(id))) ?? null;
}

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
  "AI Assistant": "Asistentes de IA",
  Unassigned: "Sin asignar",
};
