import { describe, expect, it } from "vitest";
import { leadsByAdStage } from "@/lib/ad-stages";
import {
  adFromAdset,
  type FormSubmission,
  isMetaSubmission,
  leadAdsFromSubmissions,
  metaAdsByAdset,
  parseSubmission,
  submissionAd,
} from "@/lib/form-submissions";

// Casos reales de Arteplac (diciembre 2026, export de n8n).
const ads = metaAdsByAdset([
  // WEB 08 y WEB 09: un anuncio por conjunto; el de WEB 09 llega con el nombre viejo de WEB08.
  { ad_external_id: "a08", name: "ATP_COC_A1_REMODELACION-FUNCIONALIDAD_CASAJULIAN_V01_WEB08", adset_external_id: "9000008", as_of: "2026-10-05" },
  { ad_external_id: "a08", name: "ATP_COC_P01_D02_V01_WEB08", adset_external_id: "9000008", as_of: "2026-12-05" },
  { ad_external_id: "a09", name: "ATP_COC_A01_D03_V01_WEB09", adset_external_id: "9000009", as_of: "2026-12-05" },
  // RTG 04: varios anuncios; el que llega como "… - Copia" es el de mismo nombre.
  { ad_external_id: "r1", name: "ATP_PROFESIONALES_COC_CASAMARTINEZ_VID_V01_RTG03", adset_external_id: "9000004", as_of: "2026-12-05" },
  { ad_external_id: "r2", name: "ATP_INT_CONFIANZA_TODOENUNLUGAR_V01_RTG04", adset_external_id: "9000004", as_of: "2026-12-05" },
  // WEB02: el conjunto tiene varios, pero ese día entregó uno solo.
  { ad_external_id: "w2", name: "ATP_COC_A01_D07_TESTIMONIAL_VID_V01_WEB02", adset_external_id: "9000002", as_of: "2026-12-05" },
  { ad_external_id: "w3", name: "ATP_COC_A01_D08_EDUCATIVO_VID_V01_WEB02", adset_external_id: "9000002", as_of: "2026-11-01" },
]);

const sub = (over: Partial<FormSubmission>): FormSubmission => ({
  ref: "x",
  submitted_at: "2026-12-05T15:00:00.000Z",
  showroom: "Canning",
  utm_source: "ig",
  utm_medium: "Instagram_Feed",
  utm_campaign: null,
  utm_content: null,
  utm_term: null,
  ad_name: null,
  page_path: null,
  crm_lead_id: null,
  ...over,
});

describe("parseSubmission", () => {
  it("toma los campos del formulario y lo que falta de la URL, sin datos personales", () => {
    const parsed = parseSubmission({
      id: "8d16",
      fecha: "2026-12-02T11:56:32.315Z",
      showroom: "Canning",
      utmOrigen: "ig",
      utmAdName: "AD 1 - Testimonio Depto PH",
      pageUrl: "arteplac.com/contact?utm_source=ig&utm_content=WEB%2002&utm_term=120250476612650004&ad_name=otro",
      kommo_lead_id: 28745394,
      nombre: "No se guarda",
      telefono: "1100000000",
    });
    expect(parsed).toEqual({
      ref: "8d16",
      submitted_at: "2026-12-02T11:56:32.315Z",
      showroom: "Canning",
      utm_source: "ig",
      utm_medium: null,
      utm_campaign: null,
      utm_content: "WEB 02",
      utm_term: "120250476612650004",
      ad_name: "AD 1 - Testimonio Depto PH",
      page_path: "arteplac.com/contact",
      crm_lead_id: "28745394",
    });
  });

  it("pide id y fecha", () => {
    expect(parseSubmission({ fecha: "2026-12-02" })).toEqual({ error: expect.stringContaining("id") });
    expect(parseSubmission({ id: "a", fecha: "ayer" })).toEqual({ error: expect.stringContaining("fecha") });
  });
});

