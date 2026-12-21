// Odoo por JSON-RPC (/jsonrpc). Solo server: usa la API key del cliente.
//
// Se eligió JSON-RPC y no XML-RPC porque se resuelve con fetch y JSON, sin
// dependencias. La API key se saca en Odoo desde Preferencias → Seguridad de la
// cuenta → Nueva clave de API, y vale como contraseña en las llamadas.
import { ARCHIVED_STAGE, parseAmount, type CrmLead } from "./crm-shared";

export type OdooCredentials = {
  url: string;
  db: string;
  username: string;
  apiKey: string;
};

export class OdooError extends Error {}

// Oportunidades a traer: las abiertas más las cerradas de los últimos LEAD_DAYS días,
// que es lo que necesita el embudo y la tasa de conversión del período.
// 95 y no 90: el selector muestra los últimos tres meses calendario, y el primero
// puede arrancar hasta 92 días atrás (CRM_HISTORY_DAYS en lib/period.ts).
const LEAD_DAYS = 95;

const LEAD_FIELDS = [
  "id",
  "name",
  "partner_name",
  "stage_id",
  "source_id",
  // "Medio": se usa como origen cuando la oportunidad no tiene uno cargado.
  "medium_id",
  "user_id",
  "expected_revenue",
  "probability",
  "priority",
  "active",
  "create_date",
  // Último cambio de etapa: da el tiempo de respuesta Nuevo → Contactado.
  "date_last_stage_update",
  "tag_ids",
  // Propiedades del lead: ahí va el "Ticket" que cargan los vendedores.
  "lead_properties",
] as const;

type OdooLeadRow = {
  id: number;
  name: string;
  partner_name?: string | false;
  stage_id?: [number, string] | false;
  source_id?: [number, string] | false;
  medium_id?: [number, string] | false;
  user_id?: [number, string] | false;
  expected_revenue?: number | false;
  probability?: number | false;
  priority?: string | false;
  active?: boolean;
  create_date?: string;
  date_last_stage_update?: string | false;
  tag_ids?: number[];
  lead_properties?: OdooProperty[] | false;
};

// Una propiedad de Odoo, tal como viene en lead_properties. El nombre técnico
// cambia según el equipo de ventas que la definió, así que se busca por etiqueta.
type OdooProperty = { name: string; string: string; type: string; value?: unknown };

// Propiedades que usa la intranet, por su etiqueta: el monto de la venta y el
// anuncio que originó la oportunidad.
const TICKET_PROPERTY = /^ticket$/i;
const AD_PROPERTY = /^anuncio$/i;

const propertyOf = (properties: OdooProperty[] | false | undefined, label: RegExp) =>
  (properties || []).find((p) => label.test(p.string))?.value;

const textOf = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim() : null);

