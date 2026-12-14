"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { HoopRim, useFilesDragging, useHoop } from "@/components/hoop";
import { Icon } from "@/components/icons";
import { Busy } from "@/components/loader";
import { createDriveFolder, createDriveFolders, createDriveUpload } from "./actions";

type Upload = { key: string; name: string; progress: number; error: string | null; done: boolean };
// Un archivo con la carpeta donde va, relativa a la que se está mirando ("" = ahí
// mismo; "Fotos/2024" = adentro de esas subcarpetas, que se crean).
type Entry = { file: File; dir: string };
type Target = { slug: string | null; folderId: string; folderName: string };

// Botones de la barra (pedido 2026-12-14, con capturas de Google Drive):
// "Carpeta nueva" abre un modal solo con el nombre (crea la carpeta vacía) y
// "Subir archivos" muestra el tablero con el aro (DriveUploader).
export function DriveActions({ slug, folderId, folderName, uploadOpen, onUpload }: Target & { uploadOpen: boolean; onUpload: () => void }) {
  const [creating, setCreating] = useState(false);
  return (
    <>
      <button type="button" className="btn-secondary dv-tool" onClick={() => setCreating(true)}>
        <Icon name="folder" size={15} strokeWidth={2} />
        Carpeta nueva
      </button>
      <button type="button" className={`btn-secondary dv-tool${uploadOpen ? " on" : ""}`} aria-expanded={uploadOpen} onClick={onUpload}>
        <Icon name="upload" size={15} strokeWidth={2} />
        Subir archivos
      </button>
      {creating && <NewFolderDialog slug={slug} folderId={folderId} folderName={folderName} onClose={() => setCreating(false)} />}
    </>
  );
}

// Modal "Carpeta nueva", como el de Google Drive: el nombre ya escrito y
// seleccionado, Cancelar / Crear (Enter crea, Escape cancela).
function NewFolderDialog({ slug, folderId, folderName, onClose }: Target & { onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const [name, setName] = useState("Carpeta sin título");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    ref.current?.showModal();
    input.current?.select();
  }, []);

  const create = () =>
    startTransition(async () => {
      setError(null);
      const res = await createDriveFolder(slug, folderId, name);
      if (!res.ok) return setError(res.error);
      router.refresh();
      ref.current?.close();
    });

  return (
    <dialog
      ref={ref}
      className="modal"
      aria-labelledby="dv-new-folder"
      onClose={onClose}
      onCancel={(e) => {
        if (pending) e.preventDefault();
      }}
    >
      <form
        className="modal-card dv-folder-modal"
        onSubmit={(e) => {
          e.preventDefault();
          create();
        }}
      >
        <h2 id="dv-new-folder">Carpeta nueva</h2>
        <p>Se crea dentro de «{folderName}».</p>
        <input
          ref={input}
          className="input"
          value={name}
          maxLength={255}
          aria-label="Nombre de la carpeta"
          onChange={(e) => setName(e.target.value)}
          disabled={pending}
        />
        {error && <p className="form-error">{error}</p>}
        <div className="modal-actions">
          <button type="button" className="btn-secondary" onClick={() => ref.current?.close()} disabled={pending}>
            Cancelar
          </button>
          <button type="submit" className="btn-secondary btn-primary" disabled={pending || !name.trim()}>
            {pending ? <Busy>Creando</Busy> : "Crear"}
          </button>
        </div>
      </form>
    </dialog>
  );
}

