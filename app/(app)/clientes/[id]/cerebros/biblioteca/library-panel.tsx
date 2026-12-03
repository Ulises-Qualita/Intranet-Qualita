import { Card, EmptyState } from "@/components/ui";
import type { Skill } from "@/lib/skills-shared";
import { SkillsLibrary } from "./skills-library";

// La biblioteca, o por qué no se puede mostrar (null: falta la tabla; undefined: error).
export function LibraryPanel({ skills, area }: { skills: Skill[] | null | undefined; area: string }) {
  if (skills) return <SkillsLibrary skills={skills} area={area} />;
  return (
    <Card title="Biblioteca">
      {skills === null ? (
        <EmptyState label="Falta la base">
          Para cargar skills hay que correr <b>docs/sql/2026-11-30-skills.sql</b> en Supabase.
        </EmptyState>
      ) : (
        <EmptyState label="Sin datos">No se pudo leer la biblioteca. Recargá la página.</EmptyState>
      )}
    </Card>
  );
}
