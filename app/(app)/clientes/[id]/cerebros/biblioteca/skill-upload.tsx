"use client";

import { useEffect, useRef, useState } from "react";
import { HoopRim, useHoop } from "@/components/hoop";
import { Icon } from "@/components/icons";
import { fileSize } from "@/lib/format";
import {
  SKILLS_BUCKET,
  SKILL_ACCEPT,
  SKILL_AREAS,
  SKILL_DESCRIPTION_MAX,
  SKILL_MAX,
  SKILL_MAX_LABEL,
  type Skill,
  isSkillFile,
} from "@/lib/skills-shared";
import { createClient } from "@/lib/supabase/client";
import { createSkillUpload, skillUploaded } from "./actions";
import { Busy } from "@/components/loader";

// Cargar una skill nueva, o una versión nueva de una que ya está (`skill`).
// `file`: la que se soltó arrastrándola a la lista.
// `locked`: está dentro de un cerebro, el área no se elige.
export type Upload = { area: string; skill?: Skill; file?: File; locked?: boolean };

const validate = (f: File) =>
  !isSkillFile(f.name) ? "Subí un .md, .zip o .skill." : !f.size || f.size > SKILL_MAX ? `El archivo está vacío o pasa los ${SKILL_MAX_LABEL}.` : null;

export function UploadDialog({ area: initial, skill, file: dropped, locked, onClose }: Upload & { onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [area, setArea] = useState(initial);
  const [file, setFile] = useState<File | null>(dropped && validate(dropped) === null ? dropped : null);
  const [description, setDescription] = useState("");
  const [drag, setDrag] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(dropped ? validate(dropped) : null);

  useEffect(() => {
    ref.current?.showModal();
  }, []);
  const close = () => {
    if (!busy) ref.current?.close();
  };

  function pick(next: File | undefined) {
    if (!next) return;
    setError(null);
    const problem = validate(next);
    if (problem) return setError(problem);
    setFile(next);
  }
  // Aro de básquet: la zona es el tablero y el archivo soltado vuela al aro.
  const hoop = useHoop((files) => pick(files[0]));

  async function send(f: File): Promise<string | null> {
    const signed = await createSkillUpload(area, { name: f.name, size: f.size });
    if (!signed.ok) return signed.error;
    const { error: uploadError } = await createClient()
      .storage.from(SKILLS_BUCKET)
      .uploadToSignedUrl(signed.path, signed.token, f, { contentType: f.type || "application/octet-stream" });
    if (uploadError) return "No se pudo subir el archivo.";
    return (await skillUploaded({ id: skill?.id, area, path: signed.path, fileName: f.name, description })).error;
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!file) return setError("Elegí el archivo de la skill.");
    setBusy(true);
    setError(null);
    const failed = await send(file).catch(() => "No se pudo cargar la skill. Probá de nuevo.");
    setBusy(false);
    if (failed) return setError(failed);
    ref.current?.close();
  }

  return (
    <dialog
      ref={ref}
      className="modal"
      aria-labelledby="skill-upload-title"
      onClose={onClose}
      onCancel={(e) => {
        if (busy) e.preventDefault();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div className="modal-card modal-form">
        <div className="modal-head">
          <h2 id="skill-upload-title">{skill ? `Actualizar ${skill.name}` : "Cargar skill"}</h2>
          <button type="button" className="modal-close" onClick={close} aria-label="Cerrar">
            ×
          </button>
        </div>
        <form onSubmit={submit} className="stack-form" noValidate>
          {!skill && !locked && (
            <label>
              Área
              <select value={area} onChange={(e) => setArea(e.target.value)} disabled={busy}>
                {SKILL_AREAS.map((a) => (
                  <option key={a.key} value={a.key}>
                    {a.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <button
            type="button"
            className={`brain-drop hoop-zone${drag ? " drag" : ""}`}
            disabled={busy}
            onClick={() => input.current?.click()}
            onDragOver={(e) => {
              e.preventDefault();
              setDrag(true);
            }}
            onDragLeave={() => setDrag(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDrag(false);
              hoop.shoot(e, e.dataTransfer.files[0]);
              pick(e.dataTransfer.files[0]);
            }}
          >
            <span className="brain-drop-ico">
              <Icon name={file ? "check" : "upload"} size={22} />
            </span>
            <HoopRim hoop={hoop} over={drag} />
            <b>{file ? file.name : "Arrastrá la skill o hacé clic"}</b>
            <span>{file ? fileSize(file.size) : `SKILL.md, .zip o .skill, hasta ${SKILL_MAX_LABEL}`}</span>
          </button>
          <input
            ref={input}
            type="file"
            accept={SKILL_ACCEPT}
            hidden
            onChange={(e) => {
              pick(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
          <label>
            Descripción (opcional)
            <textarea
              rows={3}
              maxLength={SKILL_DESCRIPTION_MAX}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Si la dejás vacía, sale del SKILL.md"
              disabled={busy}
            />
          </label>
          {error && <p className="form-error modal-error">{error}</p>}
          <div className="modal-actions">
            <button type="button" className="btn-secondary" onClick={close} disabled={busy}>
              Cancelar
            </button>
            <button type="submit" className="connect-btn" disabled={busy || !file}>
              {busy ? <Busy>Cargando</Busy> : skill ? "Actualizar" : "Cargar"}
            </button>
          </div>
        </form>
      </div>
    </dialog>
  );
}
