"use client";

import { useState } from "react";
import { ActionButton } from "@/components/actions";
import { HoopRim, useHoop } from "@/components/hoop";
import { Icon } from "@/components/icons";
import { fileSize } from "@/lib/format";
import { PLAN_MAX, type PlanFile, type PlanLink, fileError, linkUrl } from "@/lib/it-plan";

// "https://www.figma.com/file/x/" → "figma.com/file/x".
const shortUrl = (url: string) => url.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");

// Links del ticket. `draft` es lo que está escrito sin agregar: vive en el panel para que
// Guardar también lo tome.
export function PlanLinks({
  links,
  draft,
  onDraft,
  onChange,
}: {
  links: PlanLink[];
  draft: string;
  onDraft: (text: string) => void;
  onChange: (links: PlanLink[]) => void;
}) {
  const [error, setError] = useState<string | null>(null);

  function add() {
    const url = linkUrl(draft);
    if (!url) return setError(draft.trim() ? "Ese link no es válido." : "Pegá un link.");
    setError(null);
    if (!links.some((l) => l.url === url)) onChange([...links, { id: crypto.randomUUID(), url }]);
    onDraft("");
  }

  return (
    <fieldset className="it-list">
      <legend>Links</legend>
      {links.map((l) => (
        <div key={l.id}>
          <a className="it-attach" href={l.url} target="_blank" rel="noopener noreferrer" title={l.url}>
            <Icon name="arrow-out" size={16} />
            <span>{shortUrl(l.url)}</span>
          </a>
          <ActionButton icon="trash" danger onClick={() => onChange(links.filter((x) => x.id !== l.id))} title={`Quitar ${shortUrl(l.url)}`}>
            Quitar
          </ActionButton>
        </div>
      ))}
      {links.length < PLAN_MAX.links && (
        <span className="it-add">
          <input
            type="url"
            inputMode="url"
            value={draft}
            maxLength={PLAN_MAX.url}
            onChange={(e) => {
              setError(null);
              onDraft(e.target.value);
            }}
            // Enter agrega el link en lugar de guardar el ticket.
            onKeyDown={(e) => {
              if (e.key !== "Enter") return;
              e.preventDefault();
              add();
            }}
            aria-label="Link para agregar"
            placeholder="Pegá un link"
            autoComplete="off"
          />
          <ActionButton icon="plus" onClick={add}>
            Agregar
          </ActionButton>
        </span>
      )}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
    </fieldset>
  );
}

// Un archivo elegido que se sube recién al guardar el ticket.
export type NewFile = { id: string; file: File };

export function PlanFiles({
  files,
  added,
  disabled,
  onChange,
  onAdded,
}: {
  files: PlanFile[];
  added: NewFile[];
  disabled: boolean;
  onChange: (files: PlanFile[]) => void;
  onAdded: (files: NewFile[]) => void;
}) {
  const [over, setOver] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function take(list: FileList | null) {
    if (disabled || !list?.length) return;
    const room = PLAN_MAX.files - files.length - added.length;
    const picked = [...list];
    const good = picked.filter((f) => !fileError(f)).slice(0, Math.max(0, room));
    const bad = picked.find((f) => fileError(f));
    setError(bad ? `“${bad.name}”: ${fileError(bad)}` : picked.length > room ? `Un ticket puede tener hasta ${PLAN_MAX.files} archivos.` : null);
    if (good.length) onAdded([...added, ...good.map((file) => ({ id: crypto.randomUUID(), file }))]);
  }
  // Aro de básquet: la zona es el tablero y el archivo soltado vuela al aro.
  const hoop = useHoop(take);

  return (
    <fieldset className="it-list">
      <legend>Archivos</legend>
      {files.map((f) => (
        <div key={f.id}>
          <a className="it-attach" href={`/api/it/archivos/${f.id}`} target="_blank" rel="noopener noreferrer" title={f.name}>
            <Icon name="file" size={16} />
            <span>{f.name}</span>
            <small>{fileSize(f.size)}</small>
          </a>
          <ActionButton icon="trash" danger onClick={() => onChange(files.filter((x) => x.id !== f.id))} title={`Quitar ${f.name}`}>
            Quitar
          </ActionButton>
        </div>
      ))}
      {added.map(({ id, file }) => (
        <div key={id}>
          <span className="it-attach">
            <Icon name="upload" size={16} />
            <span>{file.name}</span>
            <small>Se sube al guardar</small>
          </span>
          <ActionButton icon="trash" danger onClick={() => onAdded(added.filter((x) => x.id !== id))} title={`Quitar ${file.name}`}>
            Quitar
          </ActionButton>
        </div>
      ))}
      <label
        className={`file-drop hoop-zone${over ? " over" : ""}${disabled ? " busy" : ""}`}
        onDragOver={(e) => {
          e.preventDefault();
          if (!disabled) setOver(true);
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false);
        }}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          if (disabled) return;
          hoop.shoot(e, e.dataTransfer.files[0]);
          take(e.dataTransfer.files);
        }}
      >
        <input
          type="file"
          multiple
          className="file-drop-input"
          disabled={disabled}
          onChange={(e) => {
            take(e.target.files);
            e.target.value = "";
          }}
        />
        <HoopRim hoop={hoop} over={over} />
        <span className="file-drop-text">
          <b>Arrastrá archivos o hacé clic para elegirlos</b>
          <span>Hasta {PLAN_MAX.fileLabel} cada uno</span>
        </span>
      </label>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
    </fieldset>
  );
}
