import { describe, expect, it } from "vitest";
import { conversionMatrix, contactEvents, describeTag, ga4Checks, gtmChecks, installed, looksLikeContact, type MeasuredTag, triggerCondition } from "@/lib/measurement";

const p = (key: string, value: string) => ({ key, value });
const tag = (name: string, type: string, params: { key: string; value: string }[], firing = ["Inicialización"], paused = false): MeasuredTag => ({
  name,
  type,
  paused,
  firing,
  ...describeTag(type, params),
});
const ev = (name: string, count: number, keyEvents = 0) => ({ name, count, keyEvents });

// El contenedor de Disegno Milano: dos etiquetas con el mismo AW y la conversión sin GA4.
const tags = [
  tag("Meta Pixel", "html", [p("html", "fbq('init', '1020114984150219'); fbq('track', 'PageView');")]),
  tag("Meta Lead", "html", [p("html", "fbq('track', 'Lead', {}, {eventID: '{{DLV - event_id}}'});")], ["Form Submit"]),
  tag("Ads Lead", "awct", [p("conversionId", "564893619")], ["Form Submit"]),
  tag("Ads A", "dest_aw", [p("destinationId", "AW-564893619")]),
  tag("Ads B", "dest_aw", [p("destinationId", "AW-564893619")]),
  tag("Vinculador", "gclidw", [], ["Todas las páginas"]),
  tag("GA4", "dest_ga", [p("destinationId", "G-Z20BL3WQDF")]),
];
const titles = (c: { title: string }[]) => c.map((x) => x.title);

describe("contactos", () => {
  it("reconoce contactos y no pasos previos", () => {
    for (const e of ["generate_lead", "whatsapp_click", "form_submit", "Click to Chat", "Presupuesto"]) expect(looksLikeContact(e)).toBe(true);
    for (const e of ["form_start", "page_view", "form_field_complete", "scroll", "contact_view", "click"]) expect(looksLikeContact(e)).toBe(false);
  });
  it("manda lo marcado como clave; sin eso, el nombre", () => {
    expect(contactEvents([ev("generate_lead", 14), ev("page_view", 800)])).toEqual({ names: ["generate_lead"], marked: false });
    expect(contactEvents([ev("generate_lead", 14), ev("gracias", 3, 3)])).toEqual({ names: ["gracias"], marked: true });
    expect(contactEvents([ev("page_view", 8)]).names).toEqual([]);
  });
});

describe("etiquetas", () => {
  it("reconoce plataforma, IDs y eventos", () => {
    expect(tags[0]).toMatchObject({ platform: "meta", role: "base", ids: ["1020114984150219"], events: [] });
    expect(tags[1]).toMatchObject({ platform: "meta", role: "conversion", events: ["Lead"] });
    expect(tags[2]).toMatchObject({ platform: "ads", role: "conversion", ids: ["AW-564893619"] });
    expect(describeTag("googtag", [p("tagId", "GT-NGS36233")]).platform).toBe("google");
    expect(describeTag("googtag", [p("tagId", "{{ID}}")], { ID: "G-ABC12345" })).toMatchObject({ platform: "ga4", ids: ["G-ABC12345"] });
    expect(describeTag("html", [p("html", "<script>hola()</script>")]).platform).toBe("otra");
  });
  it("condición del activador", () => {
    expect(triggerCondition({ customEventFilter: [{ type: "equals", parameter: [p("arg0", "{{_event}}"), p("arg1", "form_submit")] }] })).toBe("evento form_submit");
    expect(triggerCondition({ filter: [{ type: "contains", parameter: [p("arg0", "{{Click URL}}"), p("arg1", "whatsapp.com")] }] })).toBe("Click URL contiene whatsapp.com");
    expect(triggerCondition({})).toBe("");
  });
  it("matriz: ignora pausadas y sin activador", () => {
    expect(conversionMatrix(tags)).toEqual([{ trigger: "Form Submit", meta: ["Lead"], ads: ["Conversión"], ga4: [] }]);
    expect(conversionMatrix([{ ...tags[1], paused: true }, { ...tags[2], firing: [] }])).toEqual([]);
    expect(installed(tags).ads).toEqual(["AW-564893619"]);
  });
});

describe("avisos de GTM", () => {
  const side = { property: "Disegno", measurementIds: ["G-Z20BL3WQDF"] };
  it("conversión que no llega a GA4 y destino repetido", () => {
    const t = titles(gtmChecks(tags, { ...side, events: [ev("page_view", 100)] }));
    expect(t).toContain('"Form Submit" no llega a GA4');
    expect(t).toContain("AW-564893619 está cargado 2 veces");
    expect(t).toContain("GA4 recibe datos");
  });
  it("si el sitio manda el contacto a GA4 por su cuenta, no falta", () => {
    const t = titles(gtmChecks(tags, { ...side, events: [ev("generate_lead", 14)] }));
    expect(t).toContain('"Form Submit" llega a todas las plataformas instaladas');
  });
  it("propiedad equivocada, primero", () => {
    const [first] = gtmChecks(tags, { property: "Vieja", measurementIds: ["G-QCRV91DQ0T"], events: [], actual: "Nueva" });
    expect(first).toMatchObject({ tone: "bad", title: "GA4 apunta a otra propiedad" });
    expect(first.detail).toContain('"Nueva"');
  });
  it("contenedor vacío", () => {
    expect(titles(gtmChecks([], null))).toEqual(["No hay etiqueta de GA4 activa", "No se mide ninguna conversión"]);
  });
});

describe("avisos de GA4", () => {
  const base = { since: "2026-12-01", sessions: 400, firstDay: "2026-12-01", contacts: { names: ["gracias"], marked: true }, hosts: [], unpaid: [] };
  it("sin problemas, sin avisos", () => expect(ga4Checks(base)).toEqual([]));
  it("sin contactos, sin canal, vistas previas y arranque tardío", () => {
    const c = ga4Checks({
      ...base,
      firstDay: "2026-12-14",
      contacts: { names: [], marked: false },
      hosts: [{ key: "sitio.com", sessions: 380 }, { key: "screenshot.framer.invalid", sessions: 20 }],
      unpaid: [
        { channel: "Organic Social", campaign: "TOFU", source: "ig / Instagram_Stories", sessions: 60 },
        { channel: "Unassigned", campaign: "TOFU", source: "an / an", sessions: 12 },
        { channel: "Organic Social", campaign: "(referral)", source: "l.instagram.com / referral", sessions: 30 },
      ],
    });
    expect(c).toHaveLength(4);
    expect(c[1].title).toContain("18%");
    expect(c[1].detail).toContain("(Instagram_Stories y an)");
    expect(c[2].title).toContain("5%");
  });
});
