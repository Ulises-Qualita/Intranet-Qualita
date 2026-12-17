// Google Tag Manager (solapa GTM de Tracking, solo equipo). Solo server.
//
// Lo que está publicado en el contenedor del cliente: etiquetas, activadores y
// variables de la versión en vivo, y los cambios del espacio de trabajo que todavía
// no se publicaron. No hay tráfico (eso es GA4) ni depende del período.
// Misma cuenta de servicio de lib/google.ts actuando como GOOGLE_ANALYTICS_USER,
// scope tagmanager.readonly; la Tag Manager API habilitada en el proyecto de Cloud.
//
// Cada cliente se vincula a un contenedor: provider 'gtm', account_ref =
// 'accounts/111/containers/222'. La API tiene una cuota baja por proyecto: todo se
// guarda (GTM_TAG, que descarta Actualizar) y las listas se piden de a una.
import { unstable_cache } from "next/cache";
import { googleAccessToken, GoogleAuthError, googleConfigured } from "./google";
import { describeTag, type MeasuredTag, type TagParam, triggerCondition } from "./measurement";

const API = "https://tagmanager.googleapis.com/tagmanager/v2";
const SCOPE = "https://www.googleapis.com/auth/tagmanager.readonly";
export const GTM_TAG = "gtm";
const TTL = 3600;

export const gtmConfigured = () => googleConfigured();

export class GtmError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly reason: string | null = null,
  ) {
    super(message);
  }
}

export function gtmErrorMessage(e: unknown): string {
  if (e instanceof GoogleAuthError) {
    if (e.code === "unauthorized_client")
      return "Falta autorizar Tag Manager en la delegación de dominio: en admin.google.com → Seguridad → Controles de API → Delegación de todo el dominio, sumá el scope https://www.googleapis.com/auth/tagmanager.readonly a la cuenta de servicio (sin sacar los que ya tiene).";
    return `Google rechazó la cuenta de servicio: ${e.message}`;
  }
  if (e instanceof GtmError) {
    if (e.reason === "SERVICE_DISABLED" || e.reason === "accessNotConfigured")
      return "La Tag Manager API no está habilitada en el proyecto de Cloud de la cuenta de servicio. Habilitala en console.cloud.google.com → APIs y servicios.";
    if (e.status === 403) return "La cuenta no tiene acceso a ese contenedor de GTM. Revisá que siga compartido con el usuario del estudio.";
    if (e.status === 404) return "GTM no encontró el contenedor. Puede que lo hayan borrado: elegí otro.";
    if (e.status === 429) return "Tag Manager está limitando las consultas. Probá de nuevo en un minuto.";
    return `Tag Manager respondió con un error (${e.status}).`;
  }
  return "No se pudo consultar Tag Manager.";
}

async function call<T>(path: string): Promise<T> {
  const user = process.env.GOOGLE_ANALYTICS_USER?.trim() || null;
  const token = await googleAccessToken(user, SCOPE);
  const res = await fetch(`${API}/${path}`, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    console.error("[gtm]", res.status, path, text.slice(0, 300));
    let reason: string | null = null;
    try {
      const err = JSON.parse(text)?.error;
      reason = err?.details?.find((d: { reason?: string }) => d?.reason)?.reason ?? err?.errors?.[0]?.reason ?? null;
    } catch {}
    throw new GtmError(text.slice(0, 200) || res.statusText, res.status, reason);
  }
  return (await res.json()) as T;
}

// ---------- Contenedores ----------

export type GtmContainer = {
  // "accounts/111/containers/222"
  path: string;
  name: string;
  account: string;
  // GTM-XXXXXXX
  publicId: string;
  // web, server, ios, android, amp
  kind: string;
  domains: string[];
};

export const isGtmPath = (value: string) => /^accounts\/\d+\/containers\/\d+$/.test(value);
export const gtmUrl = (path: string) => `https://tagmanager.google.com/#/container/${path}`;

export async function fetchGtmContainers(): Promise<GtmContainer[]> {
  const { account = [] } = await call<{ account?: { path: string; name: string }[] }>("accounts");
  const out: GtmContainer[] = [];
  // De a una: la cuota de la API es baja.
  for (const a of account) {
    const { container = [] } = await call<{
      container?: { path: string; name: string; publicId: string; usageContext?: string[]; domainName?: string[] }[];
    }>(`${a.path}/containers`);
    for (const c of container)
      out.push({
        path: c.path,
        name: c.name,
        account: a.name,
        publicId: c.publicId,
        kind: c.usageContext?.[0] ?? "web",
        domains: c.domainName ?? [],
      });
  }
  return out.sort((x, y) => x.account.localeCompare(y.account, "es") || x.name.localeCompare(y.name, "es"));
}

