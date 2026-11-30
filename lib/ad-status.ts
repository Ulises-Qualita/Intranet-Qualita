// Estado actual de un anuncio de Meta (intranet_meta_creatives.delivery_status).
// Sin imports de server: lo usan el sync y las vistas.

export const AD_STATUS = {
  activo: { label: "Activo", pill: "activo" },
  pausado: { label: "Pausado", pill: "pausado" },
  conjunto_pausado: { label: "Conjunto pausado", pill: "pausado" },
  campana_pausada: { label: "Campaña pausada", pill: "pausado" },
  en_revision: { label: "En revisión", pill: "warm" },
  con_problemas: { label: "Con problemas", pill: "hot" },
  rechazado: { label: "Rechazado", pill: "hot" },
  archivado: { label: "Archivado", pill: "pausado" },
  borrado: { label: "Borrado", pill: "hot" },
} as const;

export type AdStatus = keyof typeof AD_STATUS;

export const isAdStatus = (v: unknown): v is AdStatus => typeof v === "string" && Object.hasOwn(AD_STATUS, v);

// effective_status de la API → estado nuestro.
const FROM_META: Record<string, AdStatus> = {
  ACTIVE: "activo",
  PREAPPROVED: "en_revision",
  PENDING_REVIEW: "en_revision",
  IN_PROCESS: "en_revision",
  ADSET_PAUSED: "conjunto_pausado",
  CAMPAIGN_PAUSED: "campana_pausada",
  WITH_ISSUES: "con_problemas",
  PENDING_BILLING_INFO: "con_problemas",
  DISAPPROVED: "rechazado",
  ARCHIVED: "archivado",
  DELETED: "borrado",
};

export const adStatusFromMeta = (status: string | undefined): AdStatus => FROM_META[status ?? ""] ?? "pausado";

// Varias copias con el mismo nombre: cuenta la que más dice (activa si alguna lo está).
const ORDER: AdStatus[] = [
  "activo",
  "en_revision",
  "con_problemas",
  "rechazado",
  "pausado",
  "conjunto_pausado",
  "campana_pausada",
  "archivado",
  "borrado",
];
export const mainAdStatus = (list: AdStatus[]): AdStatus | null => ORDER.find((s) => list.includes(s)) ?? null;
