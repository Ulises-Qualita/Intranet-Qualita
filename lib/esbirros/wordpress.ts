// WordPress de un cliente por su API REST (wp-json), con un usuario y una
// contraseña de aplicación (Usuarios → Perfil → Contraseñas de aplicación). Solo
// server. Leer corre solo; crear y editar pasan por la aprobación de una persona
// (lib/esbirros/actions.ts) antes de llegar acá.
import type Anthropic from "@anthropic-ai/sdk";
import { guardedFetch, safeUrl } from "./safe-url";

export type WpAuth = { url: string; username: string; password: string };

class WpError extends Error {}

const TYPES = { paginas: "pages", entradas: "posts" } as const;
type WpType = keyof typeof TYPES;
const STATUSES = ["draft", "pending", "private", "publish"] as const;

// Más que esto de contenido no le sirve al modelo y cuesta tokens en cada vuelta.
const MAX_CONTENT = 40_000;

function apiUrl(site: string, path: string) {
  const base = safeUrl(site);
  if (typeof base === "string") throw new WpError(base);
  const root = base.pathname.replace(/\/+$/, "");
  return new URL(`${base.origin}${root}/wp-json/${path}`);
}

async function wp(auth: WpAuth, path: string, init: { method?: string; body?: unknown } = {}) {
  const url = apiUrl(auth.url, path);
  const res = await guardedFetch(url, {
    method: init.method ?? "GET",
    headers: {
      Authorization: `Basic ${Buffer.from(`${auth.username}:${auth.password.replace(/\s+/g, "")}`).toString("base64")}`,
      Accept: "application/json",
      ...(init.body ? { "Content-Type": "application/json" } : {}),
    },
    body: init.body ? JSON.stringify(init.body) : undefined,
  });
  const text = await res.text();
  let data: unknown = null;
  try {
    data = JSON.parse(text);
  } catch {
    // Un HTML en vez de JSON: no es la API de WordPress (o un firewall la tapa).
    throw new WpError(res.ok ? "El sitio no respondió como un WordPress (¿la API REST está apagada?)." : `El sitio respondió ${res.status}.`);
  }
  if (!res.ok) {
    const message = (data as { message?: string } | null)?.message;
    if (res.status === 401 || res.status === 403) throw new WpError(`WordPress no dejó entrar con ese usuario (${message ?? res.status}).`);
    throw new WpError(message ? `WordPress: ${message}` : `WordPress respondió ${res.status}.`);
  }
  return data;
}

// Para "Probar": quién es el usuario y si puede editar.
export async function checkWordPress(auth: WpAuth): Promise<{ account: string }> {
  const me = (await wp(auth, "wp/v2/users/me?context=edit")) as { name?: string; roles?: string[] };
  const roles = me.roles?.length ? ` (${me.roles.join(", ")})` : "";
  return { account: `${me.name ?? auth.username}${roles}` };
}

const type = (v: unknown): WpType => {
  if (v === "paginas" || v === "entradas") return v;
  throw new WpError('El tipo tiene que ser "paginas" o "entradas".');
};
const id = (v: unknown) => {
  const n = typeof v === "number" ? v : Number(v);
  if (!Number.isInteger(n) || n <= 0) throw new WpError("Falta el id.");
  return n;
};
const text = (v: unknown) => (typeof v === "string" && v.trim() ? v : undefined);

type WpPost = {
  id: number;
  status: string;
  link: string;
  modified: string;
  title?: { raw?: string; rendered?: string };
  content?: { raw?: string; rendered?: string };
  excerpt?: { raw?: string };
};

const typeProp = { type: "string", enum: ["paginas", "entradas"], description: "Páginas o entradas (posts) del blog." } as const;

// Lo que no cambia nada: corre sin aprobación.
export const WP_READ_TOOLS: Anthropic.Tool[] = [
  {
    name: "wp_buscar",
    description: "Lista páginas o entradas del WordPress del cliente (id, título, estado, link y última modificación). Sin texto de búsqueda trae las más recientes.",
    input_schema: {
      type: "object",
      properties: { tipo: typeProp, buscar: { type: "string", description: "Texto a buscar en título y contenido." } },
      required: ["tipo"],
    },
  },
  {
    name: "wp_leer",
    description:
      "Lee una página o entrada del WordPress del cliente: título, contenido (HTML guardado), extracto y estado. En sitios armados con constructores visuales (Elementor, Divi) el contenido guardado puede no ser lo que se ve.",
    input_schema: { type: "object", properties: { tipo: typeProp, id: { type: "integer" } }, required: ["tipo", "id"] },
  },
];

