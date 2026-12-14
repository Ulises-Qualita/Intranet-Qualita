"use client";

import { useRef, useState } from "react";
import { HoopRim, useHoop } from "@/components/hoop";
import { Icon } from "@/components/icons";
import { Busy, Spinner } from "@/components/loader";
import {
  DOCUMENT_ACCEPT,
  MAX_MEETING_FILE,
  MAX_MEETING_FILE_LABEL,
  MIN_TEXT,
  type MeetingDraft,
} from "@/lib/brain-meetings-shared";
import { meetingFileText } from "./extract-text";
import { MeetingLoader } from "./meeting-loader";
import type { BrainStage } from "@/lib/brain-meetings-shared";
import { MeetingReview } from "./meeting-review";

// Carga manual de información a un cerebro: reuniones (meeting-loader.tsx),
// archivos o una nota escrita. Los tres siguen el mismo camino (pedido
// 2026-12-10: "que los archivos y las notas también los analice Claude y genere
// los criterios"): el texto se saca en el navegador, Claude lo interpreta
// (/api/cerebros/interpretar, fuente "documento" o "nota"), queda como borrador
// y se revisa en MeetingReview antes de sumarse al cerebro.
//
// Archivos: se pueden subir varios; van en cola, de a uno (cada uno con su
// revisión), y la lista muestra en qué está cada uno.

type Status =
  | "espera"
  | "leyendo"
  | "interpretando"
  | "revision"
  | "sumado"
  | "descartado"
  | "error";
type Item = { id: number; file: File; status: Status; error?: string };

const STATUS: Record<Exclude<Status, "error">, string> = {
  espera: "En espera",
  leyendo: "Leyendo",
  interpretando: "Claude está interpretando",
  revision: "Para revisar",
  sumado: "Sumado al cerebro",
  descartado: "Descartado",
};

