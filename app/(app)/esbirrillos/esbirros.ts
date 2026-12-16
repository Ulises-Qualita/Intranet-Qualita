import { BRAIN_AREAS } from "@/lib/brains";

// Un esbirro por Cerebro (lib/brains.ts): nombre de especialista, apodo y color
// del robot (lo que lleva de su área está en robot.tsx), y lo que va a poder hacer (sugerencias del chat).
type Look = { nick: string; color: string };

const LOOK: Record<string, Look> = {
  seo: { nick: "Seoby", color: "#7B4DFF" },
  web: { nick: "Webo", color: "#E0459B" },
  pauta: { nick: "Pautín", color: "#FF8A3D" },
  redes: { nick: "Redi", color: "#FE6F61" },
  branding: { nick: "Brandy", color: "#B50CC5" },
  estrategia: { nick: "Estratego", color: "#4A4FA3" },
  tracking: { nick: "Track", color: "#13A88A" },
};

// El nombre del área no siempre sirve tal cual ("Especialista WEB", como lo pidió el usuario).
const AGENT_NAME: Record<string, string> = { web: "WEB", redes: "Redes" };

// Tareas de ejemplo ("Puede ayudarte por ejemplo con" y sugerencias del chat).
// POR AHORA SON FICTICIAS (pedido 2026-12-15): cuando los esbirros tengan lógica,
// acá van solo tareas que de verdad puedan hacer (las de sus tools o skills).
const DOES: Record<string, string[]> = {
  redes: [
    "Proponer un calendario de contenido",
    "Revisar el rendimiento de una cuenta",
    "Sugerir ideas de formatos y tendencias",
  ],
  seo: [
    "Auditar el SEO del sitio",
    "Armar una estrategia de palabras clave",
    "Revisar las búsquedas en Search Console",
  ],
  web: [
    "Hacer un cambio en el WordPress",
    "Revisar la velocidad y la medición del sitio",
    "Proponer mejoras en una landing",
  ],
  pauta: [
    "Revisar las campañas de Meta y Google Ads",
    "Proponer una estructura de campaña",
    "Detectar los anuncios con mejor CPL",
  ],
  branding: [
    "Revisar una pieza contra el manual de marca",
    "Ordenar las etapas del proceso de marca",
    "Proponer una paleta y tipografías",
  ],
  estrategia: [
    "Armar un diagnóstico",
    "Preparar una propuesta",
    "Definir objetivos y KPIs del trimestre",
  ],
  tracking: [
    "Auditar los eventos y píxeles del sitio",
    "Armar la nomenclatura de UTM",
    "Revisar que las conversiones lleguen al CRM",
  ],
};

const FALLBACK: Look = { nick: "Esbirro", color: "#B50CC5" };

export const ESBIRROS = BRAIN_AREAS.map((a) => ({
  key: a.key,
  area: a.name,
  description: a.description,
  agent: `Especialista ${AGENT_NAME[a.key] ?? a.name}`,
  does: DOES[a.key] ?? [],
  ...(LOOK[a.key] ?? FALLBACK),
}));

export type Esbirro = (typeof ESBIRROS)[number];