// Lo que escribe en el sitio: queda pendiente hasta que una persona lo aprueba.
export const WP_WRITE_TOOLS: Anthropic.Tool[] = [
  {
    name: "wp_editar",
    description:
      "Propone un cambio en una página o entrada existente del WordPress del cliente. No se aplica solo: queda pendiente hasta que una persona del equipo lo aprueba. Mandá solo los campos que cambian; el contenido va completo (reemplaza al anterior).",
    input_schema: {
      type: "object",
      properties: {
        tipo: typeProp,
        id: { type: "integer" },
        titulo: { type: "string" },
        contenido: { type: "string", description: "HTML completo nuevo." },
        extracto: { type: "string" },
        estado: { type: "string", enum: [...STATUSES] },
        motivo: { type: "string", description: "En una línea, qué cambia y por qué, para quien aprueba." },
      },
      required: ["tipo", "id", "motivo"],
    },
  },
  {
    name: "wp_crear_borrador",
    description: "Propone crear una página o entrada nueva como borrador en el WordPress del cliente (nunca publicada). Queda pendiente hasta que una persona la aprueba.",
    input_schema: {
      type: "object",
      properties: {
        tipo: typeProp,
        titulo: { type: "string" },
        contenido: { type: "string", description: "HTML." },
        extracto: { type: "string" },
        motivo: { type: "string", description: "En una línea, para qué es, para quien aprueba." },
      },
      required: ["tipo", "titulo", "contenido", "motivo"],
    },
  },
];

const WRITE_NAMES = new Set(WP_WRITE_TOOLS.map((t) => t.name));
export const isWpWrite = (name: string) => WRITE_NAMES.has(name);

// Resumen para la tarjeta de aprobación.
export function wpSummary(name: string, input: Record<string, unknown>) {
  const what = input.tipo === "entradas" ? "la entrada" : "la página";
  const reason = text(input.motivo) ? `: ${String(input.motivo).trim()}` : "";
  if (name === "wp_crear_borrador") return `Crear como borrador ${what} "${String(input.titulo ?? "").trim()}"${reason}`;
  const fields = [input.titulo !== undefined && "título", input.contenido !== undefined && "contenido", input.extracto !== undefined && "extracto", input.estado !== undefined && `estado → ${input.estado}`].filter(Boolean);
  return `Editar ${what} #${input.id} (${fields.join(", ") || "sin cambios"})${reason}`;
}

export async function runWordPress(auth: WpAuth, name: string, input: Record<string, unknown>): Promise<unknown> {
  if (name === "wp_buscar") {
    const t = TYPES[type(input.tipo)];
    const q = text(input.buscar);
    const params = new URLSearchParams({ per_page: "20", status: "any", context: "edit", orderby: q ? "relevance" : "modified", _fields: "id,title,status,link,modified" });
    if (q) params.set("search", q);
    const rows = (await wp(auth, `wp/v2/${t}?${params}`)) as WpPost[];
    return rows.map((p) => ({ id: p.id, titulo: p.title?.raw ?? p.title?.rendered ?? "", estado: p.status, link: p.link, modificada: p.modified }));
  }
  if (name === "wp_leer") {
    const p = (await wp(auth, `wp/v2/${TYPES[type(input.tipo)]}/${id(input.id)}?context=edit`)) as WpPost;
    const content = p.content?.raw ?? p.content?.rendered ?? "";
    return {
      id: p.id,
      titulo: p.title?.raw ?? "",
      estado: p.status,
      link: p.link,
      modificada: p.modified,
      extracto: p.excerpt?.raw ?? "",
      contenido: content.slice(0, MAX_CONTENT),
      ...(content.length > MAX_CONTENT ? { aviso: `El contenido sigue: se muestran ${MAX_CONTENT} de ${content.length} caracteres.` } : {}),
    };
  }
  if (name === "wp_editar") {
    const body: Record<string, unknown> = {};
    if (input.titulo !== undefined) body.title = String(input.titulo);
    if (input.contenido !== undefined) body.content = String(input.contenido);
    if (input.extracto !== undefined) body.excerpt = String(input.extracto);
    if (input.estado !== undefined) {
      if (!STATUSES.includes(input.estado as never)) throw new WpError("Estado no válido.");
      body.status = input.estado;
    }
    if (!Object.keys(body).length) throw new WpError("No hay nada para cambiar.");
    const p = (await wp(auth, `wp/v2/${TYPES[type(input.tipo)]}/${id(input.id)}`, { method: "POST", body })) as WpPost;
    return { ok: true, id: p.id, estado: p.status, link: p.link };
  }
  if (name === "wp_crear_borrador") {
    const body = { title: String(input.titulo ?? ""), content: String(input.contenido ?? ""), excerpt: text(input.extracto), status: "draft" };
    const p = (await wp(auth, `wp/v2/${TYPES[type(input.tipo)]}`, { method: "POST", body })) as WpPost;
    return { ok: true, id: p.id, estado: p.status, link: p.link };
  }
  throw new WpError(`No existe la herramienta ${name}.`);
}

export { WpError };
