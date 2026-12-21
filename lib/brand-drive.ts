// Manual de marca desde Drive: las carpetas que entregan las diseñadoras (PDF,
// logos, tipografías, recursos, redes e imágenes), cada una elegida por separado.
// Solo server. Los archivos no se copian: cada uno queda como una fila de
// intranet_brand_assets con file_path = "drive:<id>" (o una pieza en
// data.drive.pieces) y se sirve en vivo, en su calidad original, con un link
// firmado (lib/brand-file.ts).
import { classifyBrandImages, normalizeBrand } from "./brand";
import { type BrandCounts, countBrand, ext, plain, sortBrandFiles } from "./brand-sort";
import {
  type AssetKind,
  type BrandDrive,
  type BrandDriveChoice,
  type BrandDrivePiece,
  type BrandDriveSlots,
  BRAND_SLOTS,
  DRIVE_PDF_MAX,
  DRIVE_PREFIX,
  type ResourceCategory,
  guessCategory,
} from "./brand-shared";
import { type DriveItem, DriveError, getItem, isDriveId, listFolder, listSharedDrives, myDriveRootId } from "./drive";
import { createAdminClient } from "./supabase/server";

type Found = DriveItem & { path: string };

const MAX_DEPTH = 12;
const MAX_FILES = 400;
// Con una sola carpeta entra todo, también los paquetes de cada editable.
const MAX_FILES_ROOT = 2000;
const MAX_IMAGES = 120;

const isRaster = (f: DriveItem) => /^(png|jpe?g|webp)$/.test(ext(f.name)) || /^image\/(png|jpeg|webp)$/.test(f.mimeType);
const isSvg = (f: DriveItem) => ext(f.name) === "svg" || f.mimeType === "image/svg+xml";
const isFont = (f: DriveItem) => /^(otf|ttf|woff2?|zip)$/.test(ext(f.name));
const stem = (name: string) => plain(name.replace(/\.[^.]+$/, ""));

// Las carpetas que solo separan formatos (…/Isotipo/PNG/Negro.png): no son parte del diseño.
const FORMAT_DIR = /^(ai|pdf|png|svg|jpe?g|webp|eps|vectores?|editables?)$/;
const designDirs = (f: Found) => f.path.split("/").slice(1, -1).filter((d) => !FORMAT_DIR.test(plain(d)));
// El mismo nombre en dos carpetas ("Negro" en Principal y en Isotipo) son dos logos distintos.
const designKey = (f: Found) => `${designDirs(f).map(plain).join("/")}/${stem(f.name)}`;

// Todos los archivos de una carpeta y sus subcarpetas, sin entrar en las que se
// eligieron para otra parte (p. ej. Fonts dentro de Manual editable).
async function walk(folderId: string, skip: Set<string>, max = MAX_FILES): Promise<Found[]> {
  const out: Found[] = [];
  let level: { id: string; path: string }[] = [{ id: folderId, path: "" }];
  for (let depth = 0; level.length && depth < MAX_DEPTH; depth++) {
    const next: typeof level = [];
    for (let i = 0; i < level.length; i += 8) {
      const part = level.slice(i, i + 8);
      const lists = await Promise.all(part.map((d) => listFolder(d.id)));
      lists.forEach((items, k) => {
        for (const item of items) {
          const path = `${part[k].path}/${item.name}`;
          if (item.isFolder) {
            if (!skip.has(item.id)) next.push({ id: item.id, path });
          } else if (!item.mimeType.startsWith("application/vnd.google-apps.") && !/^(\.|desktop\.ini$|thumbs\.db$)/i.test(item.name)) {
            out.push({ ...item, path });
          }
        }
      });
    }
    level = next;
  }
  if (out.length > max) {
    throw new DriveError(`La carpeta tiene ${out.length} archivos (el tope es ${max}). Elegí una más específica.`);
  }
  return out;
}

