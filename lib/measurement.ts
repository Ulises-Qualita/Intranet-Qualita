// Lógica pura de las solapas GA4 y GTM: qué eventos cuentan como contacto, a qué
// plataforma mide cada etiqueta y los avisos de "Para revisar". Sin imports de
// server (tests/unit/measurement.test.ts).
import { integer, percent, shortDate } from "./format";

// Un aviso de la revisión. ok = está bien; warn = conviene mirarlo; bad = se están
// perdiendo datos.
export type Check = { tone: "ok" | "warn" | "bad"; title: string; detail: string };

const uniq = (a: string[]) => [...new Set(a)];
const list = (items: string[]) =>
  items.length < 2 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} ${/^h?i/i.test(items[items.length - 1]) ? "e" : "y"} ${items[items.length - 1]}`;

// ---------- Contactos (GA4) ----------

const CONTACT = /lead|whats?app|wsp|click.?to.?chat|contact|presupuesto|consulta|form_?submit|submit_?form|form_web|click_to_call|phone|purchase|schedule/i;
// Pasos previos o medición del propio formulario, no un contacto.
const NOT_CONTACT = /start|view|scroll|field|abandon|error|impression/i;

export const looksLikeContact = (event: string) => CONTACT.test(event) && !NOT_CONTACT.test(event);

export type EventCount = { name: string; count: number; keyEvents: number };

// Qué eventos cuentan como contacto: los marcados como clave en GA4 que tuvieron
// datos; si no hay, los que por el nombre son uno (generate_lead, whatsapp_click).
// `marked` = salen de los eventos clave.
export function contactEvents(events: EventCount[]): { names: string[]; marked: boolean } {
  const key = events.filter((e) => e.keyEvents > 0).map((e) => e.name);
  if (key.length) return { names: key, marked: true };
  return { names: events.filter((e) => e.count > 0 && looksLikeContact(e.name)).map((e) => e.name), marked: false };
}

// ---------- Avisos de GA4 ----------

// Vistas previas del constructor o del hosting: no es gente en el sitio.
const PREVIEW_HOST = /framer\.(invalid|app|website)$|hostingersite\.com$|localhost|vercel\.app$|webflow\.io$|wixsite\.com$|\.local$/i;
export const isPreviewHost = (host: string) => PREVIEW_HOST.test(host);

export function ga4Checks(r: {
  since: string;
  sessions: number;
  firstDay: string | null;
  contacts: { names: string[]; marked: boolean };
  hosts: { key: string; sessions: number }[];
  // Sesiones que GA4 dejó en "Redes (orgánico)" o "Sin asignar", con su campaña.
  unpaid: { channel: string; campaign: string; source: string; sessions: number }[];
}): Check[] {
  const out: Check[] = [];
  const { names, marked } = r.contacts;
  if (!names.length)
    out.push({
      tone: "bad",
      title: "No llega ningún evento de contacto",
      detail: "GA4 cuenta las visitas pero no los formularios ni los WhatsApp, así que no se sabe qué canal trae consultas. Se resuelve con una etiqueta de evento de GA4 en GTM.",
    });
  else if (!marked)
    out.push({
      tone: "warn",
      title: `${list(names)} ${names.length === 1 ? "no está marcado" : "no están marcados"} como evento clave`,
      detail: "Acá se cuenta igual como contacto, pero los informes de GA4 y Google Ads no lo toman como conversión. Se marca en GA4 → Administrar → Eventos clave.",
    });

  // Anuncios contados como si no lo fueran: traen campaña en la UTM, pero el
  // medium no es uno de los que GA4 toma como pago.
  const ads = r.unpaid.filter((s) => s.campaign && !s.campaign.startsWith("("));
  const lost = ads.reduce((a, s) => a + s.sessions, 0);
  const share = r.sessions ? (lost / r.sessions) * 100 : 0;
  if (lost >= 10 && share >= 5) {
    const mediums = uniq(ads.map((s) => s.source.split(" / ")[1] ?? s.source)).filter((x) => x !== "(not set)").slice(0, 3);
    out.push({
      tone: "warn",
      title: `${percent(share, 0)} de las sesiones traen una campaña y GA4 no las cuenta como pagas`,
      detail: `${integer(lost)} sesiones quedan en Redes (orgánico) o Sin asignar${mediums.length ? ` por su utm_medium (${list(mediums)})` : ""}. Con utm_source=instagram o facebook y utm_medium=paid_social entran en Redes (pago).`,
    });
  }

  const preview = r.hosts.filter((h) => isPreviewHost(h.key));
  const fake = preview.reduce((a, h) => a + h.sessions, 0);
  const fakeShare = r.sessions ? (fake / r.sessions) * 100 : 0;
  if (fakeShare >= 2)
    out.push({
      tone: "warn",
      title: `${percent(fakeShare, 0)} de las sesiones son de vistas previas`,
      detail: `${integer(fake)} ${fake === 1 ? "sesión viene" : "sesiones vienen"} de ${list(preview.map((h) => h.key))}, no del sitio publicado. Están sumadas en los totales.`,
    });

  if (r.firstDay && r.firstDay > r.since)
    out.push({
      tone: "warn",
      title: `Hay datos recién desde el ${shortDate(r.firstDay)}`,
      detail: `El período arranca el ${shortDate(r.since)}: los totales son parciales y todavía no sirven para comparar.`,
    });
  return out;
}

// ---------- Etiquetas de GTM ----------

export type Platform = "ga4" | "ads" | "meta" | "google" | "otra";
export const PLATFORM_LABEL: Record<Platform, string> = {
  ga4: "GA4",
  ads: "Google Ads",
  meta: "Meta",
  google: "Google",
  otra: "Otra",
};

export type TagParam = { key?: string; value?: string; list?: TagParam[]; map?: TagParam[] };
export type TagInfo = {
  platform: Platform;
  // base = carga la plataforma en las páginas; conversion = manda un evento.
  role: "base" | "conversion" | "apoyo";
  // G-…, AW-…, GT-… o el número del píxel de Meta.
  ids: string[];
  // Nombre del evento que manda ("Lead", "whatsapp_click").
  events: string[];
};

const ID_RE = /\b(?:G|AW|GT|DC)-[A-Z0-9]{4,}\b/g;

// Qué mide una etiqueta. `constants`: variables constantes del contenedor, para
// resolver un ID cargado como {{GA4 ID}}.
export function describeTag(type: string, params: TagParam[] = [], constants: Record<string, string> = {}): TagInfo {
  const solve = (s: string) => s.replace(/\{\{([^}]+)\}\}/g, (all, name) => constants[name] ?? all);
  const value = (key: string) => solve(params.find((p) => p.key === key)?.value ?? "");
  const ids = uniq(solve(JSON.stringify(params)).match(ID_RE) ?? []);

  if (type === "html") {
    const html = solve(params.find((p) => p.key === "html")?.value ?? "");
    const pixels = uniq([...html.matchAll(/fbq\(\s*['"]init['"]\s*,\s*['"]?(\d{6,})/g)].map((m) => m[1]));
    const sent = uniq([...html.matchAll(/fbq\(\s*['"]track(?:Custom)?['"]\s*,\s*['"]([^'"]+)/g)].map((m) => m[1]));
    const events = sent.filter((e) => e !== "PageView");
    if (pixels.length || sent.length) return { platform: "meta", role: pixels.length ? "base" : events.length ? "conversion" : "apoyo", ids: pixels, events };
    return { platform: "otra", role: "apoyo", ids, events: [] };
  }
  if (type === "gaawe") return { platform: "ga4", role: "conversion", ids, events: [value("eventName")].filter(Boolean) };
  if (type === "gaawc" || type === "dest_ga") return { platform: "ga4", role: "base", ids, events: [] };
  if (type === "awct") {
    const id = value("conversionId");
    return { platform: "ads", role: "conversion", ids: uniq([...ids, ...(/^\d+$/.test(id) ? [`AW-${id}`] : [])]), events: ["Conversión"] };
  }
  if (type === "dest_aw" || type === "sp") return { platform: "ads", role: "base", ids, events: [] };
  if (type === "gclidw" || type === "awud") return { platform: "ads", role: "apoyo", ids, events: [] };
  if (type === "googtag") {
    const id = ids[0] ?? "";
    return { platform: id.startsWith("G-") ? "ga4" : id.startsWith("AW-") ? "ads" : "google", role: "base", ids, events: [] };
  }
  return { platform: "otra", role: "apoyo", ids, events: [] };
}

// ---------- Activadores ----------

const OPS: Record<string, string> = {
  equals: "es",
  contains: "contiene",
  startsWith: "empieza con",
  endsWith: "termina con",
  matchRegex: "coincide con",
  cssSelector: "coincide con",
};
type Filter = { type?: string; parameter?: TagParam[] };

// "evento form_submit" · "Click URL contiene whatsapp.com". Vacío si no tiene condición.
export function triggerCondition(t: { customEventFilter?: Filter[]; filter?: Filter[] }): string {
  const arg = (f: Filter, key: string) => f.parameter?.find((p) => p.key === key)?.value ?? "";
  const custom = (t.customEventFilter ?? []).map((f) => `evento ${arg(f, "arg1")}`);
  const rest = (t.filter ?? []).map((f) => `${arg(f, "arg0").replace(/[{}]/g, "")} ${OPS[f.type ?? ""] ?? f.type ?? ""} ${arg(f, "arg1")}`);
  return [...custom, ...rest].join(" · ");
}

// ---------- Qué conversión llega a qué plataforma ----------

export type MeasuredTag = TagInfo & { name: string; type: string; paused: boolean; firing: string[] };
export type Conversion = { trigger: string } & Record<"meta" | "ads" | "ga4", string[]>;
export const CONVERSION_PLATFORMS = ["meta", "ads", "ga4"] as const;

const live = (tags: MeasuredTag[]) => tags.filter((t) => !t.paused && t.firing.length);

// Una fila por activador que dispara alguna conversión.
export function conversionMatrix(tags: MeasuredTag[]): Conversion[] {
  const rows = new Map<string, Conversion>();
  for (const t of live(tags)) {
    if (t.role !== "conversion" || (t.platform !== "meta" && t.platform !== "ads" && t.platform !== "ga4")) continue;
    for (const trigger of t.firing) {
      const row = rows.get(trigger) ?? { trigger, meta: [], ads: [], ga4: [] };
      row[t.platform].push(...(t.events.length ? t.events : [t.name]));
      rows.set(trigger, row);
    }
  }
  return [...rows.values()];
}

// Las plataformas instaladas (etiqueta base activa) y sus IDs.
export function installed(tags: MeasuredTag[]): Record<Platform, string[] | null> {
  const out: Record<Platform, string[] | null> = { ga4: null, ads: null, meta: null, google: null, otra: null };
  for (const t of live(tags)) if (t.role === "base") out[t.platform] = uniq([...(out[t.platform] ?? []), ...t.ids]);
  return out;
}

// Lo que GA4 dice de la propiedad vinculada al cliente; null = sin vincular o no se pudo leer.
export type Ga4Side = {
  property: string;
  measurementIds: string[];
  // Eventos de los últimos 7 días.
  events: EventCount[];
  // La propiedad a la que sí manda el contenedor, si es otra de la cuenta.
  actual?: string | null;
};

// Contactos que la propiedad vinculada recibe sin que los mande el contenedor (el
// sitio los manda por su cuenta). Vacío si no se sabe o si va a otra propiedad.
export function outsideContacts(tags: MeasuredTag[], ga4: Ga4Side | null): string[] {
  if (!ga4 || !installed(tags).ga4?.some((id) => ga4.measurementIds.includes(id))) return [];
  const sent = new Set(conversionMatrix(tags).flatMap((r) => r.ga4));
  return contactEvents(ga4.events).names.filter((name) => !sent.has(name));
}

export function gtmChecks(tags: MeasuredTag[], ga4: Ga4Side | null): Check[] {
  const out: Check[] = [];
  const on = installed(tags);
  const rows = conversionMatrix(tags);
  const total = ga4?.events.reduce((a, e) => a + e.count, 0) ?? 0;
  const matches = !!ga4 && !!on.ga4?.some((id) => ga4.measurementIds.includes(id));

  // GA4: está, va a la propiedad correcta y le llegan datos.
  if (!on.ga4 && !on.google)
    out.push({
      tone: total ? "ok" : "bad",
      title: total ? "GA4 se mide por fuera de este contenedor" : "No hay etiqueta de GA4 activa",
      detail: total
        ? `La propiedad vinculada recibió ${integer(total)} eventos en 7 días, pero ninguna etiqueta de acá los manda.`
        : "Este contenedor no manda visitas a Google Analytics.",
    });
  else if (on.ga4 && ga4?.measurementIds.length && !matches)
    out.push({
      tone: "bad",
      title: "GA4 apunta a otra propiedad",
      detail: `El contenedor manda a ${list(on.ga4)}${ga4.actual ? ` (propiedad "${ga4.actual}")` : ""} y la vinculada a este cliente es "${ga4.property}" (${list(ga4.measurementIds)}). Por eso la solapa GA4 no muestra esas visitas: hay que vincular la correcta.`,
    });
  else if (matches)
    out.push(
      total
        ? { tone: "ok", title: "GA4 recibe datos", detail: `${integer(total)} eventos en los últimos 7 días en la propiedad vinculada (${list(on.ga4!)}).` }
        : { tone: "warn", title: "GA4 está instalado pero no le llega nada", detail: "La propiedad vinculada no recibió eventos en los últimos 7 días. Si se publicó hoy, puede tardar hasta un día en aparecer." },
    );

  // Conversiones.
  if (!rows.length)
    out.push({ tone: "bad", title: "No se mide ninguna conversión", detail: "Ninguna etiqueta activa manda formularios ni WhatsApp a Meta, Google Ads o GA4." });
  for (const row of rows) {
    const missing = CONVERSION_PLATFORMS.filter((p) => !row[p].length && (p === "ga4" ? on.ga4 || on.google : on[p]));
    // El sitio puede mandar el contacto a GA4 por su cuenta: no falta.
    const direct = missing.includes("ga4") ? outsideContacts(tags, ga4) : [];
    const real = missing.filter((p) => p !== "ga4" || !direct.length);
    if (real.length)
      out.push({
        tone: "warn",
        title: `"${row.trigger}" no llega a ${list(real.map((p) => PLATFORM_LABEL[p]))}`,
        detail: `Está instalado, pero esa conversión solo se manda a ${list(CONVERSION_PLATFORMS.filter((p) => row[p].length).map((p) => PLATFORM_LABEL[p]))}.${real.includes("ga4") ? " Sin ese evento, GA4 no sabe qué canal trae consultas." : ""}`,
      });
    else
      out.push({
        tone: "ok",
        title: `"${row.trigger}" llega a todas las plataformas instaladas`,
        detail: direct.length ? `A GA4 entra por fuera del contenedor (${list(direct)}).` : list(CONVERSION_PLATFORMS.filter((p) => row[p].length).map((p) => PLATFORM_LABEL[p])),
      });
  }

  // El mismo destino cargado dos veces.
  const bases = new Map<string, string[]>();
  for (const t of live(tags)) if (t.role === "base") for (const id of t.ids) bases.set(id, [...(bases.get(id) ?? []), t.name]);
  for (const [id, names] of bases)
    if (names.length > 1)
      out.push({ tone: "warn", title: `${id} está cargado ${names.length} veces`, detail: `${list(names.map((n) => `"${n}"`))} cargan el mismo destino. Con una alcanza.` });

  const active = tags.filter((t) => !t.paused);
  if (active.some((t) => t.type === "awct") && !active.some((t) => t.type === "gclidw"))
    out.push({ tone: "warn", title: "Falta el vinculador de conversiones", detail: "Sin esa etiqueta, Google Ads puede perder conversiones que no pasan en la misma página del clic." });
  const orphan = active.filter((t) => !t.firing.length);
  if (orphan.length)
    out.push({ tone: "warn", title: orphan.length === 1 ? "Una etiqueta no se dispara nunca" : `${orphan.length} etiquetas no se disparan nunca`, detail: `Sin activador: ${list(orphan.map((t) => t.name))}.` });

  const order = { bad: 0, warn: 1, ok: 2 };
  return out.sort((a, b) => order[a.tone] - order[b.tone]);
}
