"use server";

import { headers } from "next/headers";
import { getDriveAccess } from "@/lib/drive-access";
import { createFolder, createUploadSession, DRIVE_MAX_UPLOAD, driveErrorMessage, getItem, isDriveId, isInside } from "@/lib/drive";

export type UploadStart = { ok: true; url: string } | { ok: false; error: string };

// Abre la subida de un archivo a una carpeta del cliente. El archivo no pasa por
// acá: el navegador lo sube directo a la URL que se devuelve. La usan el equipo
// (con el slug) y la cuenta del cliente (slug null: siempre su carpeta).
export async function createDriveUpload(
  slug: string | null,
  folderId: string,
  file: { name: string; size: number; type: string },
): Promise<UploadStart> {
  const access = await getDriveAccess(slug);
  if (!access) return { ok: false, error: "No tenés acceso a esta carpeta." };
  if (!isDriveId(folderId)) return { ok: false, error: "Carpeta inválida." };

  const name = String(file.name ?? "").trim();
  if (!name || name.length > 255) return { ok: false, error: "El nombre del archivo no es válido." };
  if (!Number.isFinite(file.size) || file.size <= 0) return { ok: false, error: "El archivo está vacío." };
  if (file.size > DRIVE_MAX_UPLOAD) return { ok: false, error: "El archivo supera el máximo de 1 GB." };

  const origin = (await headers()).get("origin");
  if (!origin) return { ok: false, error: "No se pudo iniciar la subida." };

  try {
    if (!(await isInside(access.rootId, folderId))) return { ok: false, error: "No tenés acceso a esta carpeta." };
    if (!(await getItem(folderId)).isFolder) return { ok: false, error: "Solo se puede subir a una carpeta." };
    const url = await createUploadSession({
      folderId,
      name,
      mimeType: String(file.type ?? ""),
      size: file.size,
      origin,
      uploadedBy: access.who,
    });
    return { ok: true, url };
  } catch (e) {
    console.error("[drive] subida", folderId, e);
    return { ok: false, error: driveErrorMessage(e) };
  }
}

export type FoldersResult = { ok: true; ids: Record<string, string> } | { ok: false; error: string };

// Tope de carpetas por subida: una carpeta con cientos de subcarpetas se sube
// en partes.
const MAX_UPLOAD_FOLDERS = 300;

// Subir una carpeta (pedido 2026-12-14: "tendría que poder subir archivos y
// también carpetas"): crea dentro de `folderId` el árbol de carpetas que trae, en
// una sola llamada, y devuelve el id de cada una por su ruta ("Fotos",
// "Fotos/2024"…). Después cada archivo se sube con createDriveUpload a la suya,
// que vuelve a validar que esté adentro del cliente. Si ya hay una carpeta con el
// mismo nombre se crea otra, como hace Google Drive.
export async function createDriveFolders(slug: string | null, folderId: string, paths: string[]): Promise<FoldersResult> {
  const access = await getDriveAccess(slug);
  if (!access) return { ok: false, error: "No tenés acceso a esta carpeta." };
  if (!isDriveId(folderId)) return { ok: false, error: "Carpeta inválida." };

  const parts = (Array.isArray(paths) ? paths : []).map((path) =>
    String(path ?? "")
      .split("/")
      .map((p) => p.trim())
      .filter(Boolean),
  );
  if (parts.some((p) => !p.length || p.some((name) => name.length > 255 || name === "." || name === "..")))
    return { ok: false, error: "Hay una carpeta con un nombre que no es válido." };
  // Cada ruta con todas sus carpetas de arriba, de la más corta a la más larga:
  // así el padre siempre existe antes que el hijo.
  const all = new Set<string>();
  for (const p of parts) for (let i = 1; i <= p.length; i++) all.add(p.slice(0, i).join("/"));
  const ordered = [...all].sort((a, b) => a.split("/").length - b.split("/").length);
  if (ordered.length > MAX_UPLOAD_FOLDERS)
    return { ok: false, error: `Son más de ${MAX_UPLOAD_FOLDERS} carpetas: subilas en partes.` };

  try {
    if (!(await isInside(access.rootId, folderId))) return { ok: false, error: "No tenés acceso a esta carpeta." };
    if (!(await getItem(folderId)).isFolder) return { ok: false, error: "Solo se puede subir a una carpeta." };
    const ids: Record<string, string> = {};
    for (const path of ordered) {
      const cut = path.lastIndexOf("/");
      const parentId = cut < 0 ? folderId : ids[path.slice(0, cut)];
      ids[path] = await createFolder({ parentId, name: path.slice(cut + 1), uploadedBy: access.who });
    }
    return { ok: true, ids };
  } catch (e) {
    console.error("[drive] carpetas", folderId, e);
    return { ok: false, error: driveErrorMessage(e) };
  }
}

// Carpeta nueva vacía, solo con el nombre (pedido 2026-12-14: "la carpeta no hace
// falta cargarle un archivo para crearla, solo nombre", con un modal como el de
// Google Drive). El nombre va tal cual: una "/" no arma subcarpetas.
export async function createDriveFolder(slug: string | null, folderId: string, name: string): Promise<{ ok: true; error: null } | { ok: false; error: string }> {
  const access = await getDriveAccess(slug);
  if (!access) return { ok: false, error: "No tenés acceso a esta carpeta." };
  if (!isDriveId(folderId)) return { ok: false, error: "Carpeta inválida." };
  const clean = String(name ?? "").trim();
  if (!clean) return { ok: false, error: "Poné un nombre." };
  if (clean.length > 255) return { ok: false, error: "El nombre es demasiado largo." };
  try {
    if (!(await isInside(access.rootId, folderId))) return { ok: false, error: "No tenés acceso a esta carpeta." };
    if (!(await getItem(folderId)).isFolder) return { ok: false, error: "Solo se puede crear dentro de una carpeta." };
    await createFolder({ parentId: folderId, name: clean, uploadedBy: access.who });
    return { ok: true, error: null };
  } catch (e) {
    console.error("[drive] carpeta nueva", folderId, e);
    return { ok: false, error: driveErrorMessage(e) };
  }
}
