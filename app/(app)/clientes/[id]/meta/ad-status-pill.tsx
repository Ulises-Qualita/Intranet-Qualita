import { Pill } from "@/components/ui";
import { AD_STATUS, type AdStatus } from "@/lib/ad-status";

// Estado actual del anuncio en Meta (activo, pausado, archivado, borrado…).
export function AdStatusPill({ status }: { status: AdStatus }) {
  const { label, pill } = AD_STATUS[status];
  return <Pill variant={pill}>{label}</Pill>;
}
