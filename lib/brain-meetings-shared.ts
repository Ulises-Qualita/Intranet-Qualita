// Reuniones de los cerebros de área: tipos y límites que comparten el server y
// la pantalla. Sin imports de server.

// Fuentes de un cerebro. Las cuatro primeras son reuniones; "documento" (un
// archivo que no es una reunión: brief, manual, guía…) y "nota" (texto escrito
// por el equipo) se suman a pedido (2026-12-10: "que los archivos y las notas
// también los analice Claude y genere los criterios").
export type MeetingSource =
  "calendario" | "archivo" | "texto" | "notion" | "documento" | "nota";

// Qué es la fuente, para el texto que lee Claude y lo que dice la pantalla.
export type SourceKind = "reunion" | "documento" | "nota";
export const sourceKind = (source: MeetingSource): SourceKind =>
  source === "documento" ? "documento" : source === "nota" ? "nota" : "reunion";
export const KIND_LABEL: Record<SourceKind, { one: string; the: string }> = {
  reunion: { one: "Reunión", the: "la reunión" },
  documento: { one: "Documento", the: "el documento" },
  nota: { one: "Nota", the: "la nota" },
};

// Lo que Claude saca de una reunión para el cerebro de un área: solo los
// criterios y aprendizajes de esa área (pedido del usuario).
// Un criterio es un solo texto: la regla en una o dos oraciones, con el porqué
// (pedido 2026-12-10: "sin título, los criterios son solo 1 texto").
export type Learning = string;

export type MeetingInsights = {
  learnings: Learning[];
  // Cuánto aporta al criterio del área (una reunión puede tocarla de costado).
  relevance: "alta" | "media" | "baja";
  relevanceNote: string;
};

export type BrainMeeting = {
  id: string;
  area: string;
  source: MeetingSource;
  title: string;
  metOn: string | null;
  participants: string[];
  fileName: string | null;
  insights: MeetingInsights;
  createdAt: string;
};

// Borrador recién interpretado, para revisar antes de guardar.
export type MeetingDraft = BrainMeeting & { words: number };

// Una reunión del calendario propio con documentos de Meet (transcripción o
// notas de Gemini) adjuntos.
export type CalendarDoc = {
  id: string;
  title: string;
  kind: "transcripcion" | "gemini" | "documento";
};
export type RecordedMeeting = {
  key: string;
  title: string;
  start: string;
  attendees: string[];
  docs: CalendarDoc[];
  // Ya cargada en esta área (comparte algún documento con una guardada).
  loaded: boolean;
};

// Una reunión de la database de Reuniones de Notion (notas de reunión de Notion
// AI: resumen, notas y transcripción dentro de la página).
export type NotionMeeting = {
  id: string;
  title: string;
  // YYYY-MM-DD o fecha con hora; null si la página no la tiene.
  date: string | null;
  participants: string[];
  category: string | null;
  loaded: boolean;
};

// Las partes de la página (se manda la transcripción; sin ella, el resto).
export type NotionPartKey = "resumen" | "notas" | "transcripcion" | "pagina";
export const NOTION_PART_KEYS: NotionPartKey[] = [
  "resumen",
  "notas",
  "transcripcion",
  "pagina",
];
export const NOTION_PART_LABEL: Record<NotionPartKey, string> = {
  resumen: "Resumen",
  notas: "Notas",
  transcripcion: "Transcripción",
  pagina: "Texto de la página",
};

// drive_ids guarda también las páginas de Notion, con este prefijo, para marcar
// las "Ya cargadas" sin otra columna.
export const notionRef = (pageId: string) =>
  `notion:${pageId.replace(/-/g, "").toLowerCase()}`;

// Archivos que se pueden subir: el texto se saca en el navegador.
export const MEETING_ACCEPT = ".md,.txt,.vtt,.srt,.docx,.pdf";
export const MAX_MEETING_FILE = 20 * 1024 * 1024;
// Tope del texto que se manda a Claude y se guarda (~100k tokens): una reunión
// de varias horas entra de sobra.
export const MAX_TRANSCRIPT = 400_000;
export const MIN_TRANSCRIPT = 200;
// Una nota puede ser un solo criterio; un documento, una página corta.
export const MIN_TEXT: Record<SourceKind, number> = {
  reunion: MIN_TRANSCRIPT,
  documento: 80,
  nota: 20,
};
// Archivos de "Cargar información → Archivos" (el .doc viejo de Word no se puede
// leer en el navegador).
export const DOCUMENT_ACCEPT = ".pdf,.md,.txt,.docx,.csv,.pptx";

export const SOURCE_LABEL: Record<MeetingSource, string> = {
  calendario: "Meet",
  archivo: "Archivo",
  texto: "Texto pegado",
  notion: "Notion",
  documento: "Documento",
  nota: "Nota",
};

export const RELEVANCE_LABEL: Record<MeetingInsights["relevance"], string> = {
  alta: "Muy relacionada",
  media: "Relacionada en parte",
  baja: "Poco relacionada",
};

const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");

// Lo guardado (o lo que devuelve Claude) se vuelve a validar al leerlo.
export function parseInsights(v: unknown): MeetingInsights {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const rel =
    o.relevance === "alta" || o.relevance === "media" || o.relevance === "baja"
      ? o.relevance
      : "media";
  return {
    learnings: (Array.isArray(o.learnings) ? o.learnings : [])
      // Hubo un tiempo en que cada criterio era { title, detail }: queda la regla
      // (detail, que ya era autocontenida) o el título si no había otra cosa.
      .map((l) =>
        typeof l === "string" ? str(l) : str(l?.detail) || str(l?.title),
      )
      .filter(Boolean),
    relevance: rel,
    relevanceNote: str(o.relevanceNote),
  };
}