export const listGtmContainers = unstable_cache(fetchGtmContainers, ["gtm-containers"], { revalidate: 6 * TTL, tags: [GTM_TAG] });

// ---------- Contenedor ----------

type ApiTag = {
  tagId: string;
  name: string;
  type: string;
  firingTriggerId?: string[];
  blockingTriggerId?: string[];
  paused?: boolean;
  parameter?: TagParam[];
};
type ApiTrigger = { triggerId: string; name: string; type: string } & Parameters<typeof triggerCondition>[0];
type ApiVariable = { variableId: string; name: string; type: string; parameter?: TagParam[] };
type ApiVersion = {
  containerVersionId?: string;
  name?: string;
  description?: string;
  fingerprint?: string;
  tag?: ApiTag[];
  trigger?: ApiTrigger[];
  variable?: ApiVariable[];
  builtInVariable?: { name: string }[];
  client?: { name: string; type: string }[];
};

// Con la plataforma a la que mide, sus IDs y el evento que manda (describeTag).
export type GtmTag = MeasuredTag & { id: string; blocking: string[] };
export type GtmChange = { status: string; kind: string; name: string };

export type GtmReport = {
  // null = el contenedor nunca se publicó.
  live: {
    id: string;
    name: string | null;
    description: string | null;
    // Cuándo se creó esa versión (ISO).
    at: string | null;
  } | null;
  tags: GtmTag[];
  triggers: { id: string; name: string; type: string; condition: string; tags: number }[];
  variables: { name: string; type: string }[];
  builtIns: number;
  clients: { name: string; type: string }[];
  // Cambios del espacio de trabajo sin publicar (null = no se pudieron leer).
  pending: { workspace: string; changes: GtmChange[]; conflicts: number }[] | null;
};

// Activadores integrados: no están en la lista de la versión.
const BUILT_IN_TRIGGERS: Record<string, string> = {
  "2147479553": "Todas las páginas",
  "2147479572": "Inicialización de consentimiento",
  "2147479573": "Inicialización",
};

const fingerprintDate = (f: string | undefined) => {
  const ms = Number(f);
  return Number.isFinite(ms) && ms > 1e12 ? new Date(ms).toISOString() : null;
};

const CHANGE_KINDS = ["tag", "trigger", "variable", "folder", "builtInVariable", "client", "transformation", "zone", "customTemplate"] as const;

export async function fetchGtmReport(path: string): Promise<GtmReport> {
  let version: ApiVersion | null = null;
  try {
    version = await call<ApiVersion>(`${path}/versions:live`);
  } catch (e) {
    // Sin versión publicada la API responde 404.
    if (!(e instanceof GtmError && e.status === 404)) throw e;
  }

  let pending: GtmReport["pending"] = null;
  try {
    const { workspace = [] } = await call<{ workspace?: { path: string; name: string }[] }>(`${path}/workspaces`);
    pending = [];
    for (const ws of workspace) {
      const status = await call<{ workspaceChange?: Record<string, unknown>[]; mergeConflict?: unknown[] }>(`${ws.path}/status`);
      const changes = (status.workspaceChange ?? []).map((c) => {
        const kind = CHANGE_KINDS.find((k) => c[k]) ?? "otro";
        const entity = c[kind] as { name?: string } | undefined;
        return { status: String(c.changeStatus ?? ""), kind, name: entity?.name ?? "" };
      });
      if (changes.length || status.mergeConflict?.length)
        pending.push({ workspace: ws.name, changes, conflicts: status.mergeConflict?.length ?? 0 });
    }
  } catch (e) {
    // Los cambios sin publicar son un extra: sin ellos la solapa sigue.
    console.error("[gtm] workspaces", e);
  }

  const triggerNames = new Map<string, string>(Object.entries(BUILT_IN_TRIGGERS));
  for (const t of version?.trigger ?? []) triggerNames.set(t.triggerId, t.name);
  // Los integrados que no están en la lista (varían entre web y server).
  const name = (id: string) => triggerNames.get(id) ?? (Number(id) >= 2147479000 ? "Activador integrado" : `Activador ${id}`);

  const constants = Object.fromEntries(
    (version?.variable ?? []).filter((v) => v.type === "c").map((v) => [v.name, v.parameter?.find((p) => p.key === "value")?.value ?? ""]),
  );

  const tags: GtmTag[] = (version?.tag ?? [])
    .map((t) => ({
      id: t.tagId,
      name: t.name,
      type: t.type,
      firing: (t.firingTriggerId ?? []).map(name),
      blocking: (t.blockingTriggerId ?? []).map(name),
      paused: !!t.paused,
      ...describeTag(t.type, t.parameter, constants),
    }))
    .sort((a, b) => Number(a.paused) - Number(b.paused) || a.name.localeCompare(b.name, "es"));

  const uses = new Map<string, number>();
  for (const t of version?.tag ?? []) for (const id of t.firingTriggerId ?? []) uses.set(id, (uses.get(id) ?? 0) + 1);

  return {
    live: version
      ? {
          id: version.containerVersionId ?? "",
          name: version.name || null,
          description: version.description || null,
          at: fingerprintDate(version.fingerprint),
        }
      : null,
    tags,
    triggers: (version?.trigger ?? [])
      .map((t) => ({ id: t.triggerId, name: t.name, type: t.type, condition: triggerCondition(t), tags: uses.get(t.triggerId) ?? 0 }))
      .sort((a, b) => a.name.localeCompare(b.name, "es")),
    variables: (version?.variable ?? [])
      .map((v) => ({ name: v.name, type: v.type }))
      .sort((a, b) => a.name.localeCompare(b.name, "es")),
    builtIns: version?.builtInVariable?.length ?? 0,
    clients: (version?.client ?? []).map((c) => ({ name: c.name, type: c.type })),
    pending,
  };
}

