// Kommo por su API REST v4. Solo server: usa el token del cliente.
//
// Se conecta con un token de larga duración (1 día a 5 años), que genera un admin
// de Kommo en una integración privada → Claves y alcances. No tiene refresh: si
// vence o lo revocan, el sync falla con 401 y hay que cargar uno nuevo.
import { parseAmount, type CrmLead } from "./crm-shared";

export type KommoCredentials = {
  // Origen de la cuenta, p. ej. https://arteplac.kommo.com
  url: string;
  token: string;
};

export class KommoError extends Error {}

// La cuenta tiene la Chats API pero Kommo no deja leer esa conversación puntual
// (403 "Not enough rights"; en Arteplac ~1 de cada 9 de diciembre). No es un
// problema de la cuenta: se saltea esa conversación y se sigue.
export class KommoTalkForbidden extends KommoError {}

// Mismo criterio que Odoo: las abiertas más las cerradas de los últimos LEAD_DAYS días.
// 95 y no 90: el selector muestra los últimos tres meses calendario, y el primero
// puede arrancar hasta 92 días atrás (CRM_HISTORY_DAYS en lib/period.ts).
const LEAD_DAYS = 95;
const PAGE_LIMIT = 250;
// Tope de páginas por sync (10.000 leads): Kommo no permite pedir "abiertas o
// recientes" en una sola consulta, así que se recorre por fecha de creación.
const MAX_PAGES = 40;

// Kommo fija estas dos etapas en todas las cuentas y embudos.
const WON_STATUS = 142;
const LOST_STATUS = 143;

// Propiedades que usa la intranet, por nombre de campo (igual que en Odoo).
const TICKET_FIELD = /^ticket$/i;
const AD_FIELD = /^anuncio$/i;
// El origen sale de utm_source (campo de seguimiento que Kommo completa solo
// desde formularios y anuncios) y no de la "fuente" de Kommo: en Arteplac la
// fuente es la sucursal que recibió el lead, no el canal que lo trajo.
const UTM_SOURCE_FIELD = /^utm_source$/i;

// Los valores de utm_source vienen como los cargó cada campaña ("meta", "google",
// "ig"): se traducen al nombre del canal. Lo que no está acá se muestra tal cual.
const SOURCE_LABELS: Record<string, string> = {
  meta: "Meta",
  facebook: "Meta",
  fb: "Meta",
  google: "Google Ads",
  ig: "Instagram",
  instagram: "Instagram",
};

// Acepta el subdominio suelto ("arteplac"), el dominio o cualquier URL de la cuenta.
export function normalizeKommoUrl(raw: string) {
  const value = raw.trim().replace(/\/+$/, "");
  if (!value) throw new KommoError("Falta la cuenta de Kommo.");
  if (/^[a-z0-9-]+$/i.test(value)) return `https://${value.toLowerCase()}.kommo.com`;

  const url = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`);
  if (!/\.(kommo\.com|amocrm\.(com|ru))$/i.test(url.hostname)) {
    throw new KommoError("La cuenta de Kommo no es válida (ej.: empresa.kommo.com).");
  }
  return `https://${url.hostname.toLowerCase()}`;
}

// Kommo admite 7 pedidos por segundo por cuenta y responde 429 si se pasan (y si
// se insiste, bloquea la IP). Todos los pedidos de una cuenta salen espaciados por
// este margen, aunque se lancen en paralelo, y un 429 se reintenta esperando lo
// que pida Kommo (Retry-After) o cada vez más. Dos syncs a la vez desde procesos
// distintos (el cron y una vista abierta) igual pueden chocar: ahí actúa el reintento.
const MIN_GAP_MS = 180;
const RETRIES = 4;
const nextSlot = new Map<string, number>();
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// El motivo real de un "fetch failed" de Node (ECONNRESET, UND_ERR_CONNECT_TIMEOUT…).
export const networkCause = (e: unknown) => {
  const cause = (e as { cause?: { code?: string; message?: string } })?.cause;
  return cause?.code ?? cause?.message ?? (e instanceof Error ? e.message : "error de red");
};

