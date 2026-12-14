import { describe, expect, it } from "vitest";
import { parseInsights } from "@/lib/brain-meetings-shared";

describe("parseInsights: importancia de cada criterio", () => {
  it("lee lo que devuelve Claude ({ text, importance })", () => {
    const r = parseInsights({
      learnings: [
        { text: "Regla A", importance: "alta" },
        { text: "Regla B", importance: "baja" },
      ],
      relevance: "media",
    });
    expect(r.learnings).toEqual(["Regla A", "Regla B"]);
    expect(r.importance).toEqual(["alta", "baja"]);
  });

  it("lee lo guardado (texto + importancia en paralelo)", () => {
    const r = parseInsights({ learnings: ["A", "B"], importance: ["baja", "alta"], relevance: "media" });
    expect(r.importance).toEqual(["baja", "alta"]);
  });

  it("un criterio viejo sin importancia toma la relevancia de su fuente", () => {
    const r = parseInsights({ learnings: ["A", { title: "T", detail: "D" }], relevance: "alta" });
    expect(r.learnings).toEqual(["A", "D"]);
    expect(r.importance).toEqual(["alta", "alta"]);
  });

  it("los criterios vacíos se sacan junto con su importancia", () => {
    const r = parseInsights({ learnings: ["", "B"], importance: ["alta", "baja"], relevance: "media" });
    expect(r.learnings).toEqual(["B"]);
    expect(r.importance).toEqual(["baja"]);
  });

  it("una importancia inválida cae en la relevancia", () => {
    const r = parseInsights({ learnings: ["A"], importance: ["urgente"], relevance: "baja" });
    expect(r.importance).toEqual(["baja"]);
  });

  it("etapa y lugar a mano van con su criterio", () => {
    const r = parseInsights({
      learnings: ["", "B", "C"],
      importance: ["alta", "baja", "media"],
      stage: ["s1", "s2", 3],
      position: [0, 1, "x"],
      relevance: "media",
    });
    expect(r.stage).toEqual(["s2", null]);
    expect(r.position).toEqual([1, null]);
  });

  it("sin etapas guardadas (criterios de antes), todos sin etapa ni lugar", () => {
    const r = parseInsights({ learnings: ["A", "B"], relevance: "media" });
    expect(r.stage).toEqual([null, null]);
    expect(r.position).toEqual([null, null]);
  });
});
