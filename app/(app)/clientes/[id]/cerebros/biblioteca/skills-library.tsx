"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { ConfirmDialog } from "@/components/actions";
import { HoopRim, useFilesDragging, useHoop } from "@/components/hoop";
import { Icon } from "@/components/icons";
import { initialsOf } from "@/lib/auth-shared";
import { fileSize, shortDate } from "@/lib/format";
import { SKILL_AREAS, type Skill } from "@/lib/skills-shared";
import { deleteSkill } from "./actions";
import { type Upload, UploadDialog } from "./skill-upload";
import { SkillViewer } from "./skill-viewer";

// Biblioteca de skills de un cerebro (solapa Biblioteca de cada área): encabezado con
// la carga, buscador (atajo "/") con orden, y las skills en tarjetas. Tocar una la
// abre para leerla; soltar un archivo en cualquier parte de la tarjeta la carga.

const plain = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const kind = (fileName: string) => (fileName.match(/\.(md|zip|skill)$/i)?.[1] ?? "md").toUpperCase();

type Sort = "recent" | "name";

// Resalta lo buscado (sin distinguir acentos ni mayúsculas).
function Mark({ text, term }: { text: string; term: string }) {
  if (!term) return text;
  const at = plain(text).indexOf(term);
  if (at < 0) return text;
  return (
    <>
      {text.slice(0, at)}
      <mark>{text.slice(at, at + term.length)}</mark>
      {text.slice(at + term.length)}
    </>
  );
}