export const getGtmReport = unstable_cache(fetchGtmReport, ["gtm-report-v2"], { revalidate: TTL, tags: [GTM_TAG] });

// ---------- Nombres para la pantalla ----------

export const GTM_TAG_TYPES: Record<string, string> = {
  googtag: "Etiqueta de Google",
  gaawc: "GA4: configuración",
  gaawe: "GA4: evento",
  dest_ga: "GA4: destino",
  dest_aw: "Google Ads: destino",
  awct: "Google Ads: conversión",
  sp: "Google Ads: remarketing",
  gclidw: "Vinculador de conversiones",
  awud: "Google Ads: datos del usuario",
  ua: "Universal Analytics",
  html: "HTML personalizado",
  img: "Imagen personalizada",
  flc: "Floodlight: contador",
  fls: "Floodlight: ventas",
  baut: "Bing Ads",
  sgtmgaaw: "GA4 (server)",
  sgtmadsct: "Google Ads (server)",
  sgtmfbcapi: "Meta CAPI (server)",
};

export const GTM_TRIGGER_TYPES: Record<string, string> = {
  pageview: "Vista de página",
  domReady: "DOM listo",
  windowLoaded: "Ventana cargada",
  customEvent: "Evento personalizado",
  click: "Clic: todos los elementos",
  linkClick: "Clic: solo enlaces",
  formSubmission: "Envío de formulario",
  historyChange: "Cambio de historial",
  timer: "Temporizador",
  scrollDepth: "Profundidad de scroll",
  elementVisibility: "Visibilidad de elemento",
  youTubeVideo: "Video de YouTube",
  jsError: "Error de JavaScript",
  init: "Inicialización",
  consentInit: "Inicialización de consentimiento",
  triggerGroup: "Grupo de activadores",
  always: "Siempre (server)",
};

export const GTM_VARIABLE_TYPES: Record<string, string> = {
  v: "Capa de datos",
  jsm: "JavaScript personalizado",
  j: "Variable de JavaScript",
  c: "Constante",
  k: "Cookie",
  u: "URL",
  f: "Referencia",
  e: "Evento personalizado",
  d: "Elemento DOM",
  aev: "Variable de evento automático",
  smm: "Tabla de consulta",
  remm: "Tabla de regex",
  gtes: "Configuración de eventos de Google",
  gtcs: "Configuración de la etiqueta de Google",
  awec: "Datos proporcionados por el usuario",
  cid: "ID del contenedor",
  ed: "Datos del evento (server)",
};

// Las de la galería de plantillas llegan como "cvt_123_45".
export function gtmTypeName(map: Record<string, string>, type: string) {
  if (map[type]) return map[type];
  if (type.startsWith("cvt_")) return "Plantilla de la galería";
  return type;
}

export const GTM_CONTAINER_KINDS: Record<string, string> = { web: "Web", server: "Server", ios: "iOS", android: "Android", amp: "AMP" };