// Tablero para subir archivos a la carpeta que se está mirando, con el aro de
// básquet como en reportes. Aparece al tocar "Subir archivos" o mientras se
// arrastra un archivo por la pantalla (así siempre hay un aro al que tirarle) y
// sigue mientras dura una subida. Soltado en el tablero entra siempre (volcada);
// tirado desde el resto de la pantalla puede errar. Si se suelta una carpeta, se
// crea su árbol en Drive (createDriveFolders, una sola llamada) y cada archivo va
// a la suya. Cada archivo pide su URL al server (que valida que la carpeta sea
// del cliente) y va directo a Google Drive.
export function DriveUploader({ slug, folderId, folderName, open, onClose }: Target & { open: boolean; onClose: () => void }) {
  const router = useRouter();
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [over, setOver] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dragging = useFilesDragging();
  const busy = uploads.some((u) => !u.done && !u.error);

  const patch = (key: string, change: Partial<Upload>) =>
    setUploads((list) => list.map((u) => (u.key === key ? { ...u, ...change } : u)));

  async function uploadOne({ file, dir }: Entry, target: string) {
    const key = `${dir}/${file.name}-${file.size}-${Math.random()}`;
    const name = dir ? `${dir}/${file.name}` : file.name;
    setUploads((list) => [...list, { key, name, progress: 0, error: null, done: false }]);

    const start = await createDriveUpload(slug, target, { name: file.name, size: file.size, type: file.type });
    if (!start.ok) return patch(key, { error: start.error });

    // XHR y no fetch: fetch no informa el progreso de una subida.
    await new Promise<void>((resolve) => {
      const xhr = new XMLHttpRequest();
      xhr.open("PUT", start.url);
      xhr.upload.onprogress = (e) => e.lengthComputable && patch(key, { progress: e.loaded / e.total });
      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) patch(key, { progress: 1, done: true });
        else patch(key, { error: `Google Drive respondió ${xhr.status}` });
        resolve();
      };
      xhr.onerror = () => {
        patch(key, { error: "Se cortó la conexión durante la subida." });
        resolve();
      };
      xhr.send(file);
    });
  }

  // `dirs`: carpetas a crear aunque estén vacías (las soltadas traen las vacías).
  async function upload(entries: Entry[], dirs: string[] = []) {
    setError(null);
    const needed = [...new Set([...dirs, ...entries.map((e) => e.dir)].filter(Boolean))];
    if (!entries.length && !needed.length) return;
    let ids: Record<string, string> = {};
    if (needed.length) {
      const made = await createDriveFolders(slug, folderId, needed);
      if (!made.ok) return setError(made.error);
      ids = made.ids;
    }
    // De a uno: con archivos grandes, en paralelo se pisan el ancho de banda.
    for (const entry of entries) await uploadOne(entry, entry.dir ? ids[entry.dir] : folderId);
    router.refresh();
  }

  // Lo soltado: con carpetas hay que recorrerlas (webkitGetAsEntry). Las entradas
  // se toman durante el evento; leerlas puede seguir después.
  function receive(files: FileList, data?: DataTransfer) {
    if (busy) return;
    const roots = [...(data?.items ?? [])]
      .filter((item) => item.kind === "file")
      .map((item) => item.webkitGetAsEntry?.() ?? null);
    if (roots.length && roots.every(Boolean) && roots.some((r) => r!.isDirectory)) {
      void readEntries(roots as FileSystemEntry[]).then(
        ({ entries, dirs }) => upload(entries, dirs),
        () => setError("No se pudo leer la carpeta."),
      );
      return;
    }
    void upload([...files].map((file) => ({ file, dir: "" })));
  }

  // Aro de básquet: la zona es el tablero; lo tirado desde afuera llega acá.
  const hoop = useHoop(receive);
  const shown = open || dragging || busy || !!hoop.shot;

  return (
    <>
      {shown && (
        // Igual que el recuadro de reportes (pedido, con captura): toda la zona es
        // clic para elegir, ícono y texto al centro y el aro abajo.
        <label
          className={`file-drop hoop-zone drive-zone${over ? " over" : ""}${busy ? " busy" : ""}`}
          onDragOver={(e) => {
            if (!e.dataTransfer.types.includes("Files")) return;
            e.preventDefault();
            if (!busy) setOver(true);
          }}
          onDragLeave={(e) => {
            // Pasar por encima del texto o del ícono también dispara dragleave.
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false);
          }}
          onDrop={(e) => {
            e.preventDefault();
            setOver(false);
            if (busy || !e.dataTransfer.files.length) return;
            hoop.shoot(e, e.dataTransfer.files[0]);
            receive(e.dataTransfer.files, e.dataTransfer);
          }}
        >
          <input
            type="file"
            multiple
            className="file-drop-input"
            disabled={busy}
            onChange={(e) => {
              if (e.target.files) void upload([...e.target.files].map((file) => ({ file, dir: "" })));
              e.target.value = "";
            }}
          />
          <span className="file-drop-ico">
            <Icon name="upload" size={22} />
          </span>
          <HoopRim hoop={hoop} over={over} />
          <span className="file-drop-text">
            <b>{busy ? <Busy>Subiendo a «{folderName}»</Busy> : "Tirá los archivos acá o hacé clic para elegirlos"}</b>
            <span>Se suben a «{folderName}», hasta 1 GB por archivo</span>
          </span>
          {open && !busy && (
            <button
              type="button"
              className="icon-btn drive-zone-close"
              aria-label="Cerrar"
              onClick={(e) => {
                e.preventDefault();
                onClose();
              }}
            >
              <Icon name="close" size={15} />
            </button>
          )}
        </label>
      )}
      {error && <p className="form-error drive-zone-error">{error}</p>}

      {uploads.length > 0 && (
        <div className="drive-uploads" role="status">
          <div className="drive-uploads-h">
            <b>{busy ? <Busy brand>Subiendo archivos</Busy> : "Subida terminada"}</b>
            {!busy && (
              <button type="button" className="icon-btn" onClick={() => setUploads([])} aria-label="Cerrar">
                <Icon name="close" size={15} />
              </button>
            )}
          </div>
          <ul className="q-scroll">
            {uploads.map((u) => (
              <li key={u.key} className={u.error ? "err" : u.done ? "ok" : undefined}>
                <span className="drive-up-name" title={u.name}>
                  {u.name}
                </span>
                <span className="drive-up-state">
                  {u.error ?? (u.done ? "Listo" : `${Math.round(u.progress * 100)}%`)}
                </span>
                {!u.error && !u.done && (
                  <span className="drive-up-bar" style={{ "--p": u.progress } as React.CSSProperties} aria-hidden />
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}

// Recorre lo soltado (archivos y carpetas, con sus subcarpetas) y devuelve cada
// archivo con su carpeta relativa, más todas las carpetas (también las vacías).
async function readEntries(roots: FileSystemEntry[]) {
  const entries: Entry[] = [];
  const dirs: string[] = [];
  const walk = async (entry: FileSystemEntry, dir: string): Promise<void> => {
    if (entry.isFile) {
      const file = await new Promise<File>((resolve, reject) => (entry as FileSystemFileEntry).file(resolve, reject));
      entries.push({ file, dir });
      return;
    }
    const path = dir ? `${dir}/${entry.name}` : entry.name;
    dirs.push(path);
    const reader = (entry as FileSystemDirectoryEntry).createReader();
    // readEntries devuelve de a tandas (~100): se llama hasta que venga vacío.
    for (;;) {
      const batch = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject));
      if (!batch.length) break;
      for (const child of batch) await walk(child, path);
    }
  };
  for (const root of roots) await walk(root, "");
  return { entries, dirs };
}