async function waitSlot(account: string) {
  const now = Date.now();
  const at = Math.max(now, nextSlot.get(account) ?? 0);
  nextSlot.set(account, at + MIN_GAP_MS);
  if (at > now) await sleep(at - now);
}

async function request(url: string, token: string, attempt = 0): Promise<Response> {
  await waitSlot(new URL(url).host);
  let res: Response;
  try {
    res = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
  } catch (e) {
    // Corte de red ("fetch failed": conexión reseteada, timeout): se reintenta igual que un 429.
    if (attempt >= RETRIES) throw new KommoError(`No se pudo conectar con Kommo (${networkCause(e)}).`);
    await sleep(1000 * 2 ** attempt);
    return request(url, token, attempt + 1);
  }
  if (res.status !== 429 || attempt >= RETRIES) return res;
  const retryAfter = Number(res.headers.get("retry-after"));
  await sleep(Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(retryAfter, 10) * 1000 : 1000 * 2 ** attempt);
  return request(url, token, attempt + 1);
}

async function api<T>({ url, token }: KommoCredentials, path: string, params: Record<string, string | number> = {}) {
  const query = new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)]));
  const res = await request(`${url}/api/v4/${path}${query.size ? `?${query}` : ""}`, token);
  if (res.status === 429) throw new KommoError("Kommo está limitando los pedidos (429): se pidió demasiado seguido. Se reintenta en el próximo sync.");
  // Kommo responde 204 cuando una lista no tiene (más) resultados.
  if (res.status === 204) return null;
  if (res.status === 401) throw new KommoError("Kommo rechazó el token: puede haber vencido o haber sido revocado. Generá uno nuevo.");
  if (res.status === 403) throw new KommoError("El token de Kommo no tiene permiso para leer los leads. Tiene que generarlo un administrador.");
  if (res.status === 404) throw new KommoError("No se encontró esa cuenta de Kommo. Revisá el subdominio.");
  if (!res.ok) throw new KommoError(`Kommo respondió ${res.status}.`);
  return (await res.json()) as T;
}

// Prueba la conexión antes de guardar: devuelve el nombre de la cuenta.
export async function kommoAccount(creds: KommoCredentials) {
  const account = await api<{ name?: string; subdomain?: string }>(creds, "account");
  return account?.name || account?.subdomain || creds.url;
}

type KommoStatus = { id: number; name: string; sort: number };
type KommoPipeline = { id: number; name: string; sort: number; is_archive?: boolean; _embedded: { statuses: KommoStatus[] } };

// Etapas en el orden del CRM. Con más de un embudo se antepone el nombre del
// embudo: "Contactado" puede existir en varios y en la intranet se cuentan juntas.
// Ganada y perdida son comunes a todos y van sin prefijo.
async function getPipelines(creds: KommoCredentials) {
  const body = await api<{ _embedded: { pipelines: KommoPipeline[] } }>(creds, "leads/pipelines");
  const pipelines = (body?._embedded.pipelines ?? []).filter((p) => !p.is_archive).sort((a, b) => a.sort - b.sort);
  const several = pipelines.length > 1;

  const stageName = new Map<string, string>();
  const order: string[] = [];
  let won = "Ganada";
  let lost = "Perdida";
  for (const pipeline of pipelines) {
    for (const status of [...pipeline._embedded.statuses].sort((a, b) => a.sort - b.sort)) {
      if (status.id === WON_STATUS) won = status.name;
      else if (status.id === LOST_STATUS) lost = status.name;
      else {
        const name = several ? `${pipeline.name} · ${status.name}` : status.name;
        stageName.set(`${pipeline.id}:${status.id}`, name);
        order.push(name);
      }
    }
  }
  // Las cerradas van al final del embudo, una sola vez.
  order.push(won, lost);
  return { stageName, order, won, lost };
}

