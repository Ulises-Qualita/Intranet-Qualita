// Lee el SKILL.md de un archivo de skill (.md suelto, o adentro de un .zip / .skill)
// para sacar su nombre y su descripción. Solo server; nunca ejecuta ni extrae nada a disco.
import { inflateRawSync } from "node:zlib";
import type { SkillContent } from "./skills-shared";

export class SkillFileError extends Error {}

const MAX_MD = 2 * 1024 * 1024;
const NOT_ZIP = "El archivo no es un .zip válido.";

type Entry = { path: string; method: number; size: number; offset: number; locked: boolean };

// Los archivos del zip, leídos del directorio central.
function zipEntries(buf: Buffer): Entry[] {
  // El fin del directorio está en los últimos 64 KB (comentario incluido).
  let end = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65_535); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      end = i;
      break;
    }
  }
  if (end < 0) throw new SkillFileError(NOT_ZIP);

  const out: Entry[] = [];
  let at = buf.readUInt32LE(end + 16);
  for (let i = buf.readUInt16LE(end + 10); i > 0; i--) {
    if (buf.readUInt32LE(at) !== 0x02014b50) throw new SkillFileError(NOT_ZIP);
    const nameLength = buf.readUInt16LE(at + 28);
    const path = buf.toString("utf8", at + 46, at + 46 + nameLength).replace(/\\/g, "/");
    if (!path.endsWith("/") && !path.startsWith("__MACOSX/") && !/(^|\/)\.DS_Store$/.test(path)) {
      out.push({
        path,
        locked: (buf.readUInt16LE(at + 8) & 1) === 1,
        method: buf.readUInt16LE(at + 10),
        size: buf.readUInt32LE(at + 20),
        offset: buf.readUInt32LE(at + 42),
      });
    }
    at += 46 + nameLength + buf.readUInt16LE(at + 30) + buf.readUInt16LE(at + 32);
  }
  return out;
}

function entryText(buf: Buffer, e: Entry, max: number): string {
  if (e.locked) throw new SkillFileError("El .zip tiene contraseña.");
  if (buf.readUInt32LE(e.offset) !== 0x04034b50) throw new SkillFileError(NOT_ZIP);
  const start = e.offset + 30 + buf.readUInt16LE(e.offset + 26) + buf.readUInt16LE(e.offset + 28);
  const data = buf.subarray(start, start + e.size);
  if (e.method === 0) {
    if (data.length > max) throw new SkillFileError("El archivo es demasiado grande para leerlo.");
    return data.toString("utf8");
  }
  // Con tope: un zip puede declarar poco y descomprimir muchísimo.
  if (e.method === 8) return inflateRawSync(data, { maxOutputLength: max }).toString("utf8");
  throw new SkillFileError("El .zip usa una compresión que no se puede leer. Comprimilo de nuevo.");
}

// El SKILL.md menos profundo del zip (puede haber otros en subcarpetas).
function mainEntry(entries: Entry[]): Entry {
  const depth = (e: Entry) => e.path.split("/").length;
  const [main] = entries.filter((e) => /(^|\/)skill\.md$/i.test(e.path)).sort((x, y) => depth(x) - depth(y));
  if (!main) throw new SkillFileError("El .zip no tiene un SKILL.md adentro.");
  return main;
}

const READABLE = /\.(md|txt|py|js|mjs|ts|tsx|jsx|json|ya?ml|toml|sh|ps1|html|css|csv|xml|svg)$/i;

// Para leer la skill en pantalla: el SKILL.md primero y los demás archivos del zip
// (text null = no es de texto, o es demasiado grande para mostrarlo).
export function readSkillContents(fileName: string, buf: Buffer): SkillContent[] {
  if (/\.md$/i.test(fileName)) return [{ path: fileName, text: buf.toString("utf8", 0, Math.min(buf.length, MAX_MD)) }];
  try {
    const entries = zipEntries(buf);
    const main = mainEntry(entries);
    const base = main.path.slice(0, main.path.lastIndexOf("/") + 1);
    const label = (p: string) => (base && p.startsWith(base) ? p.slice(base.length) : p);
    let room = 1024 * 1024;
    const rest = entries
      .filter((e) => e !== main)
      .sort((x, y) => x.path.localeCompare(y.path, "es"))
      .slice(0, 100)
      .map((e) => {
        let text: string | null = null;
        if (READABLE.test(e.path) && room > 0) {
          try {
            text = entryText(buf, e, Math.min(room, 256 * 1024));
            room -= text.length;
          } catch {
            // Demasiado grande o dañado: se descarga con la skill, no se muestra.
          }
        }
        return { path: label(e.path), text };
      });
    return [{ path: label(main.path), text: entryText(buf, main, MAX_MD) }, ...rest];
  } catch (e) {
    if (e instanceof SkillFileError) throw e;
    throw new SkillFileError(NOT_ZIP);
  }
}

// Un campo del frontmatter YAML: en una línea (con o sin comillas) o en bloque (> y |).
function field(front: string, key: string): string | null {
  const lines = front.split("\n");
  const i = lines.findIndex((l) => l.startsWith(`${key}:`));
  if (i < 0) return null;
  let value = lines[i].slice(key.length + 1).trim();
  const block = /^[>|][+-]?\d?$/.test(value);
  const rest: string[] = [];
  for (let j = i + 1; j < lines.length && (/^\s+\S/.test(lines[j]) || (block && !lines[j].trim())); j++) rest.push(lines[j].trim());
  value = (block ? rest : [value, ...rest]).join(" ").replace(/\s+/g, " ").trim();
  const quoted = /^"([\s\S]*)"$/.exec(value);
  if (quoted) value = quoted[1].replace(/\\(["\\])/g, "$1");
  else if (/^'[\s\S]*'$/.test(value)) value = value.slice(1, -1).replace(/''/g, "'");
  return value || null;
}

export function readSkillFile(fileName: string, buf: Buffer): { name: string | null; description: string | null } {
  let md: string;
  if (/\.md$/i.test(fileName)) {
    if (buf.length > MAX_MD) throw new SkillFileError("El .md pasa los 2 MB.");
    md = buf.toString("utf8");
  } else {
    try {
      md = entryText(buf, mainEntry(zipEntries(buf)), MAX_MD);
    } catch (e) {
      if (e instanceof SkillFileError) throw e;
      // Offsets fuera del archivo o datos dañados.
      throw new SkillFileError(NOT_ZIP);
    }
  }
  const front = /^\uFEFF?---\n([\s\S]*?)\n---(\n|$)/.exec(md.replace(/\r\n/g, "\n"))?.[1];
  return front ? { name: field(front, "name"), description: field(front, "description") } : { name: null, description: null };
}