// Lo elegido, validado contra Drive: el manual es un PDF y el resto, carpetas (nunca un Drive entero).
async function checkSlots(raw: BrandDriveSlots): Promise<{ slots: BrandDriveSlots; pdf: DriveItem | null }> {
  const slots: BrandDriveSlots = {};
  let pdf: DriveItem | null = null;
  const [root, drives] = await Promise.all([myDriveRootId(), listSharedDrives()]);
  for (const { id: slot, label } of BRAND_SLOTS) {
    const ref = raw[slot];
    if (!ref) continue;
    if (!isDriveId(ref.id)) throw new DriveError(`${label}: elegí de nuevo, no es válido.`);
    const item = await getItem(ref.id);
    if (slot === "manual") {
      if (item.mimeType !== "application/pdf") throw new DriveError("El manual tiene que ser un PDF.");
      if ((item.size ?? 0) > DRIVE_PDF_MAX) throw new DriveError(`El PDF pasa los ${DRIVE_PDF_MAX / 1024 / 1024} MB.`);
      pdf = item;
    } else if (!item.isFolder || item.id === root || drives.some((d) => d.id === item.id)) {
      throw new DriveError(`${label}: tiene que ser una carpeta, y no un Drive entero.`);
    }
    slots[slot] = { id: item.id, name: item.name };
  }
  const ids = Object.values(slots).map((s) => s!.id);
  if (new Set(ids).size !== ids.length) throw new DriveError("La misma carpeta está elegida dos veces.");
  return { slots, pdf };
}

// La carpeta única, validada, y sus archivos ya repartidos.
async function readRoot(id: string) {
  if (!isDriveId(id)) throw new DriveError("Elegí una carpeta de Drive.");
  const [item, my, drives] = await Promise.all([getItem(id), myDriveRootId(), listSharedDrives()]);
  if (!item.isFolder || item.id === my || drives.some((d) => d.id === item.id)) {
    throw new DriveError("Tiene que ser una carpeta, y no un Drive entero.");
  }
  const sorted = sortBrandFiles(await walk(item.id, new Set(), MAX_FILES_ROOT));
  if ((sorted.manual?.size ?? 0) > DRIVE_PDF_MAX) throw new DriveError(`El PDF del manual pasa los ${DRIVE_PDF_MAX / 1024 / 1024} MB.`);
  return { root: { id: item.id, name: item.name }, sorted };
}

// Qué se encontró en la carpeta, para revisarlo antes de guardar.
export async function previewBrandRoot(id: string): Promise<{ root: { id: string; name: string }; manual: string | null; counts: BrandCounts }> {
  const { root, sorted } = await readRoot(id);
  return { root, manual: sorted.manual?.name ?? null, counts: countBrand(sorted) };
}

type Asset = { file: Found; kind: AssetKind; category: ResourceCategory; name?: string };
type Book = { pdf_path: string | null; pdf_name: string | null; pdf_size: number | null; data: unknown; status: string };

