import Link from "next/link";
import { notFound } from "next/navigation";
import { Icon } from "@/components/icons";
import { NoAccess, Pill } from "@/components/ui";
import { getAreaSession } from "@/lib/auth";
import { getBrainMeetings, getBrainStages } from "@/lib/brain-meetings";
import { getBrainSkill } from "@/lib/brain-skills";
import { criterionKey } from "@/lib/brain-skills-shared";
import { BRAIN_AREAS, brainArea } from "@/lib/brains";
import { getClient } from "@/lib/data";
import { getSkills } from "@/lib/skills";
import { LibraryPanel } from "../biblioteca/library-panel";
import { BrainTabs } from "../brain-tabs";
import { BrainKnowledge } from "./brain-knowledge";
import { BrainSkillCard } from "./brain-skill";
import { BrainUploader } from "./brain-uploader";

// Un cerebro de área (Redes, SEO…): lo que sabe, cargar más información, y lo que
// viene (carga automática de reuniones), y la skill descargable del área. Las reuniones ya se guardan
// (lib/brain-meetings.ts), y los documentos y las notas también (fuentes "documento" y "nota").
export default async function BrainAreaPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string; area: string }>;
  searchParams: Promise<{ ver?: string }>;
}) {
  const [{ id, area: key }, { ver }] = await Promise.all([
    params,
    searchParams,
  ]);
  const [session, client] = await Promise.all([
    getAreaSession("clientes"),
    getClient(id),
  ]);
  if (!session) return <NoAccess />;
  const area = brainArea(key);
  if (!client?.internal || !area) notFound();

  const [loaded, skill, library, stages] = await Promise.all([
    getBrainMeetings(area.key),
    getBrainSkill(area.key),
    getSkills(session).catch((e) => {
      console.error("[skills] leer", e);
      return undefined;
    }),
    area.stages ? getBrainStages(area.key) : null,
  ]);
  const skills =
    library?.filter((s) => s.area === area.key) ??
    (library === null ? null : undefined);
  const meetings = loaded ?? [];
  // Archivos todavía no se guardan (brain-uploader.tsx): cuentan 0 reales hasta que se conecten.
  // Reuniones por un lado; documentos y notas, por otro.
  const files = meetings.filter(
    (m) => m.source === "documento" || m.source === "nota",
  ).length;
  const base = `/clientes/${client.slug}/cerebros`;
  const others = BRAIN_AREAS.filter((a) => a.key !== area.key);

  return (
    <section className="view brain-area">
      <nav className="brain-crumbs" aria-label="Cerebros">
        <Link href={base} className="brain-back">
          <Icon name="chevron" size={15} />
          Cerebros
        </Link>
        <div className="brain-switch">
          {others.map((a) => (
            <Link key={a.key} href={`${base}/${a.key}`}>
              {a.name}
            </Link>
          ))}
        </div>
      </nav>

      <header className="brain-hero">
        <span className="brain-hero-ico">
          <Icon name={area.icon} size={26} />
        </span>
        <div>
          <span className="brain-hero-kicker">Cerebro</span>
          <h2>{area.name}</h2>
          <p>{area.description}</p>
          <div className="brain-feeds">
            {area.feeds.map((f) => (
              <span key={f}>{f}</span>
            ))}
          </div>
        </div>
        <dl className="brain-hero-stats">
          <div>
            <dt>Fuentes</dt>
            <dd>{meetings.length}</dd>
          </div>
          <div>
            <dt>Reuniones</dt>
            <dd>{meetings.length - files}</dd>
          </div>
          <div>
            <dt>Archivos y notas</dt>
            <dd>{files}</dd>
          </div>
        </dl>
      </header>

      <BrainTabs
        key={area.key}
        main={{ label: "Cerebro", icon: "sparkles" }}
        count={skills?.length ?? null}
        initial={ver === "biblioteca"}
        library={<LibraryPanel skills={skills} area={area.key} />}
      >
        <BrainSkillCard
          area={area.key}
          areaName={area.name}
          skill={skill ?? null}
          keys={meetings.flatMap((m) => m.insights.learnings.map(criterionKey))}
          missing={skill === undefined}
        />

        <div className="brain-grid">
          <BrainKnowledge
            meetings={meetings}
            area={area.key}
            areaName={area.name}
            stages={stages}
            missing={loaded === null}
          />

          <BrainUploader
            area={area.key}
            areaName={area.name}
            stages={stages ?? []}
          />
        </div>

        <div className="brain-next">
          <div className="card brain-next-card">
            <span className="brain-next-ico">
              <Icon name="play" size={18} />
            </span>
            <div>
              <h3>
                Reuniones automáticas{" "}
                <Pill variant="pendiente">Próximamente</Pill>
              </h3>
              <p>
                Que las reuniones se carguen solas según su nombre o quiénes
                participan. Por ahora se cargan a mano desde “Reunión”.
              </p>
            </div>
          </div>
        </div>
      </BrainTabs>
    </section>
  );
}