async function getUsers(creds: KommoCredentials) {
  const names = new Map<number, string>();
  for (let page = 1; page <= MAX_PAGES; page++) {
    const body = await api<{ _embedded: { users: { id: number; name: string }[] } }>(creds, "users", { page, limit: PAGE_LIMIT });
    const users = body?._embedded.users ?? [];
    for (const u of users) names.set(u.id, u.name);
    if (users.length < PAGE_LIMIT) break;
  }
  return names;
}

type KommoField = { field_name?: string; field_code?: string | null; values?: { value?: unknown }[] };
type KommoLead = {
  id: number;
  name: string;
  price: number | null;
  status_id: number;
  pipeline_id: number;
  responsible_user_id: number | null;
  created_at: number;
  // Cuándo se cerró (ganada o perdida); null si sigue abierta.
  closed_at?: number | null;
  custom_fields_values: KommoField[] | null;
  _embedded?: {
    tags?: { name: string }[];
    // Solo si se pide with=contacts.
    contacts?: { id: number; is_main?: boolean }[];
  };
};

type KommoContact = { id: number; name?: string; created_at: number; custom_fields_values: KommoField[] | null };

// Ids por pedido (viajan en la URL) y pedidos a la vez: Kommo admite 7 por segundo.
const ID_BATCH = 50;
const ID_PARALLEL = 4;

// Alta y teléfono de los contactos de los leads, por id. Con eso se distingue un
// lead nuevo de un contacto que ya estaba en la cuenta (lib/crm-shared.ts).
async function getContacts(creds: KommoCredentials, ids: number[]) {
  const found = new Map<number, { createdAt: string; phoneKey: string | null; name: string | null }>();
  const batches: number[][] = [];
  for (let i = 0; i < ids.length; i += ID_BATCH) batches.push(ids.slice(i, i + ID_BATCH));

  for (let i = 0; i < batches.length; i += ID_PARALLEL) {
    const bodies = await Promise.all(
      batches.slice(i, i + ID_PARALLEL).map((batch) =>
        api<{ _embedded: { contacts: KommoContact[] } }>(creds, "contacts", {
          limit: PAGE_LIMIT,
          ...Object.fromEntries(batch.map((id, n) => [`filter[id][${n}]`, id])),
        }),
      ),
    );
    for (const body of bodies) {
      for (const c of body?._embedded.contacts ?? []) {
        // Kommo guarda "+5491131899549"; a mano lo cargan de cualquier forma. Los
        // últimos 10 dígitos son el número sin prefijos.
        const digits = String(fieldOf(c.custom_fields_values, /^phone$/i) ?? "").replace(/\D/g, "");
        found.set(c.id, {
          createdAt: new Date(c.created_at * 1000).toISOString(),
          phoneKey: digits.length >= 8 ? digits.slice(-10) : null,
          name: textOf(c.name),
        });
      }
    }
  }
  return found;
}

// Por nombre o por código: los campos de seguimiento traen field_code (UTM_SOURCE)
// aunque alguien les cambie el nombre visible.
const fieldOf = (fields: KommoField[] | null, label: RegExp) =>
  (fields ?? []).find((f) => (f.field_name && label.test(f.field_name)) || (f.field_code && label.test(f.field_code)))
    ?.values?.[0]?.value;

const textOf = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim() : null);

const sourceOf = (fields: KommoField[] | null) => {
  const raw = textOf(fieldOf(fields, UTM_SOURCE_FIELD));
  return raw ? (SOURCE_LABELS[raw.toLowerCase()] ?? raw) : null;
};

