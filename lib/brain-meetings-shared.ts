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

// Importancia de cada criterio para el área (pedido 2026-12-14: ordenarlos por
// importancia). La propone Claude al interpretar y se cambia a mano.
export type Importance = "alta" | "media" | "baja";
export const IMPORTANCE: readonly Importance[] = ["alta", "media", "baja"];
export const IMPORTANCE_LABEL: Record<Importance, string> = {
  alta: "Alta",
  media: "Media",
  baja: "Baja",
};
export const isImportance = (v: unknown): v is Importance =>
  v === "alta" || v === "media" || v === "baja";

// Etapas del proceso de un área (Branding: 4, las tres últimas entregables), en
// orden. Las carga el equipo en el cerebro; los criterios se asignan a mano.
export type BrainStage = { id: string; name: string; deliverable: boolean };
export const MAX_STAGES = 12;

export function parseStages(v: unknown): BrainStage[] {
  return (Array.isArray(v) ? v : [])
    .map((s) => ({
      id: str(s?.id),
      name: str(s?.name).slice(0, 60),
      deliverable: s?.deliverable === true,
    }))
    .filter((s) => s.id && s.name)
    .slice(0, MAX_STAGES);
}

export type MeetingInsights = {
  learnings: Learning[];
  // Una por criterio, en el mismo orden que learnings.
  importance: Importance[];
  // Etapa (id de BrainStage) y lugar dentro de ella, elegidos a mano; null =
  // sin etapa / sin lugar propio. Mismo orden que learnings.
  stage: (string | null)[];
  position: (number | null)[];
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
// Tope del archivo (pedido 2026-12-14: de 20 a 40 MB). El archivo no se sube: el
// texto se saca en el navegador y al server va solo el texto (MAX_TRANSCRIPT).
export const MAX_MEETING_FILE = 40 * 1024 * 1024;
export const MAX_MEETING_FILE_LABEL = "40 MB";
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
  // Cada criterio puede venir como texto (lo guardado), como { text, importance }
  // (lo que devuelve Claude) o como { title, detail } (formato viejo: queda la
  // regla, o el título si no había otra cosa). Sin importancia propia (criterios
  // de antes del 2026-12-14), toma la relevancia de su fuente.
  const saved = Array.isArray(o.importance) ? o.importance : [];
  const stages = Array.isArray(o.stage) ? o.stage : [];
  const positions = Array.isArray(o.position) ? o.position : [];
  const pairs = (Array.isArray(o.learnings) ? o.learnings : [])
    .map((l, i) => {
      const text =
        typeof l === "string"
          ? str(l)
          : str(l?.text) || str(l?.detail) || str(l?.title);
      const own = typeof l === "object" && l ? l.importance : saved[i];
      const stage = str(stages[i]) || null;
      const position = positions[i];
      return {
        text,
        importance: isImportance(own) ? own : rel,
        stage,
        position:
          typeof position === "number" && Number.isFinite(position)
            ? position
            : null,
      };
    })
    .filter((p) => p.text);
  return {
    learnings: pairs.map((p) => p.text),
    importance: pairs.map((p) => p.importance),
    stage: pairs.map((p) => p.stage),
    position: pairs.map((p) => p.position),
    relevance: rel,
    relevanceNote: str(o.relevanceNote),
  };
}
