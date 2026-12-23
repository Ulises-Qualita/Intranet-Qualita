import { describe, expect, it } from "vitest";
import type { Profile } from "@/lib/auth-shared";
import { CLIENT_TABS, NO_HIDDEN_TABS, applyTabChange, parseHiddenTabs, tabForClient, tabInZone, CLIENT_DEFAULT_OFF } from "@/lib/client-tabs";
import { INTERNAL_OFF, TAB_GROUPS, teamNav } from "@/lib/client-nav";
import { adStatusFromMeta, isAdStatus, mainAdStatus } from "@/lib/ad-status";
import { isClientStatus, statusMeta } from "@/lib/client-status";

const admin: Profile = { id: "1", email: null, full_name: null, role: "admin", areas: null, active: true };

describe("client-tabs", () => {
  it("Manual de marca y las de Tracking/SEO arrancan apagadas para el cliente", () => {
    expect(parseHiddenTabs(null)).toEqual({ team: [], client: [...CLIENT_DEFAULT_OFF] });
    expect(CLIENT_DEFAULT_OFF).toEqual(["marca", "tiempos", "ciclo", "conversaciones", "seo", "vendedores"]);
  });
  it("normaliza: claves desconocidas, repetidas y de otra zona afuera", () => {
    expect(parseHiddenTabs({ team: ["meta", "meta", "nope"], client: ["tareas", "crm"] })).toEqual({ team: ["meta"], client: ["crm", ...CLIENT_DEFAULT_OFF] });
  });
  it("prender marca para el cliente la deja en clientShown", () => {
    const saved = applyTabChange(null, "client", "marca", true);
    expect(saved.clientShown).toEqual(["marca"]);
    expect(parseHiddenTabs(saved).client).not.toContain("marca");
    const off = applyTabChange(saved, "client", "marca", false);
    expect(parseHiddenTabs(off).client).toContain("marca");
  });
  it("prender Conversaciones para el cliente", () => {
    const saved = applyTabChange(null, "client", "conversaciones", true);
    expect(saved.clientShown).toEqual(["conversaciones"]);
    expect(parseHiddenTabs(saved).client).not.toContain("conversaciones");
    expect(parseHiddenTabs(saved).client).toContain("seo");
  });
  it("ocultar y volver a mostrar una solapa del equipo", () => {
    const hidden = applyTabChange(null, "team", "crm", false);
    expect(hidden.team).toEqual(["crm"]);
    expect(applyTabChange(hidden, "team", "crm", true).team).toEqual([]);
  });
  it("solapas solo del equipo", () => {
    expect(tabInZone("tareas", "client")).toBe(false);
    expect(tabInZone("seo", "team")).toBe(true);
    expect(tabInZone("seo", "client")).toBe(true);
  });
  it("claves únicas", () => {
    const keys = CLIENT_TABS.map((t) => t.key);
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe("client-nav", () => {
  it("cliente común: arranca en Vista general y respeta lo oculto", () => {
    const nav = teamNav({ internal: false, hiddenTabs: { team: ["crm"], client: [] } }, admin);
    expect(nav[0].label).toBe("Vista general");
    expect(nav.some((i) => i.suffix === "/crm")).toBe(false);
  });
  it("panel interno: sin Vista general ni las solapas apagadas, con Redes y Cerebros", () => {
    const nav = teamNav({ internal: true, hiddenTabs: NO_HIDDEN_TABS }, admin);
    expect(nav.some((i) => i.suffix === "")).toBe(false);
    expect(nav.some((i) => i.tab && INTERNAL_OFF.includes(i.tab))).toBe(false);
    expect(nav.slice(0, 4).map((i) => i.suffix)).toEqual(["/web", "/seo", "/ga4", "/gtm"]);
    expect(nav.slice(-2).map((i) => i.label)).toEqual(["Redes", "Cerebros"]);
  });
  it("miembro sin área meta no ve META ni GADS", () => {
    const member: Profile = { ...admin, role: "member", areas: { clientes: true, crm: true } };
    const suffixes = teamNav({ internal: false, hiddenTabs: NO_HIDDEN_TABS }, member).map((i) => i.suffix);
    expect(suffixes).not.toContain("/meta");
    expect(suffixes).not.toContain("/gads");
    expect(suffixes).toContain("/crm");
  });
  it("Automatización (vendedores) solo está en Disegno Milano", () => {
    const has = (slug: string, internal = false) =>
      teamNav({ slug, internal, hiddenTabs: NO_HIDDEN_TABS }, admin).some((i) => i.suffix === "/vendedores");
    expect(has("disegno-milano")).toBe(true);
    expect(has("arteplac")).toBe(false);
    expect(has("qualita", true)).toBe(false);
    expect(tabForClient("vendedores", "arteplac")).toBe(false);
    expect(tabForClient("crm", "arteplac")).toBe(true);
  });
  it("sin perfil no ve nada", () => {
    expect(teamNav({ internal: false, hiddenTabs: NO_HIDDEN_TABS }, null)).toEqual([]);
  });
  it("cada solapa del catálogo con grupo existe en la barra", () => {
    const all = teamNav({ internal: false, hiddenTabs: NO_HIDDEN_TABS }, admin).map((i) => i.suffix);
    const grouped = TAB_GROUPS.flatMap((g) => g.suffixes);
    expect(new Set(grouped).size).toBe(grouped.length);
    for (const s of all.filter((s) => s !== "" && s !== "/marca")) expect(grouped).toContain(s);
  });
});

describe("estados", () => {
  it("anuncios de Meta", () => {
    expect(adStatusFromMeta("ACTIVE")).toBe("activo");
    expect(adStatusFromMeta("PAUSED")).toBe("pausado");
    expect(adStatusFromMeta(undefined)).toBe("pausado");
    expect(mainAdStatus(["pausado", "activo"])).toBe("activo");
    expect(mainAdStatus([])).toBeNull();
    expect(isAdStatus("toString")).toBe(false);
  });
  it("clientes", () => {
    expect(isClientStatus("lead")).toBe(true);
    expect(isClientStatus("x")).toBe(false);
    expect(statusMeta("cliente").label).toBe("Cliente");
  });
});