export async function readKommo(creds: KommoCredentials): Promise<{ leads: CrmLead[]; stages: string[] }> {
  const [pipelines, users] = await Promise.all([getPipelines(creds), getUsers(creds)]);
  const since = Math.floor(Date.now() / 1000) - LEAD_DAYS * 86_400;

  const leads: CrmLead[] = [];
  // Contacto principal de cada lead; sus datos se piden al final, todos juntos.
  const contactOf = new Map<string, number>();
  for (let page = 1; page <= MAX_PAGES; page++) {
    const body = await api<{ _embedded: { leads: KommoLead[] } }>(creds, "leads", {
      page,
      limit: PAGE_LIMIT,
      with: "contacts",
      "order[created_at]": "desc",
    });
    const rows = body?._embedded.leads ?? [];

    for (const r of rows) {
      const won = r.status_id === WON_STATUS;
      const lost = r.status_id === LOST_STATUS;
      // Las cerradas antes del período no suman; las abiertas se traen siempre. Se
      // mira el cierre y no la creación: una venta de hoy cuenta aunque el lead sea viejo.
      if ((won || lost) && (r.closed_at || r.created_at) < since) continue;

      const contacts = r._embedded?.contacts ?? [];
      const contact = contacts.find((c) => c.is_main) ?? contacts[0];
      if (contact) contactOf.set(String(r.id), contact.id);

      leads.push({
        externalId: String(r.id),
        name: r.name,
        stage: won ? pipelines.won : lost ? pipelines.lost : (pipelines.stageName.get(`${r.pipeline_id}:${r.status_id}`) ?? null),
        source: sourceOf(r.custom_fields_values),
        owner: r.responsible_user_id ? (users.get(r.responsible_user_id) ?? null) : null,
        ad: textOf(fieldOf(r.custom_fields_values, AD_FIELD)),
        tags: (r._embedded?.tags ?? []).map((t) => t.name).filter(Boolean),
        // El valor de venta es el campo nativo de Kommo; un "Ticket" propio, si lo
        // cargan, manda sobre él (mismo criterio que en Odoo).
        amount: parseAmount(fieldOf(r.custom_fields_values, TICKET_FIELD)) ?? parseAmount(r.price),
        temperature: "new",
        createdAt: new Date(r.created_at * 1000).toISOString(),
        // Kommo no guarda cuándo cambió la etapa (updated_at cambia con cualquier edición).
        stageChangedAt: null,
        // Se completan abajo, con los contactos.
        contactCreatedAt: null,
        phoneKey: null,
        contactName: null,
        lost,
        wonByCrm: won,
        wonAt: won && r.closed_at ? new Date(r.closed_at * 1000).toISOString() : null,
      });
    }
    if (rows.length < PAGE_LIMIT) break;
  }

  const contacts = await getContacts(creds, [...new Set(contactOf.values())]);
  for (const lead of leads) {
    const contact = contacts.get(contactOf.get(lead.externalId) ?? -1);
    if (!contact) continue;
    lead.contactCreatedAt = contact.createdAt;
    lead.phoneKey = contact.phoneKey;
    lead.contactName = contact.name;
  }

  return { leads, stages: pipelines.order };
}

// ---------- Actividad de los chats ----------

// Un mensaje de chat según la API de eventos: quién, cuándo y en qué
// conversación, sin el texto (eso es otro permiso: "External chat history").
export type KommoChatEvent = {
  id: string;
  talkId: number;
  // Lead del chat; null si la conversación es de un contacto sin lead.
  leadId: string | null;
  incoming: boolean;
  // Usuario de Kommo que lo envió; null si no salió de un usuario (entrantes,
  // respuestas desde la app de WhatsApp del teléfono, bots).
  userId: number | null;
  origin: string | null;
  at: string;
};

type RawChatEvent = {
  id: string;
  type: string;
  entity_id: number;
  entity_type: string;
  created_by: number;
  created_at: number;
  value_after?: { message?: { talk_id?: number; origin?: string } }[];
};

// Kommo devuelve los eventos del más nuevo al más viejo, hasta 250 por página.
const EVENT_PAGE = 250;