describe("adFromAdset", () => {
  it("resuelve por el conjunto aunque el nombre llegue viejo", () => {
    const old = "ATP_COC_A1_REMODELACION-FUNCIONALIDAD_CASAJULIAN_V01_WEB08";
    expect(adFromAdset(sub({ utm_term: "9000009", ad_name: old }), ads)).toBe("ATP_COC_A01_D03_V01_WEB09");
    expect(adFromAdset(sub({ utm_term: "9000008", ad_name: old }), ads)).toBe("ATP_COC_P01_D02_V01_WEB08");
  });

  it("con varios anuncios: el del mismo nombre sin '- Copia', o el único con entrega ese día", () => {
    expect(
      adFromAdset(sub({ utm_term: "9000004", ad_name: "ATP_PROFESIONALES_COC_CASAMARTINEZ_VID_V01_RTG03 - Copia" }), ads),
    ).toBe("ATP_PROFESIONALES_COC_CASAMARTINEZ_VID_V01_RTG03");
    expect(adFromAdset(sub({ utm_term: "9000002", ad_name: "AD 1 - Testimonio Depto PH" }), ads)).toBe(
      "ATP_COC_A01_D07_TESTIMONIAL_VID_V01_WEB02",
    );
    // Sin forma de elegir: null.
    expect(adFromAdset(sub({ utm_term: "9000004", ad_name: "otro" }), ads)).toBeNull();
  });

  it("sin conjunto de Meta (Google: utm_term es la palabra clave) no resuelve", () => {
    expect(adFromAdset(sub({ utm_term: "muebles a medida", ad_name: "x" }), ads)).toBeNull();
    expect(submissionAd(sub({ utm_term: "muebles a medida", ad_name: "x" }), ads)).toBe("x");
    expect(submissionAd(sub({ ad_name: "{{ad.name}}" }), ads)).toBeNull();
  });
});

it("leadAdsFromSubmissions: el último envío de cada lead, solo los resueltos por el conjunto", () => {
  const map = leadAdsFromSubmissions(
    [
      sub({ crm_lead_id: "1", utm_term: "9000008", submitted_at: "2026-12-05T10:00:00Z" }),
      sub({ crm_lead_id: "1", utm_term: "9000009", submitted_at: "2026-12-05T12:00:00Z" }),
      sub({ crm_lead_id: "2", utm_term: "muebles" }),
      sub({ utm_term: "9000009" }),
    ],
    ads,
  );
  expect([...map]).toEqual([["1", "ATP_COC_A01_D03_V01_WEB09"]]);
});

it("isMetaSubmission y la columna No envió WhatsApp de la tabla", () => {
  expect(isMetaSubmission(sub({ utm_source: "fb" }))).toBe(true);
  expect(isMetaSubmission(sub({ utm_source: "google" }))).toBe(false);
  const { rows, unidentified } = leadsByAdStage(
    [],
    (name) => (name.startsWith("ATP_") ? name : null),
    null,
    [
      { ad: "ATP_COC_A01_D03_V01_WEB09", meta: true },
      { ad: "ATP_COC_A01_D03_V01_WEB09", meta: true },
      { ad: null, meta: true },
      { ad: null, meta: false },
    ],
  );
  expect(rows.map((r) => [r.name, r.leads, r.unsent])).toEqual([["ATP_COC_A01_D03_V01_WEB09", 0, 2]]);
  expect(unidentified?.unsent).toBe(1);
});

it("leadAdsFromSubmissions no toca leads creados antes del envío (más de 15 min)", () => {
  const subs = [
    sub({ crm_lead_id: "viejo", utm_term: "9000009", submitted_at: "2026-12-05T15:00:00Z" }),
    sub({ crm_lead_id: "antes", utm_term: "9000009", submitted_at: "2026-12-05T15:00:00Z" }),
    sub({ crm_lead_id: "nuevo", utm_term: "9000009", submitted_at: "2026-12-05T15:00:00Z" }),
  ];
  const created = new Map([
    ["viejo", "2026-10-01T12:00:00Z"],
    ["antes", "2026-12-05T14:52:00Z"],
    ["nuevo", "2026-12-05T15:01:00Z"],
  ]);
  expect([...leadAdsFromSubmissions(subs, ads, created).keys()]).toEqual(["antes", "nuevo"]);
});
