// Tipos y lista de usos de IA sin nada de server: los usa también el bento de
// Administración → Gastos, que corre en el navegador (lib/agent/usage.ts importa
// el cliente de Supabase del server y no puede llegar a un componente cliente).

// Tipos de uso, en el orden en que se muestran en /admin. Coincide con el check
// de intranet_agent_usage.kind (docs/sql/2026-09-28-uso-por-tipo.sql).
export const USAGE_KINDS = [
  { kind: "agente", title: "Agente Q", unit: ["consulta", "consultas"], empty: "Todavía nadie usó Agente Q en este período." },
  { kind: "reporte", title: "Reportes", unit: ["reporte", "reportes"], empty: "Todavía no se generaron reportes en este período." },
  {
    kind: "analisis",
    title: "Análisis de campañas",
    unit: ["análisis", "análisis"],
    empty: "Todavía no se generaron análisis de campañas en este período.",
  },
  { kind: "marca", title: "Manuales de marca", unit: ["manual", "manuales"], empty: "Todavía no se leyeron manuales de marca en este período." },
  { kind: "cerebro", title: "Cerebros", unit: ["reunión", "reuniones"], empty: "Todavía no se interpretaron reuniones en este período." },
  {
    kind: "conversaciones",
    title: "Conversaciones",
    unit: ["pregunta", "preguntas"],
    empty: "Todavía no se le preguntó a Claude sobre conversaciones en este período.",
  },
  { kind: "listening", title: "Social Listening", unit: ["análisis", "análisis"], empty: "Todavía no se analizaron consultas en este período." },
  { kind: "esbirro", title: "Esbirrillos", unit: ["pedido", "pedidos"], empty: "Todavía nadie le pidió nada a un esbirro en este período." },
] as const;

export type UsageKind = (typeof USAGE_KINDS)[number]["kind"];

export type KindTotals = { costUsd: number; usos: number };

export type UserTotals = KindTotals & { userId: string };

export type UsageMonth = {
  // YYYY-MM en hora argentina.
  month: string;
  total: KindTotals;
  byKind: Record<UsageKind, KindTotals>;
  // Quién lo usó en cada caso de uso, de más a menos gasto.
  usersByKind: Record<UsageKind, UserTotals[]>;
  // Esbirrillos por robot (clave del esbirro; "" = sin identificar).
  byEsbirro: Record<string, KindTotals>;
};

export type UsageHistory = {
  // Del más viejo al actual, también los meses sin consumo.
  months: UsageMonth[];
  total: KindTotals;
  sinTabla: boolean;
  sinTipo: boolean;
  // Falta docs/sql/2026-12-18-uso-por-esbirro.sql: no se sabe qué esbirro gastó.
  sinEsbirro?: boolean;
};