// Trae las carpetas elegidas (o las ya guardadas, si `chosen` no viene). Quien la
// llama ya validó que es del equipo y ve al cliente. `readPdf`: el PDF es otro o
// cambió en Drive, hay que leerlo.
export async function syncBrandDrive(
  clientId: string,
  userId: string,
  chosen: BrandDriveChoice | null,
): Promise<{ readPdf: boolean; warning: string | null }> {
  const db = createAdminClient();
  const readBook = async () => {
    const { data, error } = await db
      .from("intranet_brand_books")
      .select("pdf_path, pdf_name, pdf_size, data, status")
      .eq("client_id", clientId)
      .maybeSingle<Book>();
    if (error) throw error;
    return data;
  };
  const saved = normalizeBrand((await readBook())?.data ?? {}).drive;
  const choice = chosen ?? { root: saved?.root ?? null, slots: saved?.slots ?? {} };
  const whole = choice.root ? await readRoot(choice.root.id) : null;
  const { slots, pdf } = whole ? { slots: {}, pdf: whole.sorted.manual } : await checkSlots(choice.slots);
  const ids = Object.values<{ id: string } | undefined>(slots).map((s) => s!.id);
  const list = async (slot: Exclude<keyof BrandDriveSlots, "manual">) => {
    if (whole) return whole.sorted[slot];
    const ref = (slots as BrandDriveSlots)[slot];
    return ref ? walk(ref.id, new Set(ids.filter((id) => id !== ref.id))) : [];
  };
  const logos = await list("logos");
  const fuentes = await list("fuentes");
  const recursos = await list("recursos");
  const redes = await list("redes");
  const imagenes = await list("imagenes");

  const assets: Asset[] = [];
  const pieces: BrandDrivePiece[] = [];
  const addPiece = (f: Found, kind: BrandDrivePiece["kind"], name?: string) =>
    pieces.push({ id: f.id, name: name || f.name.replace(/\.[^.]+$/, ""), kind, size: f.size });

  // Logos: uno por diseño (el SVG si está, si no el PNG); los demás formatos
  // (AI, PDF, EPS) quedan para descargar en Recursos → Logos editables.
  const svgs = new Set(logos.filter(isSvg).map(designKey));
  const pngs = new Set(logos.filter((f) => ext(f.name) === "png").map(designKey));
  const designs = new Map(logos.map((f) => [designKey(f), stem(f.name)]));
  for (const f of logos) {
    const key = designKey(f);
    // Si el nombre se repite en otra carpeta, va con el de la suya: "Isotipo Negro".
    const repeated = [...designs.values()].filter((s) => s === stem(f.name)).length > 1;
    const dir = designDirs(f).at(-1);
    const name = repeated && dir ? `${dir} ${f.name.replace(/\.[^.]+$/, "")}` : undefined;
    const shown = isSvg(f) || (isRaster(f) && !svgs.has(key) && (ext(f.name) === "png" || !pngs.has(key)));
    assets.push(shown ? { file: f, kind: "logo", category: "otros", name } : { file: f, kind: "otro", category: "logos", name });
  }
  for (const f of fuentes) if (isFont(f)) assets.push({ file: f, kind: "fuente", category: "tipografias" });
  for (const f of recursos) {
    // La carpeta manda sobre el nombre ("Iconografía/PNG/…"); sin pista, es un recurso gráfico.
    const dir = guessCategory(f.path.slice(0, f.path.lastIndexOf("/")), "otro");
    const own = guessCategory(f.name, "otro");
    const category = dir !== "otros" ? dir : own !== "otros" ? own : "graficos";
    assets.push({ file: f, kind: "otro", category });
  }
  for (const f of whole?.sorted.plantillas ?? []) assets.push({ file: f, kind: "otro", category: "plantillas" });
  // Redes: los posteos e historias van a la mesa; avatares, destacadas y editables, a Recursos.
  for (const f of redes) {
    if (isRaster(f) && !/avatar|destacad|highlight|logo|fondo/i.test(f.path)) addPiece(f, "redes");
    else assets.push({ file: f, kind: "otro", category: isRaster(f) ? "graficos" : "plantillas" });
  }

  // Imágenes (los originales del manual, carpeta Links): Claude mira las
  // miniaturas una sola vez y separa aplicaciones, fotos y lo que no va.
  const hasSocial = whole ? pieces.length > 0 : !!(slots as BrandDriveSlots).redes;
  let warning: string | null = whole && !pdf ? "No se encontró el PDF del manual en la carpeta: los colores, el tono y las reglas salen de ahí." : null;
  const classes = { ...saved?.classes };
  const photos = imagenes.filter((f) => isRaster(f) || /^image\/(heic|heif|tiff)$/.test(f.mimeType));
  if (photos.length > MAX_IMAGES) warning = `De las imágenes se tomaron las primeras ${MAX_IMAGES} de ${photos.length}.`;
  const images = photos.slice(0, MAX_IMAGES);
  const pending = images.filter((f) => !classes[f.id]);
  if (pending.length) {
    try {
      Object.assign(classes, await classifyBrandImages(pending, userId));
    } catch (e) {
      console.error("[marca] clasificar imágenes", clientId, e);
      warning = "Claude no pudo clasificar las imágenes: no se sumaron. Probá con Actualizar desde Drive.";
    }
  }
  for (const f of images) {
    const c = classes[f.id];
    if (c?.kind === "aplicacion") addPiece(f, "aplicacion", c.name);
    else if (c?.kind === "redes" && !hasSocial) addPiece(f, "redes", c.name);
    else if (c?.kind === "foto") assets.push({ file: f, kind: "otro", category: "fotos" });
  }

  // Filas: se conservan las que siguen (mismo id: guardan su categoría, principal y
  // fondos), se suman las nuevas y se sacan las que ya no están.
  const { data: rows, error: rowsError } = await db
    .from("intranet_brand_assets")
    .select("id, kind, name, file_path, file_name, size")
    .eq("client_id", clientId)
    .like("file_path", `${DRIVE_PREFIX}%`)
    .limit(1000)
    .returns<{ id: string; kind: AssetKind; name: string; file_path: string; file_name: string; size: number | null }[]>();
  if (rowsError) throw rowsError;
  const before = new Map((rows ?? []).map((r) => [r.file_path, r]));
  const wanted = [...new Map(assets.map((a) => [DRIVE_PREFIX + a.file.id, a])).entries()];
  // PostgREST devuelve hasta 1000 filas: con más, la pantalla mostraría una parte.
  if (wanted.length > 900) throw new DriveError(`Las carpetas suman ${wanted.length} archivos (el tope es 900). Elegí carpetas más específicas.`);
  const start = Date.now();
  const fields = (a: Asset) => ({
    kind: a.kind,
    name: (a.name ?? a.file.name.replace(/\.[^.]+$/, "")).slice(0, 120) || a.file.name.slice(0, 120),
    file_name: a.file.name.slice(0, 200),
    mime_type: a.file.mimeType.slice(0, 120),
    size: a.file.size,
  });
  const idOf = new Map<string, string>();
  const added = wanted.filter(([path]) => !before.has(path));
  for (let i = 0; i < added.length; i += 200) {
    const { data, error } = await db
      .from("intranet_brand_assets")
      .insert(
        added.slice(i, i + 200).map(([path, a], n) => ({
          client_id: clientId,
          file_path: path,
          ...fields(a),
          created_by: userId,
          // Un milisegundo entre cada uno, para que queden en el orden de Drive.
          created_at: new Date(start + i + n).toISOString(),
        })),
      )
      .select("id, file_path")
      .returns<{ id: string; file_path: string }[]>();
    if (error) throw error;
    for (const r of data ?? []) idOf.set(r.file_path, r.id);
  }
  for (const [path, a] of wanted) {
    const row = before.get(path);
    if (!row) continue;
    const f = fields(a);
    if (row.kind !== f.kind || row.name !== f.name || row.file_name !== f.file_name || row.size !== f.size) {
      const { error } = await db.from("intranet_brand_assets").update(f).eq("id", row.id);
      if (error) throw error;
    }
  }
  const keep = new Set(wanted.map(([path]) => path));
  const gone = [...before.values()].filter((r) => !keep.has(r.file_path)).map((r) => r.id);
  for (let i = 0; i < gone.length; i += 100) {
    const { error } = await db.from("intranet_brand_assets").delete().in("id", gone.slice(i, i + 100));
    if (error) throw error;
  }

  // Se vuelve a leer: la clasificación tarda y el equipo pudo editar algo.
  const row = await readBook();
  const data = normalizeBrand(row?.data ?? {});
  const resources = { ...data.resources };
  for (const id of gone) delete resources[id];
  for (const [path, a] of wanted) {
    const id = idOf.get(path);
    if (id && a.kind === "otro") resources[id] = a.category;
  }

  const oldPath = row?.pdf_path ?? null;
  const wasDrive = !!oldPath?.startsWith(DRIVE_PREFIX);
  const newPath = pdf ? DRIVE_PREFIX + pdf.id : null;
  const changed = !!pdf && (oldPath !== newPath || saved?.pdfModified !== pdf.modifiedTime);
  // El PDF que estaba subido no se borra: vuelve si se deja de usar el de Drive.
  const oldPdf = newPath ? (oldPath && !wasDrive ? { path: oldPath, name: row!.pdf_name, size: row!.pdf_size } : saved?.oldPdf) : undefined;
  const back = !newPath && wasDrive ? (saved?.oldPdf ?? { path: null, name: null, size: null }) : null;

  const drive: BrandDrive | undefined = whole || Object.keys(slots).length
    ? {
        root: whole?.root ?? null,
        slots,
        hasResources: recursos.length > 0,
        pieces,
        classes: Object.fromEntries(Object.entries(classes).filter(([id]) => images.some((f) => f.id === id))),
        syncedAt: new Date().toISOString(),
        pdfModified: pdf?.modifiedTime ?? null,
        oldPdf,
      }
    : undefined;

  const { error } = await db.from("intranet_brand_books").upsert({
    client_id: clientId,
    // Con otro PDF, lo recortado de él se rehace con las mismas cajas (useAutoRecrop).
    data: { ...data, resources, drive, ...(changed || back ? { applicationsCrop: undefined } : {}) },
    ...(newPath ? { pdf_path: newPath, pdf_name: pdf!.name.slice(0, 200), pdf_size: pdf!.size } : {}),
    ...(back ? { pdf_path: back.path, pdf_name: back.name, pdf_size: back.size } : {}),
    status: changed ? "sin_extraer" : (row?.status ?? "listo"),
    ...(changed ? { error: null } : {}),
    updated_by: userId,
    updated_at: new Date().toISOString(),
  });
  if (error) throw error;
  return { readPdf: changed, warning };
}