// La URL la carga un admin de la intranet; igual se valida el formato.
export function normalizeOdooUrl(raw: string) {
  const value = raw.trim().replace(/\/+$/, "");
  const url = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`);
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new OdooError("La dirección de Odoo no es válida.");
  return url.origin;
}

async function rpc<T>(url: string, service: string, method: string, args: unknown[]): Promise<T> {
  const res = await fetch(`${url}/jsonrpc`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", method: "call", params: { service, method, args } }),
    cache: "no-store",
  });
  if (!res.ok) throw new OdooError(`Odoo respondió ${res.status}.`);

  const body = (await res.json().catch(() => null)) as { result?: T; error?: { data?: { message?: string } } } | null;
  if (!body) throw new OdooError("Odoo devolvió una respuesta que no se pudo leer.");
  if (body.error) throw new OdooError(body.error.data?.message || "Odoo rechazó la consulta.");
  return body.result as T;
}

// Bases de la instancia. Odoo Online lo bloquea; ahí devuelve null.
export async function listOdooDatabases(url: string): Promise<string[] | null> {
  try {
    const bases = await rpc<string[]>(url, "db", "list", []);
    return Array.isArray(bases) && bases.length ? bases : null;
  } catch {
    return null;
  }
}

// Odoo devuelve false para cualquier fallo de login, sin decir cuál. Se consulta
// la lista de bases para separar "la base no es esa" de "usuario o clave".
async function loginError({ url, db }: OdooCredentials) {
  const bases = await listOdooDatabases(url);
  if (bases && !bases.includes(db)) {
    return `La base de datos "${db}" no existe en ese Odoo. Están: ${bases.join(", ")}.`;
  }
  return "Usuario o clave de API incorrectos. La clave se crea en Odoo, en Preferencias → Seguridad de la cuenta → Nueva clave de API, con el mismo usuario que cargaste acá.";
}

// Sesión abierta contra Odoo. El idioma va en cada llamada: sin él, Odoo
// responde con los nombres base (en inglés y con los prefijos internos) en vez de
// los que el equipo ve en su CRM.
export type OdooSession = { creds: OdooCredentials; uid: number; lang: string };

// Devuelve el uid del usuario; false si las credenciales no sirven.
export async function odooLogin(creds: OdooCredentials) {
  const { url, db, username, apiKey } = creds;
  const uid = await rpc<number | false>(url, "common", "authenticate", [db, username, apiKey, {}]);
  if (!uid) throw new OdooError(await loginError(creds));
  return uid;
}

export async function odooConnect(creds: OdooCredentials): Promise<OdooSession> {
  const uid = await odooLogin(creds);
  const [user] = await query<{ lang?: string }[]>({ creds, uid, lang: "en_US" }, "res.users", "read", [[uid], ["lang"]]);
  return { creds, uid, lang: user?.lang || "en_US" };
}

async function query<T>(
  { creds, uid, lang }: OdooSession,
  model: string,
  method: string,
  args: unknown[],
  kwargs: { context?: Record<string, unknown>; [k: string]: unknown } = {},
) {
  const withLang = { ...kwargs, context: { lang, ...kwargs.context } };
  return rpc<T>(creds.url, "object", "execute_kw", [creds.db, uid, creds.apiKey, model, method, args, withLang]);
}

// Etapas del pipeline en el orden que tienen en Odoo: ordena el embudo.
export async function getOdooStages(session: OdooSession) {
  const rows = await query<{ id: number; name: string }[]>(session, "crm.stage", "search_read", [[], ["id", "name"]], {
    order: "sequence asc",
  });
  return rows.map((s) => s.name);
}

// Odoo marca la prioridad con estrellas ('0' a '3'); la intranet usa temperatura.
const temperatureOf = (priority: string | false | undefined, probability: number | false | undefined) => {
  if (priority === "3") return "hot";
  if (priority === "2") return "warm";
  if (typeof probability === "number" && probability >= 50) return "neg";
  return "new";
};

export async function getOdooOpportunities(session: OdooSession): Promise<CrmLead[]> {
  const since = new Date(Date.now() - LEAD_DAYS * 86_400_000).toISOString().slice(0, 19).replace("T", " ");
  const rows = await query<OdooLeadRow[]>(
    session,
    "crm.lead",
    "search_read",
    [
      ["&", ["type", "=", "opportunity"], "|", ["active", "=", true], ["create_date", ">=", since]],
      [...LEAD_FIELDS],
    ],
    // active_test en false trae también las archivadas (las perdidas).
    { context: { active_test: false }, order: "create_date desc", limit: 2000 },
  );

  // tag_ids viene como lista de ids: los nombres se piden aparte, una sola vez.
  const tagIds = [...new Set(rows.flatMap((r) => r.tag_ids ?? []))];
  const tags = tagIds.length
    ? await query<{ id: number; name: string }[]>(session, "crm.tag", "search_read", [[["id", "in", tagIds]], ["id", "name"]])
    : [];
  const tagName = new Map(tags.map((t) => [t.id, t.name]));

  return rows.map((r) => ({
    externalId: String(r.id),
    name: r.partner_name || r.name,
    stage: r.stage_id ? r.stage_id[1] : null,
    source: r.source_id ? r.source_id[1] : r.medium_id ? r.medium_id[1] : null,
    owner: r.user_id ? r.user_id[1] : null,
    // El importe real de la venta es el ticket; el ingreso esperado queda de respaldo.
    amount: parseAmount(propertyOf(r.lead_properties, TICKET_PROPERTY)) ?? parseAmount(r.expected_revenue),
    hasTicket: parseAmount(propertyOf(r.lead_properties, TICKET_PROPERTY)) !== null,
    ad: textOf(propertyOf(r.lead_properties, AD_PROPERTY)),
    tags: (r.tag_ids ?? []).map((id) => tagName.get(id)).filter((t): t is string => !!t),
    temperature: temperatureOf(r.priority, r.probability),
    // Odoo devuelve las fechas en UTC y sin zona.
    createdAt: r.create_date ? utc(r.create_date) : new Date().toISOString(),
    stageChangedAt: r.date_last_stage_update ? utc(r.date_last_stage_update) : null,
    // No se lee el contacto de Odoo: ahí las oportunidades no nacen de una agenda importada.
    contactCreatedAt: null,
    phoneKey: null,
    contactName: null,
    // En Odoo las perdidas se archivan (active = false) y las ganadas quedan con
    // probabilidad 100. Ojo: si después se las mueve a una etapa posterior (en
    // fábrica, entregado…), Odoo les recalcula la probabilidad y dejan de figurar
    // como ganadas. Por eso el criterio final son las etapas elegidas por cliente.
    lost: r.active === false,
    wonByCrm: r.probability === 100 && r.active !== false,
    // Lo completa getOdooWonDates, solo para las ganadas.
    wonAt: null,
  }));
}

// Ids por consulta del historial (van en el dominio).
const HISTORY_BATCH = 200;

const utc = (odooDate: string) => `${odooDate.replace(" ", "T")}Z`;

// Cuándo pasó a ganada cada oportunidad: la primera vez que entró a una etapa
// ganada, según el historial de cambios de etapa de Odoo (mail.tracking.value).
// Es la primera y no la última porque después de la venta el lead sigue
// avanzando por etapas ganadas (En fábrica → En producción…), y eso no es otra
// venta. Las ganadas son las etapas elegidas por cliente o, si no hay, las que
// Odoo marca como ganadas. Las que no tienen esa entrada en el historial (se
// crearon ya ganadas, o son anteriores al historial) quedan afuera.
export async function getOdooWonDates(
  session: OdooSession,
  leadIds: string[],
  wonStages: string[] | undefined,
): Promise<Map<string, string>> {
  const won = new Map<string, string>();
  if (!leadIds.length) return won;

  const stages = await query<{ id: number; name: string; is_won: boolean }[]>(session, "crm.stage", "search_read", [
    [],
    ["id", "name", "is_won"],
  ]);
  const wonStageIds = new Set(
    stages.filter((s) => (wonStages?.length ? wonStages.includes(s.name) : s.is_won)).map((s) => s.id),
  );
  if (!wonStageIds.size) return won;

  for (let i = 0; i < leadIds.length; i += HISTORY_BATCH) {
    const ids = leadIds.slice(i, i + HISTORY_BATCH).map(Number);
    const [changes, messages] = await Promise.all([
      query<{ new_value_integer: number | false; mail_message_id: [number, string] | false; create_date: string }[]>(
        session,
        "mail.tracking.value",
        "search_read",
        [
          [
            ["field_id.name", "=", "stage_id"],
            ["mail_message_id.model", "=", "crm.lead"],
            ["mail_message_id.res_id", "in", ids],
          ],
          ["new_value_integer", "mail_message_id", "create_date"],
        ],
      ),
      query<{ id: number; res_id: number }[]>(session, "mail.message", "search_read", [
        [
          ["model", "=", "crm.lead"],
          ["res_id", "in", ids],
          ["tracking_value_ids", "!=", false],
        ],
        ["res_id"],
      ]),
    ]);
    const leadOf = new Map(messages.map((m) => [m.id, String(m.res_id)]));
    for (const change of changes) {
      if (!change.new_value_integer || !wonStageIds.has(change.new_value_integer) || !change.mail_message_id) continue;
      const lead = leadOf.get(change.mail_message_id[0]);
      if (!lead) continue;
      const at = utc(change.create_date);
      const first = won.get(lead);
      if (!first || at < first) won.set(lead, at);
    }
  }
  return won;
}

// ---------- Cambios de etapa ----------

// Un cambio de etapa, o un archivado (perdida) / recuperación, que en Odoo no mueve
// la etapa: va como entrada a ARCHIVED_STAGE o salida de ella (to = null).
export type OdooStageEvent = { id: string; leadId: string | null; from: string | null; to: string | null; at: string };

type TrackingRow = {
  id: number;
  create_date: string;
  field_id: [number, string];
  old_value_integer: number | false;
  new_value_integer: number | false;
  old_value_char: string | false;
  new_value_char: string | false;
  mail_message_id: [number, string] | false;
};

// Una página del historial (mail.tracking.value) desde `since`, del más viejo al más
// nuevo. El nombre de la etapa es el actual si todavía existe, como en intranet_leads.
export async function readOdooStageEvents(
  session: OdooSession,
  { since, offset, limit }: { since: string | null; offset: number; limit: number },
): Promise<OdooStageEvent[]> {
  const [stages, fields] = await Promise.all([
    query<{ id: number; name: string }[]>(session, "crm.stage", "search_read", [[], ["id", "name"]]),
    query<{ id: number; name: string }[]>(session, "ir.model.fields", "search_read", [
      [
        ["model", "=", "crm.lead"],
        ["name", "in", ["stage_id", "active"]],
      ],
      ["name"],
    ]),
  ]);
  const stageName = new Map(stages.map((s) => [s.id, s.name]));
  const activeField = fields.find((f) => f.name === "active")?.id;

  const rows = await query<TrackingRow[]>(
    session,
    "mail.tracking.value",
    "search_read",
    [
      [
        ["mail_message_id.model", "=", "crm.lead"],
        ["field_id", "in", fields.map((f) => f.id)],
        ...(since ? [["create_date", ">=", since.slice(0, 19).replace("T", " ")]] : []),
      ],
      ["create_date", "field_id", "old_value_integer", "new_value_integer", "old_value_char", "new_value_char", "mail_message_id"],
    ],
    { order: "id asc", offset, limit },
  );
  const messageIds = [...new Set(rows.flatMap((r) => (r.mail_message_id ? [r.mail_message_id[0]] : [])))];
  const messages = messageIds.length
    ? await query<{ id: number; res_id: number }[]>(session, "mail.message", "read", [messageIds, ["res_id"]])
    : [];
  const leadOf = new Map(messages.map((m) => [m.id, String(m.res_id)]));
  const nameOf = (id: number | false, label: string | false) => (id && stageName.get(id)) || label || null;

  return rows.map((r) => {
    const archived = !r.new_value_integer;
    const isActive = r.field_id[0] === activeField;
    return {
      // Con ceros adelante: en la base se ordena como texto.
      id: String(r.id).padStart(12, "0"),
      leadId: (r.mail_message_id && leadOf.get(r.mail_message_id[0])) || null,
      from: isActive ? (archived ? null : ARCHIVED_STAGE) : nameOf(r.old_value_integer, r.old_value_char),
      to: isActive ? (archived ? ARCHIVED_STAGE : null) : nameOf(r.new_value_integer, r.new_value_char),
      at: utc(r.create_date),
    };
  });
}

// ---------- Propiedades (para el agente) ----------

// Una propiedad de una oportunidad, ya traducida a algo legible: la etiqueta que
// ve el equipo en Odoo, el tipo y el valor (texto, número, sí/no o lista).
export type OdooPropertyValue = {
  label: string;
  type: string;
  value: string | number | boolean | string[] | null;
};

// Lo que llega en lead_properties: la definición de cada propiedad con su valor.
// selection y tags traen las opciones para pasar de la clave a la etiqueta.
type OdooPropertyDef = OdooProperty & {
  selection?: [string, string][];
  tags?: [string, string, number?][];
};

const plain = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 300);

function propertyValue(p: OdooPropertyDef): OdooPropertyValue["value"] {
  const v = p.value;
  if (p.type === "boolean") return !!v;
  if (v === false || v === null || v === undefined || v === "") return null;
  switch (p.type) {
    case "selection":
      return p.selection?.find(([key]) => key === v)?.[1] ?? String(v);
    case "tags":
      return (Array.isArray(v) ? v : []).map((key) => p.tags?.find(([t]) => t === key)?.[1] ?? String(key));
    case "many2one":
      return Array.isArray(v) ? String(v[1] ?? v[0]) : String(v);
    case "many2many":
      return (Array.isArray(v) ? v : []).map((x) => (Array.isArray(x) ? String(x[1] ?? x[0]) : String(x)));
    case "integer":
    case "float":
    case "monetary": {
      const n = typeof v === "number" ? v : Number(v);
      return Number.isFinite(n) ? n : null;
    }
    default:
      return typeof v === "string" ? plain(v) : String(v);
  }
}

const propertiesOf = (raw: unknown): OdooPropertyValue[] =>
  (Array.isArray(raw) ? (raw as OdooPropertyDef[]) : [])
    // Los separadores no tienen valor: son solo títulos en el formulario.
    .filter((p) => p && p.type !== "separator" && p.string)
    .map((p) => ({ label: p.string, type: p.type, value: propertyValue(p) }));

// Las propiedades de cada oportunidad, por id. Las archivadas (perdidas) también:
// `read` por id no las filtra.
export async function readOdooLeadProperties(session: OdooSession, leadIds: string[]) {
  const out = new Map<string, OdooPropertyValue[]>();
  for (let i = 0; i < leadIds.length; i += HISTORY_BATCH) {
    const ids = leadIds.slice(i, i + HISTORY_BATCH).map(Number).filter(Number.isFinite);
    if (!ids.length) continue;
    const rows = await query<{ id: number; lead_properties?: unknown }[]>(session, "crm.lead", "read", [ids, ["lead_properties"]], {
      context: { active_test: false },
    });
    for (const r of rows) out.set(String(r.id), propertiesOf(r.lead_properties));
  }
  return out;
}

// Campos estándar de la ficha que se muestran al pedir una oportunidad puntual.
// Sin teléfono ni mail del contacto: el agente no los necesita.
const DETAIL_FIELDS: Record<string, string> = {
  name: "titulo",
  partner_name: "empresa",
  contact_name: "contacto",
  stage_id: "etapa",
  user_id: "vendedor",
  team_id: "equipo_de_ventas",
  source_id: "origen",
  medium_id: "medio",
  campaign_id: "campana",
  expected_revenue: "ingreso_esperado",
  probability: "probabilidad",
  priority: "prioridad",
  lost_reason_id: "motivo_de_perdida",
  create_date: "creada",
  date_closed: "cerrada",
  date_deadline: "cierre_previsto",
  city: "ciudad",
  country_id: "pais",
  active: "activa",
};

export type OdooLeadDetail = { id: string; fields: Record<string, unknown>; tags: string[]; properties: OdooPropertyValue[] };

// Oportunidades que coinciden con un nombre (título, empresa o contacto), con todos
// sus campos y propiedades. Pide antes qué campos existen: cambian entre versiones
// de Odoo y uno que no exista hace fallar toda la consulta.
export async function searchOdooLeads(session: OdooSession, search: string, limit = 5): Promise<OdooLeadDetail[]> {
  const available = await query<Record<string, unknown>>(session, "crm.lead", "fields_get", [], { attributes: ["type"] });
  const fields = Object.keys(DETAIL_FIELDS).filter((f) => f in available);
  const withProps = "lead_properties" in available;

  const rows = await query<Record<string, unknown>[]>(
    session,
    "crm.lead",
    "search_read",
    [
      ["|", "|", ["name", "ilike", search], ["partner_name", "ilike", search], ["contact_name", "ilike", search]],
      ["id", "tag_ids", ...fields, ...(withProps ? ["lead_properties"] : [])],
    ],
    { context: { active_test: false }, order: "create_date desc", limit },
  );

  const tagIds = [...new Set(rows.flatMap((r) => (Array.isArray(r.tag_ids) ? (r.tag_ids as number[]) : [])))];
  const tags = tagIds.length
    ? await query<{ id: number; name: string }[]>(session, "crm.tag", "read", [tagIds, ["name"]])
    : [];
  const tagName = new Map(tags.map((t) => [t.id, t.name]));

  return rows.map((r) => {
    const out: Record<string, unknown> = {};
    for (const f of fields) {
      const v = r[f];
      if (f === "active") out[DETAIL_FIELDS[f]] = v !== false;
      else if (Array.isArray(v)) out[DETAIL_FIELDS[f]] = v[1] ?? null;
      else if (typeof v === "string" && (f === "create_date" || f === "date_closed")) out[DETAIL_FIELDS[f]] = utc(v);
      else out[DETAIL_FIELDS[f]] = v === false ? null : v;
    }
    return {
      id: String(r.id),
      fields: out,
      tags: ((r.tag_ids as number[] | undefined) ?? []).map((id) => tagName.get(id)).filter((t): t is string => !!t),
      properties: withProps ? propertiesOf(r.lead_properties) : [],
    };
  });
}
