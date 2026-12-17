import { describe, expect, it } from "vitest";
import { confusionStats, needsCheck, type ServiceCheck, type Verdict } from "@/lib/service-confusion";

const HASH = "actual";
const lead = (id: string, ad: string | null) => ({ external_id: id, name: `Lead ${id}`, ad, created_at: `2026-12-${id.padStart(2, "0")}T12:00:00Z` });
const check = (id: string, verdict: Verdict, requested = "", over: Partial<ServiceCheck> = {}): ServiceCheck => ({
  lead_id: id,
  verdict,
  requested,
  evidence: "",
  messages: 3,
  criterion_hash: HASH,
  ...over,
});

describe("confusionStats", () => {
  it("cuenta sobre las consultas: lo que no es consulta y lo sin chat quedan afuera", () => {
    const leads = ["1", "2", "3", "4", "5", "6"].map((id) => lead(id, "A"));
    const s = confusionStats(
      leads,
      [check("1", "confundido", "albañilería"), check("2", "entendio"), check("3", "entendio"), check("4", "sin_definir"), check("5", "no_consulta"), check("6", "sin_chat")],
      HASH,
    );
    expect(s).toMatchObject({ total: 4, confused: 1, unclear: 1, rate: 25, notInquiry: 1, noChat: 1, pending: 0 });
    expect(s.byAd).toEqual([{ name: "A", total: 4, confused: 1, rate: 25 }]);
  });
  it("junta el nombre corto del CRM con el de Meta y separa las que no traen anuncio", () => {
    const s = confusionStats(
      [lead("1", "WEB02"), lead("2", "ATP_WEB02"), lead("3", "Sin anuncio"), lead("4", null)],
      [check("1", "confundido", "Albañilería"), check("2", "entendio"), check("3", "confundido", "albañilería"), check("4", "entendio")],
      HASH,
      (name) => (name.endsWith("WEB02") ? "ATP_WEB02" : null),
    );
    expect(s.byAd).toEqual([{ name: "ATP_WEB02", total: 2, confused: 1, rate: 50 }]);
    expect(s.noAd).toEqual({ name: "Sin anuncio", total: 2, confused: 1, rate: 50 });
    expect(s.topics).toEqual([{ name: "Albañilería", count: 2 }]);
    expect(s.cases.map((c) => c.leadId)).toEqual(["3", "1"]);
  });
  it("lo evaluado con otros servicios queda pendiente", () => {
    const s = confusionStats([lead("1", "A"), lead("2", "A")], [check("1", "confundido", "x", { criterion_hash: "viejo" })], HASH);
    expect(s).toMatchObject({ total: 0, rate: null, pending: 2, byAd: [], noAd: null });
  });
});

describe("needsCheck", () => {
  it("relee solo lo nuevo, lo de otro criterio y lo que no se sabía", () => {
    expect(needsCheck(undefined, HASH, 0)).toBe(true);
    expect(needsCheck(check("1", "entendio"), "otro", 3)).toBe(true);
    expect(needsCheck(check("1", "entendio"), HASH, 30)).toBe(false);
    expect(needsCheck(check("1", "confundido"), HASH, 30)).toBe(false);
    expect(needsCheck(check("1", "sin_definir"), HASH, 3)).toBe(false);
    expect(needsCheck(check("1", "sin_definir"), HASH, 4)).toBe(true);
  });
});