export function SkillsLibrary({ skills, area: areaKey }: { skills: Skill[]; area: string }) {
  const area = SKILL_AREAS.find((a) => a.key === areaKey) ?? SKILL_AREAS[0];
  const [term, setTerm] = useState("");
  const [sort, setSort] = useState<Sort>("recent");
  const [viewing, setViewing] = useState<Skill | null>(null);
  const [upload, setUpload] = useState<Upload | null>(null);
  const [deleting, setDeleting] = useState<Skill | null>(null);
  const [drag, setDrag] = useState(false);
  // Con un archivo arrastrándose por la pantalla aparece el aro, para tirar desde cualquier lado.
  const filesDragging = useFilesDragging();
  const searchRef = useRef<HTMLInputElement>(null);

  // "/" enfoca el buscador, como en GitHub o Notion (salvo escribiendo en otro campo).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t?.closest("input, textarea, select, [contenteditable=true], dialog[open]")) return;
      e.preventDefault();
      searchRef.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const search = plain(term.trim());
  const list = skills
    .filter((s) => !search || plain(`${s.name} ${s.description ?? ""} ${s.author ?? ""}`).includes(search))
    .sort((a, b) => (sort === "name" ? a.name.localeCompare(b.name, "es") : b.updatedAt.localeCompare(a.updatedAt)));
  const add = (file?: File) => setUpload({ area: area.key, file, locked: true });
  // Aro de básquet: el cartel es el tablero y lo soltado vuela al aro.
  const hoop = useHoop((files) => add(files[0]));

  let content: ReactNode;
  if (skills.length === 0) {
    content = (
      <button type="button" className="sk-empty" onClick={() => add()}>
        <span className="sk-empty-ico">
          <Icon name="graduation" size={24} />
        </span>
        <b>Todavía no hay skills de {area.name}</b>
        <span>Sumá las skills que usa el equipo para que cualquiera las lea o las instale en Claude.</span>
        <ol className="sk-steps">
          <li>
            <i>1</i>Armá la skill en Claude o a mano
          </li>
          <li>
            <i>2</i>Exportala como .md, .zip o .skill
          </li>
          <li>
            <i>3</i>Arrastrala acá o hacé clic
          </li>
        </ol>
      </button>
    );
  } else if (list.length === 0) {
    content = (
      <div className="sk-blank">
        <Icon name="search" size={22} />
        <b>Ninguna skill coincide con “{term.trim()}”</b>
        <button type="button" className="btn-secondary" onClick={() => setTerm("")}>
          Limpiar búsqueda
        </button>
      </div>
    );
  } else {
    content = (
      <ul className="sk-grid">
        {list.map((s) => (
          <li key={s.id} className="sk-card">
            <button type="button" className="sk-card-open" onClick={() => setViewing(s)} aria-label={`Abrir ${s.name}`} />
            <div className="sk-card-top">
              <span className="sk-ico">
                <Icon name={area.icon} size={18} />
              </span>
              <span className="sk-tags">
                <span className="sk-tag">{kind(s.fileName)}</span>
                {s.version > 1 && <span className="sk-tag">v{s.version}</span>}
              </span>
            </div>
            <b className="sk-card-name">
              <Mark text={s.name} term={search} />
            </b>
            <p className={`sk-card-desc${s.description ? "" : " none"}`}>
              {s.description ? <Mark text={s.description} term={search} /> : "Sin descripción"}
            </p>
            <div className="sk-card-foot">
              <span className="sk-by">
                {s.author && (
                  <span className="sk-avatar" aria-hidden>
                    {initialsOf(s.author)}
                  </span>
                )}
                <span>
                  {s.author && (
                    <b>
                      <Mark text={s.author} term={search} />
                    </b>
                  )}
                  <small>
                    {shortDate(s.updatedAt.slice(0, 10))} · {fileSize(s.size)}
                  </small>
                </span>
              </span>
              <span className="sk-card-acts">
                {s.canEdit && (
                  <button type="button" className="act-btn icon-only danger" onClick={() => setDeleting(s)} aria-label={`Borrar ${s.name}`} title="Borrar">
                    <Icon name="trash" size={15} strokeWidth={2} />
                  </button>
                )}
                <a className="act-btn" href={`/api/skills/${s.id}`} aria-label={`Descargar ${s.name}`}>
                  <Icon name="download" size={15} strokeWidth={2} />
                  Descargar
                </a>
              </span>
            </div>
          </li>
        ))}
      </ul>
    );
  }

  return (
    <div
      className="card sk"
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
        hoop.shoot(e, e.dataTransfer.files[0]);
        add(e.dataTransfer.files[0]);
      }}
    >
      <header className="sk-top">
        <div>
          <h2>Biblioteca de {area.name}</h2>
          <p>
            {skills.length === 0
              ? "Las skills sueltas que usa el equipo en esta área."
              : `${skills.length} ${skills.length === 1 ? "skill" : "skills"} del equipo · arrastrá un archivo para sumar otra`}
          </p>
        </div>
        <button type="button" className="connect-btn" onClick={() => add()}>
          <Icon name="plus" size={16} strokeWidth={2.2} />
          Cargar skill
        </button>
      </header>

      {skills.length > 0 && (
        <div className="sk-tools">
          <label className="sk-search">
            <Icon name="search" size={16} />
            <input
              ref={searchRef}
              value={term}
              onChange={(e) => setTerm(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  setTerm("");
                  e.currentTarget.blur();
                }
              }}
              placeholder="Buscar por nombre, descripción o autor"
              aria-label="Buscar una skill"
            />
            {term ? (
              <button type="button" onClick={() => setTerm("")} aria-label="Limpiar búsqueda">
                <Icon name="close" size={13} strokeWidth={2.2} />
              </button>
            ) : (
              <kbd aria-hidden>/</kbd>
            )}
          </label>
          <div className="sk-sort" role="group" aria-label="Ordenar">
            <button type="button" className={sort === "recent" ? "on" : ""} aria-pressed={sort === "recent"} onClick={() => setSort("recent")}>
              <Icon name="clock" size={14} />
              Recientes
            </button>
            <button type="button" className={sort === "name" ? "on" : ""} aria-pressed={sort === "name"} onClick={() => setSort("name")}>
              <Icon name="list" size={14} />
              A–Z
            </button>
          </div>
        </div>
      )}

      {content}

      {(drag || filesDragging || hoop.shot) && (
        <div className={`sk-dropping${drag || filesDragging ? "" : " leaving"}`} aria-hidden>
          <div className="hoop-zone">
            <Icon name="upload" size={24} />
            <b>Soltá para sumarla a {area.name}</b>
            <span>.md, .zip o .skill</span>
            <HoopRim hoop={hoop} over={drag || filesDragging} />
          </div>
        </div>
      )}

      {viewing && (
        <SkillViewer
          skill={viewing}
          onUpdate={() => {
            setUpload({ area: viewing.area, skill: viewing, locked: true });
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
