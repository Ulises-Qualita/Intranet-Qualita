"use client";

import { useEffect, useRef, useState } from "react";
import { ActionButton } from "@/components/actions";
import { Icon } from "@/components/icons";
import { fileSize, shortDate } from "@/lib/format";
import { SKILL_AREAS, type Skill, type SkillContent } from "@/lib/skills-shared";
import { readSkill } from "./actions";
import { SkillMarkdown } from "./skill-markdown";
import { Loading } from "@/components/loader";

// La skill por dentro, para leerla sin descargarla: el SKILL.md como texto y, si es
// un zip, los demás archivos en solapas.

// Separa el encabezado YAML del cuerpo: el nombre y la descripción ya están arriba.
const body = (md: string) => md.replace(/^﻿?---\r?\n[\s\S]*?\r?\n---(\r?\n|$)/, "");

export function SkillViewer({
  skill,
  onUpdate,
  onDelete,
  onClose,
  load = readSkill,
}: {
  skill: Skill;
  onUpdate: () => void;
  onDelete: () => void;
  onClose: () => void;
  load?: typeof readSkill;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<{ files: SkillContent[] } | { error: string } | null>(null);
  const [index, setIndex] = useState(0);
  const [raw, setRaw] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    ref.current?.showModal();
  }, []);
  useEffect(() => {
    let alive = true;
    load(skill.id)
      .then((r) => {
        if (alive) setState(r.ok ? { files: r.files } : { error: r.error });
      })
      .catch(() => {
        if (alive) setState({ error: "No se pudo leer la skill." });
      });
    return () => {
      alive = false;
    };
  }, [skill.id, load]);
  useEffect(() => {
    scroller.current?.scrollTo(0, 0);
  }, [index, raw]);

  const files = state && "files" in state ? state.files : [];
  const file = files[index];
  const isMd = !!file && /\.md$/i.test(file.path);
  const area = SKILL_AREAS.find((a) => a.key === skill.area);

  async function copy() {
    if (!file?.text) return;
    try {
      await navigator.clipboard.writeText(file.text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1400);
    } catch {
      // Sin permiso de portapapeles: no se muestra "Copiado".
    }
  }

  return (
    <dialog
      ref={ref}
      className="modal"
      aria-labelledby="sk-viewer-title"
      onClose={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) ref.current?.close();
      }}
    >
      <div className="modal-card sk-viewer">
        <header>
          <div>
            <h2 id="sk-viewer-title">{skill.name}</h2>
            <small>
              {[area?.name, `v${skill.version}`, skill.author, shortDate(skill.updatedAt.slice(0, 10)), fileSize(skill.size)].filter(Boolean).join(" · ")}
            </small>
          </div>
          <button type="button" className="modal-close" onClick={() => ref.current?.close()} aria-label="Cerrar">
            ×
          </button>
        </header>
        {skill.description && <p className="sk-viewer-desc">{skill.description}</p>}

        <div className="sk-viewer-bar">
          <div className="sk-files" role="tablist" aria-label="Archivos de la skill">
            {files.map((f, i) => (
              <button key={f.path} type="button" role="tab" aria-selected={i === index} className={i === index ? "on" : ""} onClick={() => setIndex(i)}>
                {f.path}
              </button>
            ))}
          </div>
          {file && file.text !== null && (
            <>
              {isMd && (
                <ActionButton icon={raw ? "eye" : "file-text"} onClick={() => setRaw(!raw)}>
                  {raw ? "Vista de lectura" : "Ver original"}
                </ActionButton>
              )}
              <ActionButton icon={copied ? "check" : "copy"} onClick={() => void copy()}>
                {copied ? "Copiado" : "Copiar"}
              </ActionButton>
            </>
          )}
        </div>

        <div ref={scroller} className="sk-viewer-body">
          {!state ? (
            <Loading rows={8}>Abriendo la skill</Loading>
          ) : "error" in state ? (
            <p className="form-error">{state.error}</p>
          ) : !file || file.text === null ? (
            <p className="sk-note">Este archivo no se puede mostrar acá. Viene incluido al descargar la skill.</p>
          ) : isMd && !raw ? (
            <SkillMarkdown text={body(file.text)} />
          ) : (
            <pre className="sk-raw">{file.text}</pre>
          )}
        </div>

        <footer>
          {skill.canEdit && (
            <>
              <ActionButton icon="refresh" onClick={onUpdate}>
                Actualizar
              </ActionButton>
              <ActionButton icon="trash" danger onClick={onDelete}>
                Borrar
              </ActionButton>
            </>
          )}
          <a className="connect-btn" href={`/api/skills/${skill.id}`}>
            <Icon name="download" size={16} strokeWidth={2} />
            Descargar
          </a>
        </footer>
      </div>
    </dialog>
  );
}
