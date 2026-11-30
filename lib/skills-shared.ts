// Biblioteca de skills: tipos y constantes sin imports de server.
import type { IconName } from "@/components/icons";
import { BRAIN_AREAS } from "./brains";

export const SKILLS_BUCKET = "intranet-skills";
export const SKILL_ACCEPT = ".md,.zip,.skill";
export const SKILL_MAX = 20 * 1024 * 1024;
export const SKILL_MAX_LABEL = "20 MB";
export const SKILL_DESCRIPTION_MAX = 1000;

// Las mismas áreas que los cerebros: una por cerebro.
export const SKILL_AREAS: { key: string; name: string; icon: IconName }[] = [
  ...BRAIN_AREAS.map(({ key, name, icon }) => ({ key, name, icon })),
];

export const isSkillArea = (key: unknown): key is string => SKILL_AREAS.some((a) => a.key === key);
export const isSkillFile = (name: string) => /\.(md|zip|skill)$/i.test(name);

// Un archivo de la skill para leer en pantalla (text null: no se puede mostrar).
export type SkillContent = { path: string; text: string | null };

export type Skill = {
  id: string;
  area: string;
  name: string;
  description: string | null;
  fileName: string;
  size: number;
  version: number;
  author: string | null;
  updatedAt: string;
  // La cargó quien mira, o es admin: la puede actualizar y borrar.
  canEdit: boolean;
};
