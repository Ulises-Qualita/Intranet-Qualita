import { describe, expect, it } from "vitest";
import { advancedStages, leadsByAdStage, stageClassifier } from "@/lib/ad-stages";
import type { Lead } from "@/lib/data";

// Embudo de Arteplac (Kommo), como está en los secrets del CRM.
const arteplac = {
  stage_order: [
    "Incoming leads",
    "Primer contacto (web)",
    "EN calificación (Hablando con bot)",
    "Derivado a asesor",
    "Contactado",
    "ARQUITECTOS",
    "Filtrados",
    "Primera reunión",
    "Listo para cotizar",
    "SEGUNDA REUNIÓN",
    "1ER SEGUIMIENTO",
    "2DO SEGUIMIENTO",
    "Obras futuras",
    "CONFIRMADO",
    "RECHAZADA",
    "NO CONTESTA",
    "Equipo interno",
    "Lograda con éxito",
    "Venta Perdida",
  ],
  bot_stages: ["Primer contacto (web)", "EN calificación (Hablando con bot)"],
};

const lead = (over: Partial<Lead>): Lead => ({
  id: "1",
  external_id: "1",
  name: "x",
  source: "Meta",
  amount: null,
  stage: "Contactado",
  temperature: null,
  created_at: "2026-11-10T12:00:00Z",
  status: "open",
  owner: null,
  ad: null,
  tags: null,
  stage_changed_at: null,
  amount_usd: null,
  won_at: null,
  ...over,
});

describe("advancedStages", () => {
  it("sin elegir, desde la primera etapa de avance, sin pérdidas ni no contesta", () => {
    expect(advancedStages(arteplac)).toEqual([
      "Primera reunión",
      "Listo para cotizar",
      "SEGUNDA REUNIÓN",
      "1ER SEGUIMIENTO",
      "2DO SEGUIMIENTO",
      "Obras futuras",
      "CONFIRMADO",
      "Lograda con éxito",
    ]);
  });
  it("respeta las elegidas", () => {
    expect(advancedStages({ ...arteplac, advanced_stages: ["ARQUITECTOS"] })).toEqual(["ARQUITECTOS"]);
  });
  it("encuentra el avance en otros embudos", () => {
    expect(advancedStages({ stage_order: ["Incoming leads", "Primer Contacto", "Contactado (En calificación)", "Lead Calificado"] })).toEqual([
      "Lead Calificado",
    ]);
  });
});

describe("stageClassifier", () => {
  const classify = stageClassifier(arteplac);
  it("una venta avanzó aunque esté en una etapa filtrada", () => {
    expect(classify(lead({ status: "won", stage: "Filtrados" }))).toEqual({ bucket: "advanced", label: "venta" });
  });
  it("separa no contesta, filtrados, avance y proceso", () => {
    expect(classify(lead({ stage: "NO CONTESTA" })).bucket).toBe("noAnswer");
    expect(classify(lead({ stage: "Filtrados" })).bucket).toBe("filtered");
    expect(classify(lead({ stage: "RECHAZADA" })).bucket).toBe("filtered");
    expect(classify(lead({ stage: "Venta Perdida", status: "lost" })).bucket).toBe("filtered");
    expect(classify(lead({ stage: "1ER SEGUIMIENTO" }))).toEqual({ bucket: "advanced", label: "1er seguimiento" });
    expect(classify(lead({ stage: "Contactado" }))).toEqual({ bucket: "progress", label: "contactado" });
    expect(classify(lead({ stage: "EN calificación (Hablando con bot)" }))).toEqual({ bucket: "progress", label: "bot" });
  });
});

describe("leadsByAdStage", () => {
  const resolve = (name: string) => (name.endsWith("WEB02") ? "ATP_COC_A01_D07_TESTIMONIAL_VID_V01_WEB02" : null);
  it("agrupa por anuncio de Meta y separa los de Meta sin anuncio", () => {
    const { rows, unidentified } = leadsByAdStage(
      [
        lead({ ad: "TESTIMONIAL_WEB02", stage: "NO CONTESTA" }),
        lead({ ad: "ATP_COC_A01_D07_TESTIMONIAL_VID_V01_WEB02", stage: "Filtrados" }),
        lead({ ad: "ATP_COC_A01_D07_TESTIMONIAL_VID_V01_WEB02", status: "won", stage: "CONFIRMADO" }),
        lead({ ad: "Sin anuncio", source: "Meta" }),
        lead({ ad: null, source: null }),
        lead({ ad: "12345", source: "Google Ads" }),
        lead({ ad: "AD 1 - Testimonio Depto PH", source: "Meta" }),
      ],
      resolve,
      arteplac,
    );
    expect(rows.map((r) => [r.name, r.leads, r.inMeta])).toEqual([
      ["ATP_COC_A01_D07_TESTIMONIAL_VID_V01_WEB02", 3, true],
      ["AD 1 - Testimonio Depto PH", 1, false],
    ]);
    expect(rows[0].buckets.advanced.count).toBe(1);
    expect(rows[0].buckets.noAnswer.count).toBe(1);
    expect(rows[0].buckets.filtered.count).toBe(1);
    expect(unidentified?.leads).toBe(1);
  });
});
