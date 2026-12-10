// Filtros de la solapa Conversaciones. Client-safe: los usa la lista (en el
// navegador) y el análisis (en el server), así "analizar lo filtrado" toma
// exactamente las conversaciones que se ven.
import type { Conversation } from "./crm-conversations";

export type ConversationFilters = {
  // Responsable del lead, tal cual ("" o ausente = todos).
  owner?: string;
  // Texto buscado en el nombre del lead, su id o su etapa.
  query?: string;
  // Solo las que esperan respuesta (el último mensaje es del cliente).
  waiting?: boolean;
};

const normalize = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .trim();

export const hasFilters = (f: ConversationFilters) => !!(f.owner || f.query?.trim() || f.waiting);

export function filterConversations(list: Conversation[], f: ConversationFilters) {
  const q = normalize(f.query ?? "");
  return list.filter(
    (c) =>
      (!f.owner || c.owner === f.owner) &&
      (!f.waiting || c.waiting) &&
      (!q || normalize(`${c.name} ${c.leadId ?? ""} ${c.stage ?? ""}`).includes(q)),
  );
}

// Para mostrar qué se analizó: "Responsable: Arteplac Lomas · Esperando".
export function filtersLabel(f: ConversationFilters) {
  return [f.owner && `Responsable: ${f.owner}`, f.query?.trim() && `Búsqueda: "${f.query.trim()}"`, f.waiting && "Esperando respuesta"]
    .filter(Boolean)
    .join(" · ");
}

// Lo que llega del navegador, validado.
export function readFilters(raw: unknown): ConversationFilters {
  const v = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return {
    owner: typeof v.owner === "string" && v.owner ? v.owner.slice(0, 200) : undefined,
    query: typeof v.query === "string" && v.query.trim() ? v.query.trim().slice(0, 200) : undefined,
    waiting: v.waiting === true || undefined,
  };
}
