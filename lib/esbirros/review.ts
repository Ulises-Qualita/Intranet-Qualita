// Lo que hace falta para revisar un cambio antes de aprobarlo y para decidir qué
// herramientas corren solas. Lógica pura, sin imports de server (la usa el chat).

// ---------- El cambio, entero y legible ----------

export type ReviewField = { label: string; value: string; html: boolean };

// Cómo se llama cada campo para quien no es técnico. Lo que no está, va como viene.
const FIELD_LABEL: Record<string, string> = {
  ability_name: "Acción",
  title: "Título",
  content: "Contenido",
  excerpt: "Extracto",
  status: "Estado",
  slug: "Dirección (slug)",
  id: "ID",
  post_id: "ID de la entrada",
  page_id: "ID de la página",
  name: "Nombre",
  description: "Descripción",
  date: "Fecha",
  author: "Autor",
  categories: "Categorías",
  tags: "Etiquetas",
};

const isHtml = (s: string) => /<\/?[a-z][^>]*>|<!--/i.test(s);

// Aplana lo que se va a mandar en pares campo / valor, sin cortar ni omitir nada:
// quien aprueba tiene que ver exactamente lo que sale.
export function reviewFields(input: Record<string, unknown>): ReviewField[] {
  const out: ReviewField[] = [];
  const walk = (value: unknown, path: string[]) => {
    if (value && typeof value === "object") {
      const entries = Object.entries(value);
      if (entries.length) {
        for (const [k, v] of entries) walk(v, [...path, Array.isArray(value) ? String(Number(k) + 1) : k]);
        return;
      }
    }
    const text = typeof value === "string" ? value : (JSON.stringify(value) ?? "");
    out.push({ label: path.filter((k, i) => !(i === 0 && k === "parameters" && path.length > 1)).map((k) => FIELD_LABEL[k] ?? k).join(" › "), value: text === "" ? "(vacío)" : text, html: isHtml(text) });
  };
  for (const [k, v] of Object.entries(input)) walk(v, [k]);
  return out;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", nbsp: " " };

// El texto de un HTML para leerlo cómodo. Lo que no se ve en la página pero
// importa al aprobar (links, imágenes, scripts, iframes) queda señalado.
export function htmlToText(html: string) {
  return html
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<(script|style|iframe)\b[^>]*>[\s\S]*?(<\/\1\s*>|$)/gi, (_, tag: string) => `\n[${tag.toLowerCase()}: verlo en Código]\n`)
    .replace(/<img\b[^>]*>/gi, (tag) => `[imagen: ${/\balt\s*=\s*["']([^"']+)/i.exec(tag)?.[1] ?? /\bsrc\s*=\s*["']([^"']+)/i.exec(tag)?.[1] ?? "sin descripción"}]`)
    .replace(/<a\b[^>]*\bhref\s*=\s*["']([^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi, "$2 ($1)")
    .replace(/<li\b[^>]*>/gi, "- ")
    .replace(/<br\s*\/?>|<\/(li|tr)>/gi, "\n")
    .replace(/<\/(p|div|h[1-6]|ul|ol|section|blockquote|table)>/gi, "\n\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (_, e: string) => ENTITIES[e]!)
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

// ---------- Qué corre sin aprobación ----------

type Tool = { name: string; description: string; inputSchema: Record<string, unknown> };

// Pedido 2026-12-21: "que sea amigable: que no pida permiso para todo, sino para
// guardar / publicar cambios". Leer corre solo; lo que cambia algo, se aprueba.

const READS = new Set("get list search find read fetch view query lookup count describe discover retrieve show check browse info".split(" "));
const WRITES = new Set(
  "create update delete remove add set edit write publish unpublish post put patch insert upload send move rename install activate deactivate trash restore save replace append run execute submit approve schedule import sync merge archive duplicate assign reset clear mark enable disable start stop cancel invite share".split(" "),
);
// Sustantivos que también son verbos: "get-post" lee una entrada, no la publica.
const NOUNS = new Set(["post", "share", "schedule", "archive", "set", "run", "import"]);

const words = (name: string) =>
  name
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);

// ¿El nombre dice que solo lee? Su primer verbo tiene que ser de lectura y no
// puede nombrar ninguno que cambie algo ("get-or-create"). Ante la duda, no.
export function looksReadOnly(name: string) {
  // "core/get-post": lo de adelante es de qué plugin viene.
  const list = words(name.split("/").pop() ?? name);
  const first = list.findIndex((w) => READS.has(w) || WRITES.has(w));
  if (first === -1 || !READS.has(list[first]!)) return false;
  return !list.slice(first + 1).some((w) => WRITES.has(w) && !NOUNS.has(w));
}

// Lo que declara el servidor manda; si no declara nada, el nombre.
export const readsOnly = (name: string, hint: boolean | null | undefined) => hint ?? looksReadOnly(name);

// Herramientas que ejecutan cualquier otra (el MCP Adapter de WordPress lee y
// escribe por execute-ability): se decide por la acción que piden, cada vez.
export const isExecutor = (name: string) => /execute[-_/]?abilit/i.test(name);

// Lo que respondió get-ability-info: ¿esa acción solo lee? Si no se entiende la
// respuesta o es de otra acción, no.
export function abilityReadsOnly(ability: string, infoText: string) {
  let info: { name?: unknown; meta?: { annotations?: Record<string, unknown> } } | null;
  try {
    info = JSON.parse(infoText);
  } catch {
    return false;
  }
  if (!info || typeof info !== "object" || info.name !== ability) return false;
  const a = info.meta?.annotations ?? {};
  if (a.destructive === true || a.destructiveHint === true) return false;
  const hint = a.readonly ?? a.readOnlyHint;
  return readsOnly(ability, typeof hint === "boolean" ? hint : null);
}

// Lo que decidió un admin para una herramienta: true = corre sola, false = pide
// aprobación. Sin regla vale lo que dice la herramienta.
export type ToolRules = Record<string, boolean>;

export const runsAlone = (name: string, hint: boolean | null | undefined, rules: ToolRules | undefined) =>
  !isExecutor(name) && (rules && Object.hasOwn(rules, name) ? rules[name] === true : readsOnly(name, hint));

// Al volver a probar la conexión: "corre sola" se conserva solo si la herramienta
// sigue igual (qué dice hacer y qué recibe). "Pide aprobación" queda siempre.
export function keepRules(rules: ToolRules | undefined, before: Tool[] | undefined, after: Tool[] | undefined): ToolRules {
  // Sin depender del orden de las claves: jsonb no lo conserva.
  const stable = (v: unknown): unknown =>
    Array.isArray(v)
      ? v.map(stable)
      : v && typeof v === "object"
        ? Object.fromEntries(
            Object.entries(v)
              .sort(([a], [b]) => (a < b ? -1 : 1))
              .map(([k, x]) => [k, stable(x)]),
          )
        : v;
  const print = (t: Tool | undefined) => t && JSON.stringify([t.description, stable(t.inputSchema)]);
  return Object.fromEntries(
    Object.entries(rules ?? {}).filter(([name, alone]) => {
      if (!alone) return true;
      const now = print(after?.find((t) => t.name === name));
      return !!now && now === print(before?.find((t) => t.name === name));
    }),
  );
}
