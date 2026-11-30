"use client";

import { useState } from "react";
import { ConfirmDialog } from "@/components/actions";
import { Icon } from "@/components/icons";
import { shortDate } from "@/lib/format";
import { SKILL_AREAS, type Skill } from "@/lib/skills-shared";
import { deleteSkill } from "./actions";
import { type Upload, UploadDialog } from "./skill-upload";
import { SkillViewer } from "./skill-viewer";

// Biblioteca de skills (solapa Biblioteca de Cerebros y de cada cerebro; con `only`,
// solo las de esa área y sin el menú de áreas): las áreas a la izquierda y la lista a la derecha. Tocar una
// skill la abre para leerla; soltar un archivo sobre la lista la carga en esa área.

const plain = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

export function SkillsLibrary({ skills, only }: { skills: Skill[]; only?: string }) {
  const [area, setArea] = useState<string | null>(only ?? null);
  const [term, setTerm] = useState("");
  const [viewing, setViewing] = useState<Skill | null>(null);
  const [upload, setUpload] = useState<Upload | null>(null);
  const [deleting, setDeleting] = useState<Skill | null>(null);
  const [drag, setDrag] = useState(false);

  const search = plain(term.trim());
  const found = skills.filter((s) => !search || plain(`${s.name} ${s.description ?? ""} ${s.author ?? ""}`).includes(search));
  const current = SKILL_AREAS.find((a) => a.key === area);
  const groups = SKILL_AREAS.filter((a) => !area || a.key === area)
    .map((a) => ({ ...a, list: found.filter((s) => s.area === a.key) }))
    .filter((g) => g.list.length);
  const add = (file?: File) => setUpload({ area: area ?? SKILL_AREAS[0].key, file, locked: !!only });

  return (
    <div className={`sk${only ? " one" : ""}`}>
      {!only && <nav className="sk-nav" aria-label="Áreas">
        <button type="button" className={area ? "" : "on"} aria-pressed={!area} onClick={() => setArea(null)}>
          <Icon name="list" size={17} />
          <b>Todas</b>
          <span>{found.length}</span>
        </button>
        {SKILL_AREAS.map((a) => {
          const n = found.filter((s) => s.area === a.key).length;
          return (
            <button
              key={a.key}
              type="button"
              className={`${area === a.key ? "on" : ""}${n ? "" : " none"}`}
              aria-pressed={area === a.key}
              onClick={() => setArea(a.key)}
            >
              <Icon name={a.icon} size={17} />
              <b>{a.name}</b>
              <span>{n}</span>
            </button>
          );
        })}
      </nav>}

      <div
        className="card sk-main"
        onDragOver={(e) => {
          if (!e.dataTransfer.types.includes("Files")) return;
          e.preventDefault();
          setDrag(true);
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDrag(false);
        }}
        onDrop={(e) => {
          if (!e.dataTransfer.files.length) return;
          e.preventDefault();
          setDrag(false);
          add(e.dataTransfer.files[0]);
        }}
      >
        <div className="sk-head">
          <label className="sk-search">
            <Icon name="search" size={16} />
            <input
              value={term}
              onChange={(e) => setTerm(e.target.value)}
              placeholder={current ? `Buscar en ${current.name}` : "Buscar una skill"}
              aria-label="Buscar una skill"
            />
            {term && (
              <button type="button" onClick={() => setTerm("")} aria-label="Limpiar búsqueda">
                <Icon name="close" size={13} strokeWidth={2.2} />
              </button>
            )}
          </label>
          <button type="button" className="connect-btn" onClick={() => add()}>
            <Icon name="plus" size={16} strokeWidth={2.2} />
            Cargar skill
          </button>
        </div>

        {groups.map((g) => (
          <section key={g.key} aria-label={g.name}>
            {!area && <h3 className="sk-group">{g.name}</h3>}
            <ul className="sk-list">
              {g.list.map((s) => (
                <li key={s.id}>
                  <button type="button" className="sk-row" onClick={() => setViewing(s)}>
                    <span className="sk-ico">
                      <Icon name={g.icon} size={17} />
                    </span>
                    <span className="sk-text">
                      <b>
                        {s.name}
                        {s.version > 1 && <em>v{s.version}</em>}
                      </b>
                      <span>{s.description ?? "Sin descripción"}</span>
                    </span>
                    <span className="sk-meta">
                      {s.author && <span>{s.author}</span>}
                      <span>{shortDate(s.updatedAt.slice(0, 10))}</span>
                    </span>
                  </button>
                  {s.canEdit && (
                    <button type="button" className="act-btn icon-only danger" onClick={() => setDeleting(s)} aria-label={`Borrar ${s.name}`} title="Borrar">
                      <Icon name="trash" size={15} strokeWidth={2} />
                    </button>
                  )}
                  <a className="act-btn icon-only" href={`/api/skills/${s.id}`} aria-label={`Descargar ${s.name}`} title="Descargar">
                    <Icon name="download" size={15} strokeWidth={2} />
                  </a>
                </li>
              ))}
            </ul>
          </section>
        ))}

        {groups.length === 0 &&
          (search ? (
            <div className="sk-blank">
              <b>Ninguna skill coincide con “{term.trim()}”</b>
              {!only && area && found.length > 0 && (
                <button type="button" className="btn-secondary" onClick={() => setArea(null)}>
                  Ver en todas las áreas ({found.length})
                </button>
              )}
            </div>
          ) : (
            <button type="button" className="sk-blank drop" onClick={() => add()}>
              <span className="brain-drop-ico">
                <Icon name="upload" size={22} />
              </span>
              <b>{current ? `Todavía no hay skills de ${current.name}` : "Todavía no hay skills"}</b>
              <span>Arrastrá un .md, .zip o .skill acá, o hacé clic para cargarlo</span>
            </button>
          ))}
        {drag && (
          <div className="sk-dropping" aria-hidden>
            <Icon name="upload" size={22} />
            <b>Soltá para cargarla en {current?.name ?? SKILL_AREAS[0].name}</b>
          </div>
        )}
      </div>

      {viewing && (
        <SkillViewer
          skill={viewing}
          onUpdate={() => {
            setUpload({ area: viewing.area, skill: viewing });
            setViewing(null);
          }}
          onDelete={() => {
            setDeleting(viewing);
            setViewing(null);
          }}
          onClose={() => setViewing(null)}
        />
      )}
      {upload && <UploadDialog {...upload} onClose={() => setUpload(null)} />}
      {deleting && (
        <ConfirmDialog
          title={`¿Borrar "${deleting.name}"?`}
          confirmLabel="Sí, borrar skill"
          onConfirm={() => deleteSkill(deleting.id)}
          onClose={() => setDeleting(null)}
        >
          El equipo deja de poder descargarla. <b>No se puede deshacer.</b>
        </ConfirmDialog>
      )}
    </div>
  );
}