// Mensajes de chat entre `from` y `to` (segundos Unix), del más nuevo al más
// viejo. Corta en `maxPages`: `truncated` avisa que quedaron más viejos sin leer.
export async function readKommoChatEvents(
  creds: KommoCredentials,
  { from, to, maxPages }: { from: number; to?: number; maxPages: number },
): Promise<{ events: KommoChatEvent[]; truncated: boolean }> {
  const events = new Map<string, KommoChatEvent>();
  let truncated = false;

  for (let page = 1; ; page++) {
    const body = await api<{ _embedded: { events: RawChatEvent[] }; _links?: { next?: unknown } }>(creds, "events", {
      page,
      limit: EVENT_PAGE,
      "filter[type]": "incoming_chat_message,outgoing_chat_message",
      "filter[created_at][from]": from,
      ...(to ? { "filter[created_at][to]": to } : {}),
    });
    for (const e of body?._embedded.events ?? []) {
      const message = e.value_after?.[0]?.message;
      if (!message?.talk_id) continue;
      // Por id: entre una página y la siguiente Kommo puede repetir alguno.
      events.set(e.id, {
        id: e.id,
        talkId: message.talk_id,
        leadId: e.entity_type === "lead" ? String(e.entity_id) : null,
        incoming: e.type === "incoming_chat_message",
        userId: e.created_by || null,
        origin: message.origin ?? null,
        at: new Date(e.created_at * 1000).toISOString(),
      });
    }
    if (!body?._links?.next) break;
    if (page >= maxPages) {
      truncated = true;
      break;
    }
  }
  return { events: [...events.values()], truncated };
}

// ---------- Cambios de etapa ----------

// Un lead que pasó de una etapa a otra. Las etapas van con el mismo nombre que
// readKommo les da a los leads (intranet_leads.stage); null si ya no existe.
export type KommoStageEvent = { id: string; leadId: string; from: string | null; to: string | null; at: string };

type RawLeadStatus = { lead_status?: { id: number; pipeline_id: number } }[];
type RawStageEvent = { id: string; entity_id: number; created_at: number; value_before?: RawLeadStatus; value_after?: RawLeadStatus };

// Cambios de etapa entre `from` y `to` (segundos Unix), del más nuevo al más
// viejo. Corta en `maxPages`, como readKommoChatEvents.
export async function readKommoStageEvents(
  creds: KommoCredentials,
  { from, to, maxPages }: { from: number; to?: number; maxPages: number },
): Promise<{ events: KommoStageEvent[]; truncated: boolean }> {
  const pipelines = await getPipelines(creds);
  const nameOf = (raw?: RawLeadStatus) => {
    const status = raw?.[0]?.lead_status;
    if (!status) return null;
    if (status.id === WON_STATUS) return pipelines.won;
    if (status.id === LOST_STATUS) return pipelines.lost;
    return pipelines.stageName.get(`${status.pipeline_id}:${status.id}`) ?? null;
  };

  const events = new Map<string, KommoStageEvent>();
  let truncated = false;
  for (let page = 1; ; page++) {
    const body = await api<{ _embedded: { events: RawStageEvent[] }; _links?: { next?: unknown } }>(creds, "events", {
      page,
      limit: EVENT_PAGE,
      "filter[type]": "lead_status_changed",
      "filter[created_at][from]": from,
      ...(to ? { "filter[created_at][to]": to } : {}),
    });
    for (const e of body?._embedded.events ?? []) {
      events.set(e.id, {
        id: e.id,
        leadId: String(e.entity_id),
        from: nameOf(e.value_before),
        to: nameOf(e.value_after),
        at: new Date(e.created_at * 1000).toISOString(),
      });
    }
    if (!body?._links?.next) break;
    if (page >= maxPages) {
      truncated = true;
      break;
    }
  }
  return { events: [...events.values()], truncated };
}

type SaleValue = { sale_field_value?: { sale?: number } }[];
type RawSaleEvent = { entity_id: number; created_at: number; value_before?: SaleValue; value_after?: SaleValue };

