// La memoria de un esbirro en un cliente, como la ve la memory tool de Claude
// (memory_20250818): archivos de texto bajo /memories. Lógica pura sobre un Map
// (se prueba en tests/unit/esbirro-memory.test.ts); lib/esbirros/memory.ts la
// carga de Supabase y guarda lo que cambia.

export const MEMORY_ROOT = "/memories";
export const MAX_MEMORY_FILE = 20_000;
export const MAX_MEMORY_FILES = 60;

export class MemoryError extends Error {}

export type MemoryChange = { type: "put"; path: string; content: string } | { type: "delete"; path: string };

// Ruta normalizada dentro de /memories, o error si se sale.
export function memoryPath(raw: unknown): string {
  if (typeof raw !== "string" || !raw.trim()) throw new MemoryError("Falta la ruta.");
  const parts: string[] = [];
  for (const p of raw.trim().replace(/\\/g, "/").split("/")) {
    if (!p || p === ".") continue;
    if (p === "..") throw new MemoryError("La ruta no puede salir de /memories.");
    parts.push(p);
  }
  const path = `/${parts.join("/")}`;
  if (path !== MEMORY_ROOT && !path.startsWith(`${MEMORY_ROOT}/`)) throw new MemoryError(`La ruta tiene que estar dentro de ${MEMORY_ROOT}.`);
  return path;
}

const under = (dir: string, path: string) => path === dir || path.startsWith(`${dir}/`);

export class MemoryFs {
  readonly changes: MemoryChange[] = [];

  constructor(private files: Map<string, string>) {}

  private put(path: string, content: string) {
    if (content.length > MAX_MEMORY_FILE) throw new MemoryError(`Un archivo de memoria no puede pasar los ${MAX_MEMORY_FILE} caracteres: resumilo.`);
    if (!this.files.has(path) && this.files.size >= MAX_MEMORY_FILES) throw new MemoryError("La memoria está llena: juntá o borrá archivos viejos.");
    this.files.set(path, content);
    this.changes.push({ type: "put", path, content });
  }

  private drop(path: string) {
    this.files.delete(path);
    this.changes.push({ type: "delete", path });
  }

  private file(path: string) {
    const content = this.files.get(path);
    if (content === undefined) throw new MemoryError(`No existe ${path}.`);
    return content;
  }

  run(input: Record<string, unknown>): string {
    switch (input.command) {
      case "view":
        return this.view(memoryPath(input.path), input.view_range);
      case "create": {
        const path = memoryPath(input.path);
        if (path === MEMORY_ROOT || [...this.files.keys()].some((p) => p.startsWith(`${path}/`))) throw new MemoryError(`${path} es una carpeta.`);
        this.put(path, String(input.file_text ?? ""));
        return `Archivo guardado: ${path}`;
      }
      case "str_replace": {
        const path = memoryPath(input.path);
        const content = this.file(path);
        const from = String(input.old_str ?? "");
        if (!from) throw new MemoryError("Falta el texto a reemplazar.");
        const count = content.split(from).length - 1;
        if (count === 0) throw new MemoryError(`El texto no está en ${path}.`);
        if (count > 1) throw new MemoryError(`El texto aparece ${count} veces en ${path}: hacelo único.`);
        this.put(path, content.replace(from, () => String(input.new_str ?? "")));
        return `Archivo editado: ${path}`;
      }
      case "insert": {
        const path = memoryPath(input.path);
        const lines = this.file(path).split("\n");
        const at = Number(input.insert_line);
        if (!Number.isInteger(at) || at < 0 || at > lines.length) throw new MemoryError(`La línea tiene que estar entre 0 y ${lines.length}.`);
        lines.splice(at, 0, ...String(input.insert_text ?? "").split("\n"));
        this.put(path, lines.join("\n"));
        return `Texto insertado en ${path}`;
      }
      case "delete": {
        const path = memoryPath(input.path);
        if (path === MEMORY_ROOT) throw new MemoryError("No se puede borrar la carpeta de la memoria.");
        const hits = [...this.files.keys()].filter((p) => under(path, p));
        if (!hits.length) throw new MemoryError(`No existe ${path}.`);
        hits.forEach((p) => this.drop(p));
        return `Borrado: ${path}`;
      }
      case "rename": {
        const from = memoryPath(input.old_path);
        const to = memoryPath(input.new_path);
        if (from === MEMORY_ROOT || to === MEMORY_ROOT) throw new MemoryError("No se puede mover la carpeta de la memoria.");
        const hits = [...this.files.keys()].filter((p) => under(from, p));
        if (!hits.length) throw new MemoryError(`No existe ${from}.`);
        if ([...this.files.keys()].some((p) => under(to, p))) throw new MemoryError(`Ya existe ${to}.`);
        for (const p of hits) {
          const content = this.files.get(p)!;
          this.drop(p);
          this.put(to + p.slice(from.length), content);
        }
        return `Movido: ${from} → ${to}`;
      }
      default:
        throw new MemoryError(`Comando desconocido: ${String(input.command)}.`);
    }
  }

  private view(path: string, range: unknown): string {
    const content = this.files.get(path);
    if (content !== undefined) {
      const lines = content.split("\n");
      let [start, end] = Array.isArray(range) ? range.map(Number) : [1, lines.length];
      if (!Number.isInteger(start) || start < 1) start = 1;
      if (!Number.isInteger(end) || end === -1 || end > lines.length) end = lines.length;
      return lines
        .slice(start - 1, end)
        .map((l, i) => `${String(start + i).padStart(6)}\t${l}`)
        .join("\n");
    }
    const inside = [...this.files.entries()].filter(([p]) => p.startsWith(`${path}/`)).sort(([a], [b]) => a.localeCompare(b));
    if (!inside.length && path !== MEMORY_ROOT) throw new MemoryError(`No existe ${path}.`);
    if (!inside.length) return `${MEMORY_ROOT} está vacía.`;
    return [`Archivos en ${path}:`, ...inside.map(([p, c]) => `- ${p} (${c.length} caracteres)`)].join("\n");
  }
}
