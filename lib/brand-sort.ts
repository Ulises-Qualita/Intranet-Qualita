// Reparte los archivos de la carpeta de marca de un cliente (una sola, con todo
// adentro) en las partes del manual. Lógica pura, sin Drive: la usa lib/brand-drive.ts.
// Decide por la carpeta más cercana con nombre conocido y por el tipo de archivo; las
// imágenes que no son logos, recursos ni redes las clasifica después Claude.

export type SortFile = { id: string; name: string; mimeType: string; size: number | null; path: string };

export type SortedBrand<T extends SortFile> = {
  // El PDF del manual.
  manual: T | null;
  logos: T[];
  fuentes: T[];
  recursos: T[];
  redes: T[];
  imagenes: T[];
  // Editables de las aplicaciones (papelería, banners…): se descargan de Recursos.
  plantillas: T[];
};

export const plain = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").trim().toLowerCase();
export const ext = (name: string) => /\.([a-z0-9]+)$/i.exec(name)?.[1].toLowerCase() ?? "";

type Area = "logos" | "fuentes" | "recursos" | "redes" | "imagenes";
const AREAS: [Area, RegExp][] = [
  ["logos", /^(logo|isotipo|isologo|imagotipo)/],
  ["fuentes", /^(document )?(fonts?|fuentes?|tipograf)/],
  ["recursos", /^(recursos?|elementos? grafic|iconos?|iconografia|tramas?|patterns?|texturas?|ilustracion)/],
  ["redes", /^(redes|rrss|social|instagram|posteos?|historias?|stories)/],
  ["imagenes", /^(links|imagenes|fotos?|fotografia|mock ?-?ups?|aplicacion)/],
];
const areaOf = (dir: string) => AREAS.find(([, re]) => re.test(plain(dir)))?.[0] ?? null;

// Versiones viejas o de trabajo: no van al manual.
const OLD_DIR = /^_?(old|viej[oa]s?|anterior(es)?|backups?|descartad[oa]s?|versiones? (viej|anterior))/;
const MANUAL = /manual|brand ?-?_?(book|guide)|guia de marca/;
const EDITABLE = /^(ai|pdf|eps|psd|psb|indd|idml|pptx?|fig|sketch|xd|docx?)$/;
const isImage = (f: SortFile) => /^(png|jpe?g|webp|hei[cf]|tiff?)$/.test(ext(f.name)) || /^image\/(png|jpeg|webp|heic|heif|tiff)$/.test(f.mimeType);

export function sortBrandFiles<T extends SortFile>(files: T[]): SortedBrand<T> {
  const out: SortedBrand<T> = { manual: null, logos: [], fuentes: [], recursos: [], redes: [], imagenes: [], plantillas: [] };
  const dirsOf = (f: T) => f.path.split("/").slice(1, -1);
  const usable = files.filter((f) => !dirsOf(f).some((d) => OLD_DIR.test(plain(d))));

  // El manual: el PDF que se llama así, el menos escondido; si ninguno, un PDF suelto
  // en la carpeta (solo si hay uno, para no adivinar).
  const pdfs = usable.filter((f) => ext(f.name) === "pdf" || f.mimeType === "application/pdf");
  const named = pdfs
    .filter((f) => MANUAL.test(plain(f.name)))
    .sort((a, b) => dirsOf(a).length - dirsOf(b).length || (b.size ?? 0) - (a.size ?? 0));
  const loose = pdfs.filter((f) => !dirsOf(f).length);
  out.manual = named[0] ?? (loose.length === 1 ? loose[0] : null);

  // El mismo archivo suele estar en el paquete de cada editable (Links, Fonts): va una vez.
  const seen = new Set<string>();
  const first = (key: string) => !seen.has(key) && !!seen.add(key);

  for (const f of usable) {
    if (f === out.manual) continue;
    const dirs = dirsOf(f);
    const areas = dirs.map(areaOf);
    const area = areas.findLast((a) => a !== null) ?? null;
    if (/^(otf|ttf|woff2?)$/.test(ext(f.name)) || (area === "fuentes" && ext(f.name) === "zip")) {
      if (first(`fuente:${plain(f.name)}`)) out.fuentes.push(f);
      continue;
    }
    if (area === "fuentes") continue;
    const kind = area ?? (areaOf(f.name) === "logos" ? "logos" : "imagenes");
    if (kind === "imagenes") {
      if (isImage(f)) {
        if (first(`imagen:${plain(f.name)}:${f.size}`)) out.imagenes.push(f);
      } else if (EDITABLE.test(ext(f.name)) && !MANUAL.test(plain(f.name))) out.plantillas.push(f);
      continue;
    }
    // La ruta queda desde la carpeta de esa parte (como si se hubiera elegido a mano):
    // la usan los nombres de los logos y las categorías de los recursos.
    const from = Math.max(0, areas.indexOf(kind));
    out[kind].push(area ? { ...f, path: `/${[...dirs.slice(from + 1), f.name].join("/")}` } : f);
  }
  return out;
}

export type BrandCounts = Record<Exclude<keyof SortedBrand<SortFile>, "manual">, number>;
export const countBrand = (s: SortedBrand<SortFile>): BrandCounts => ({
  logos: s.logos.length,
  fuentes: s.fuentes.length,
  recursos: s.recursos.length,
  redes: s.redes.length,
  imagenes: s.imagenes.length,
  plantillas: s.plantillas.length,
});
