import { describe, expect, it } from "vitest";
import type { Client } from "@/lib/data";
import { esbirroPrompt } from "@/lib/esbirros/prompt";
import { ESBIRROS } from "@/lib/esbirros-shared";
import { BRAIN_AREAS } from "@/lib/brains";

const prompt = (client: Partial<Client>) =>
  esbirroPrompt({
    esbirro: ESBIRROS[0]!,
    area: BRAIN_AREAS[0]!,
    userName: "Ana",
    client: { name: "Disegno", sector: "Muebles", website: "https://disegno.com", conn: {}, internal: false, ...client } as Client,
    skill: null,
    criteria: [],
    library: [],
    intranetTools: [],
    connections: [],
    memory: true,
  });

describe("Qualita como cliente de los esbirros", () => {
  it("con el panel interno, trabaja para el estudio", () => {
    const p = prompt({ name: "Qualita", sector: null, website: "https://qualita.studio", internal: true });
    expect(p).toContain("trabajás para Qualita Studio misma (sitio https://qualita.studio)");
    expect(p).toContain("leen solo a Qualita");
    expect(p).not.toContain("trabajás solo sobre Qualita");
  });

  it("con un cliente, como siempre", () => {
    const p = prompt({});
    expect(p).toContain("trabajás solo sobre Disegno (Muebles), sitio https://disegno.com.");
    expect(p).not.toContain("Qualita Studio misma");
  });
});
