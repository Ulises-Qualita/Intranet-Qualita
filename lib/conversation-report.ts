// Informe del análisis de conversaciones con Claude (solapa Conversaciones).
// Client-safe: tipos y etiquetas que usan el server (lib/conversation-analysis.ts)
// y la pantalla.
import type { ConversationFilters } from "./conversation-filters";

export const PATTERN_CATEGORIES = [
  { id: "objecion", label: "Objeción" },
  { id: "pregunta", label: "Pregunta frecuente" },
  { id: "perdida", label: "Motivo de pérdida" },
  { id: "atencion", label: "Atención" },
  { id: "oportunidad", label: "Oportunidad" },
  { id: "otro", label: "Otro" },
] as const;

export type PatternCategory = (typeof PATTERN_CATEGORIES)[number]["id"];

export const categoryLabel = (id: string) => PATTERN_CATEGORIES.find((c) => c.id === id)?.label ?? "Otro";

// Una cita de una conversación. `key` es la de la lista (id del lead o
// "talk:<id>"); `name`, el nombre del lead al guardar el informe.
export type ConversationQuote = { key: string; name: string; quote: string };

export type ConversationPattern = {
  title: string;
  category: PatternCategory;
  description: string;
  // En cuántas de las conversaciones analizadas aparece, y cuáles (claves de la lista).
  count: number;
  keys: string[];
  examples: ConversationQuote[];
  recommendation: string;
};

// Un reparto de las conversaciones que pidió el foco o el criterio (p. ej. por
// canal de origen). Cada conversación cuenta en un solo segmento; la cuenta sale
// de las claves, no la estima Claude.
export type ConversationSegment = { label: string; count: number; keys: string[] };
export type ConversationBreakdown = { title: string; segments: ConversationSegment[] };

// Por dónde llegan (lib/conversation-channels.ts), calculado por el código. Las
// conversaciones de etapas excluidas (equipo interno, proveedores) van aparte.
export type ChannelStat = { id: string; label: string; count: number; waiting: number; keys: string[] };
export type ChannelReport = { channels: ChannelStat[]; excluded: { count: number; keys: string[]; stages: string[] } };

export const IMPACTS = ["alto", "medio", "bajo"] as const;
export type Impact = (typeof IMPACTS)[number];

// Cifras por responsable, calculadas en el server (no por Claude).
export type OwnerStat = {
  owner: string;
  conversations: number;
  waiting: number;
  // El patrón que más aparece en sus conversaciones.
  top: { title: string; count: number } | null;
};

export type ConversationReport = {
  // Informes desde 2026-12-10 (tablero): una oración. Los anteriores, un párrafo.
  summary: string;
  // Los 3 o 4 puntos clave, cortos. Ausente en los primeros informes.
  highlights?: string[];
  channels?: ChannelReport;
  breakdowns?: ConversationBreakdown[];
  patterns: ConversationPattern[];
  // Diferencias de atención entre responsables (sucursales, vendedores).
  owners: { owner: string; observation: string }[];
  ownerStats?: OwnerStat[];
  // En qué etapa están hoy las conversaciones leídas, y cuántas esperan respuesta.
  stages?: { stage: string; count: number }[];
  waiting?: number;
  recommendations: { title: string; action: string; reason: string; impact?: Impact }[];
  // Límites de la lectura (pocas conversaciones, mensajes de audio sin texto…).
  caveats: string;
};

export type ConversationAnalysis = {
  id: string;
  since: string;
  until: string;
  periodLabel: string;
  filters: ConversationFilters;
  focus: string;
  criterion: string;
  conversations: number;
  analyzed: number;
  messages: number;
  result: ConversationReport;
  model: string | null;
  createdBy: string | null;
  createdAt: string;
};

// Para la lista de análisis anteriores, sin el informe.
export type ConversationAnalysisSummary = Omit<ConversationAnalysis, "result" | "criterion"> & {
  // Nombre de quien lo corrió (lo agrega la página con getTeam).
  author?: string | null;
};