// Cuándo se cargó por primera vez el Presupuesto (campo nativo "price") de cada
// lead, por id, según la API de eventos (sale_field_changed). Para clientes que
// cargan el presupuesto solo con la venta confirmada (won_by_amount en
// lib/crm-sync.ts): la venta cuenta ese día. Un lead sin evento no aparece.
export async function readKommoAmountDates(creds: KommoCredentials, ids: string[]) {
  const found = new Map<string, number>();
  const sale = (raw?: SaleValue) => Number(raw?.[0]?.sale_field_value?.sale) || 0;
  for (let i = 0; i < ids.length; i += ID_BATCH) {
    const filter = Object.fromEntries(ids.slice(i, i + ID_BATCH).map((id, n) => [`filter[entity_id][${n}]`, id]));
    for (let page = 1; page <= MAX_PAGES; page++) {
      const body = await api<{ _embedded: { events: RawSaleEvent[] }; _links?: { next?: unknown } }>(creds, "events", {
        page,
        limit: EVENT_PAGE,
        "filter[type]": "sale_field_changed",
        "filter[entity]": "lead",
        ...filter,
      });
      for (const e of body?._embedded.events ?? []) {
        // Solo el paso de vacío a un monto: una corrección posterior no mueve la venta.
        if (sale(e.value_before) > 0 || sale(e.value_after) <= 0) continue;
        const id = String(e.entity_id);
        const at = found.get(id);
        if (at === undefined || e.created_at < at) found.set(id, e.created_at);
      }
      if (!body?._links?.next) break;
    }
  }
  return new Map([...found].map(([id, at]) => [id, new Date(at * 1000).toISOString()]));
}

// Nombres de los usuarios de la cuenta, por id.
export const kommoUsers = getUsers;

// Nombre y responsable de leads puntuales, por id: los de chats cuyo lead el sync
// de oportunidades no trajo (cerrados hace más de LEAD_DAYS).
export async function readKommoLeadOwners(creds: KommoCredentials, ids: string[]) {
  const found = new Map<string, { name: string; owner: string | null }>();
  if (!ids.length) return found;
  const users = await getUsers(creds);
  // De a 50: los ids viajan en la URL.
  for (let i = 0; i < ids.length; i += 50) {
    const filter = Object.fromEntries(ids.slice(i, i + 50).map((id, n) => [`filter[id][${n}]`, id]));
    const body = await api<{ _embedded: { leads: KommoLead[] } }>(creds, "leads", { limit: PAGE_LIMIT, ...filter });
    for (const l of body?._embedded.leads ?? []) {
      found.set(String(l.id), { name: l.name, owner: l.responsible_user_id ? (users.get(l.responsible_user_id) ?? null) : null });
    }
  }
  return found;
}

// ---------- Texto de los chats (Chats API) ----------

// Si la cuenta deja leer el texto de los mensajes (GET talks/{id}/messages). Pide
// el add-on Chats API activo en la cuenta de Kommo y un token generado con el
// alcance de historial de chats: un token de larga duración se queda con los
// alcances que tenía al generarse. Kommo responde 403 con dos detalles:
// "Feature not available for current account" (sin add-on) o "Invalid scope"
// (con add-on, token viejo). Solo lee: se puede llamar al renderizar.
export type KommoChatAccess = "ok" | "not_available" | "no_scope" | "no_talks" | "error";

export async function kommoChatAccess({ url, token }: KommoCredentials): Promise<KommoChatAccess> {
  try {
    const list = await request(`${url}/api/v4/talks?limit=1`, token);
    if (list.status === 204) return "no_talks";
    if (!list.ok) return "error";
    const body = (await list.json()) as { _embedded?: { talks?: { talk_id: number }[] } };
    const talk = body._embedded?.talks?.[0]?.talk_id;
    if (!talk) return "no_talks";

    const res = await request(`${url}/api/v4/talks/${talk}/messages?limit=1`, token);
    if (res.ok || res.status === 204) return "ok";
    if (res.status !== 403) return "error";
    const detail = String(((await res.json().catch(() => null)) as { detail?: string } | null)?.detail ?? "");
    return /scope/i.test(detail) ? "no_scope" : "not_available";
  } catch {
    return "error";
  }
}