const sizeText = (bytes: number) =>
  bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / 1024 / 1024).toFixed(1).replace(".", ",")} MB`;

let nextId = 1;

async function interpret(
  area: string,
  payload: Record<string, unknown>,
): Promise<MeetingDraft> {
  const res = await fetch("/api/cerebros/interpretar", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ area, ...payload }),
  });
  const body = await res.json().catch(() => null);
  if (!res.ok || !body?.draft)
    throw new Error(body?.error ?? "Claude no pudo interpretar el texto.");
  return body.draft as MeetingDraft;
}

export function BrainUploader({
  area,
  areaName,
  stages,
}: {
  area: string;
  areaName: string;
  stages: BrainStage[];
}) {
  const input = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState(false);
  const [mode, setMode] = useState<"reunion" | "archivos" | "nota">("reunion");
  const [note, setNote] = useState({ title: "", body: "" });
  const [noteBusy, setNoteBusy] = useState(false);
  const [noteError, setNoteError] = useState<string | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [draft, setDraft] = useState<{
    draft: MeetingDraft;
    item: number | null;
  } | null>(null);
  // La cola de archivos: se procesa uno por vez (cada uno termina en su revisión).
  const queue = useRef<Item[]>([]);
  const running = useRef(false);

  const set = (id: number, status: Status, error?: string) =>
    setItems((list) =>
      list.map((i) => (i.id === id ? { ...i, status, error } : i)),
    );

  const next = async () => {
    const item = queue.current.shift();
    if (!item) {
      running.current = false;
      return;
    }
    running.current = true;
    try {
      set(item.id, "leyendo");
      if (item.file.size > MAX_MEETING_FILE)
        throw new Error(`El archivo pasa los ${MAX_MEETING_FILE_LABEL}.`);
      const text = (await meetingFileText(item.file)).trim();
      if (text.length < MIN_TEXT.documento)
        throw new Error(
          "El archivo casi no tiene texto. Si es un PDF escaneado, exportalo de nuevo como .docx o .md.",
        );
      set(item.id, "interpretando");
      const d = await interpret(area, {
        source: "documento",
        text,
        fileName: item.file.name,
      });
      set(item.id, "revision");
      // Sigue con el próximo cuando se cierra la revisión.
      setDraft({ draft: d, item: item.id });
    } catch (e) {
      set(
        item.id,
        "error",
        e instanceof Error ? e.message : "No se pudo leer el archivo.",
      );
      void next();
    }
  };

  const addFiles = (files: FileList | null) => {
    if (!files?.length) return;
    const added = [...files].map((file) => ({
      id: nextId++,
      file,
      status: "espera" as Status,
    }));
    setItems((list) => [...list, ...added]);
    queue.current.push(...added);
    if (!running.current) void next();
  };
  // Aro de básquet: la zona es el tablero y el archivo soltado vuela al aro.
  const hoop = useHoop((files) => addFiles(files));

  const analyzeNote = async () => {
    if (!note.body.trim() || noteBusy) return;
    setNoteBusy(true);
    setNoteError(null);
    try {
      const d = await interpret(area, {
        source: "nota",
        text: note.body,
        title: note.title.trim() || null,
      });
      setDraft({ draft: d, item: null });
    } catch (e) {
      setNoteError(
        e instanceof Error ? e.message : "Claude no pudo interpretar la nota.",
      );
    } finally {
      setNoteBusy(false);
    }
  };

  const closeReview = (saved: boolean) => {
    const item = draft?.item ?? null;
    setDraft(null);
    if (item === null) {
      // Una nota sumada se limpia; descartada, queda para corregirla.
      if (saved) setNote({ title: "", body: "" });
      return;
    }
    set(item, saved ? "sumado" : "descartado");
    void next();
  };

  const busyFiles = items.some(
    (i) => i.status === "leyendo" || i.status === "interpretando",
  );

  return (
    <div className="card brain-upload">
      <div className="brain-upload-head">
        <h3>Cargar información</h3>
        <div className="brain-seg" role="tablist" aria-label="Qué cargar">
          <button
            type="button"
            role="tab"
            aria-selected={mode === "reunion"}
            className={mode === "reunion" ? "on" : ""}
            onClick={() => setMode("reunion")}
          >
            Reunión
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "archivos"}
            className={mode === "archivos" ? "on" : ""}
            onClick={() => setMode("archivos")}
          >
            Archivos
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "nota"}
            className={mode === "nota" ? "on" : ""}
            onClick={() => setMode("nota")}
          >
            Nota
          </button>
        </div>
      </div>

      {mode === "reunion" ? (
        <MeetingLoader area={area} areaName={areaName} stages={stages} />
      ) : mode === "archivos" ? (
        <button
          type="button"
          className={`brain-drop hoop-zone${drag ? " drag" : ""}`}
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
            addFiles(e.dataTransfer.files);
          }}
        >
          <span className="brain-drop-ico">
            {busyFiles ? (
              <Spinner size={18} />
            ) : (
              <Icon name="upload" size={22} />
            )}
          </span>
          <HoopRim hoop={hoop} over={drag} />
          <b>Arrastrá archivos o hacé clic</b>
          <span>
            PDF, Word, Markdown, texto, CSV o PowerPoint. Claude saca los
            criterios de {areaName}.
          </span>
          <input
            ref={input}
            type="file"
            multiple
            accept={DOCUMENT_ACCEPT}
            hidden
            onChange={(e) => {
              addFiles(e.target.files);
              e.target.value = "";
            }}
          />
        </button>
      ) : noteBusy ? (
        <div className="brain-working" role="status">
          <Spinner size={34} brand />
          <div>
            <b>Claude está interpretando la nota</b>
            <span>
              Separa los criterios de {areaName} para que los revises.
            </span>
          </div>
        </div>
      ) : (
        <div className="brain-note">
          <input
            className="input"
            placeholder="Título (opcional)"
            value={note.title}
            maxLength={200}
            onChange={(e) => setNote((n) => ({ ...n, title: e.target.value }))}
          />
          <textarea
            className="input"
            rows={6}
            placeholder={`Criterio, procesos o aprendizajes de ${areaName}`}
            value={note.body}
            onChange={(e) => setNote((n) => ({ ...n, body: e.target.value }))}
          />
          <button
            type="button"
            className="act-btn"
            onClick={analyzeNote}
            disabled={note.body.trim().length < MIN_TEXT.nota}
          >
            {noteBusy ? (
              <Busy>Analizando</Busy>
            ) : (
              <>
                <Icon name="sparkles" size={15} />
                Analizar con Claude
              </>
            )}
          </button>
          {noteError && <p className="form-error">{noteError}</p>}
        </div>
      )}

      {mode === "archivos" && items.length > 0 && (
        <ul className="brain-pending">
          {items.map((p) => (
            <li key={p.id} className={`is-${p.status}`}>
              <Icon name="file" size={16} />
              <span className="brain-pending-name">
                {p.file.name}
                {p.error && (
                  <small className="brain-pending-error">{p.error}</small>
                )}
              </span>
              <span className="brain-pending-size">
                {sizeText(p.file.size)}
              </span>
              {p.status === "leyendo" || p.status === "interpretando" ? (
                <span className="brain-tag">
                  <Busy>{STATUS[p.status]}</Busy>
                </span>
              ) : (
                <span
                  className={`brain-tag${p.status === "sumado" ? " ok" : p.status === "error" ? " bad" : ""}`}
                >
                  {p.status === "error" ? "No se pudo" : STATUS[p.status]}
                </span>
              )}
              {(p.status === "espera" ||
                p.status === "sumado" ||
                p.status === "descartado" ||
                p.status === "error") && (
                <button
                  type="button"
                  className="brain-pending-x"
                  aria-label={`Quitar ${p.file.name} de la lista`}
                  onClick={() => {
                    queue.current = queue.current.filter((x) => x.id !== p.id);
                    setItems((l) => l.filter((x) => x.id !== p.id));
                  }}
                >
                  <Icon name="close" size={14} />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      {draft && (
        <MeetingReview
          draft={draft.draft}
          areaName={areaName}
          stages={stages}
          onClose={closeReview}
        />
      )}
    </div>
  );
}