// Un mensaje de una conversación, con el texto. `kind`: text, picture, video,
// voice, audio, file, sticker, location… (message_type de Kommo). Los links de
// los adjuntos (drive-g.kommo.com) se abren sin token.
export type KommoMessage = {
  id: string;
  talkId: number;
  incoming: boolean;
  kind: string;
  // Quién lo escribió según Kommo: el contacto, un usuario o "WhatsApp Business"
  // (las respuestas desde la app del teléfono llegan como bot con ese nombre).
  author: string | null;
  authorType: string | null;
  text: string;
  at: string;
  attachment: { type: string; link: string; name: string | null } | null;
};

type RawMessage = {
  id: string;
  type: "incoming" | "outgoing";
  message_type?: string;
  author?: { type?: string; name?: string } | null;
  text?: string | null;
  created_at: number;
  attachment?: { type?: string; link?: string; file_name?: string } | null;
};

const MESSAGE_PAGE = 250;

// Mensajes de una conversación, del más viejo al más nuevo. Kommo los da del más
// nuevo al más viejo: con más de maxPages páginas quedan afuera los más viejos
// (`truncated`). Con `stopBefore` (ms) deja de pedir páginas al llegar a un
// mensaje anterior a ese momento: lo ya guardado (lib/crm-message-sync.ts). Pide
// la Chats API (ver kommoChatAccess).
export async function readKommoTalkMessages(
  { url, token }: KommoCredentials,
  talkId: number,
  maxPages = 4,
  stopBefore?: number,
): Promise<{ messages: KommoMessage[]; truncated: boolean }> {
  const messages: KommoMessage[] = [];
  let truncated = false;
  for (let page = 1; ; page++) {
    const res = await request(`${url}/api/v4/talks/${talkId}/messages?limit=${MESSAGE_PAGE}&page=${page}`, token);
    if (res.status === 204) break;
    if (res.status === 403) {
      const detail = String(((await res.json().catch(() => null)) as { detail?: string } | null)?.detail ?? "");
      if (/rights/i.test(detail)) throw new KommoTalkForbidden("Kommo no deja leer esta conversación (no hay permisos sobre ella).");
      throw new KommoError("Kommo no deja leer las conversaciones: falta la Chats API o un token con el permiso de historial de chats.");
    }
    if (res.status === 401) throw new KommoError("Kommo rechazó el token: puede haber vencido o haber sido revocado. Generá uno nuevo.");
    if (res.status === 429) throw new KommoError("Kommo está limitando los pedidos (429). Probá de nuevo en unos segundos.");
    if (!res.ok) throw new KommoError(`Kommo respondió ${res.status}.`);
    const body = (await res.json()) as { _embedded?: { messages?: RawMessage[] }; _links?: { next?: unknown } };
    const pageMessages = body._embedded?.messages ?? [];
    for (const m of pageMessages) {
      messages.push({
        id: m.id,
        talkId,
        incoming: m.type === "incoming",
        kind: m.message_type ?? "text",
        author: m.author?.name || null,
        authorType: m.author?.type ?? null,
        text: m.text ?? "",
        at: new Date(m.created_at * 1000).toISOString(),
        attachment: m.attachment?.link
          ? { type: m.attachment.type ?? m.message_type ?? "file", link: m.attachment.link, name: m.attachment.file_name ?? null }
          : null,
      });
    }
    if (!body._links?.next) break;
    if (stopBefore !== undefined && pageMessages.some((m) => m.created_at * 1000 < stopBefore)) break;
    if (page >= maxPages) {
      truncated = true;
      break;
    }
  }
  return { messages: messages.reverse(), truncated };
}
