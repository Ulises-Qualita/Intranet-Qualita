import { describe, expect, it } from "vitest";
import { type Seller, formatWhatsapp, parseSellerChange, receivers, sortByTeam } from "@/lib/sellers";

const seller = (id: number, nombre: string, particular: boolean, profesional: boolean): Seller => ({
  id, nombre, particular, profesional, email: "", whatsapp: "", equipo: "", orden: id, actualizado: "2026-12-23T12:00:00Z",
});

describe("vendedores", () => {
  it("valida el cambio y descarta campos desconocidos", () => {
    expect(parseSellerChange({ id: 3, particular: true, nombre: "x" })).toEqual({ change: { id: 3, particular: true } });
    expect(parseSellerChange({ id: 3, particular: false, profesional: true })).toEqual({ change: { id: 3, particular: false, profesional: true } });
    for (const bad of [null, {}, { id: "3", particular: true }, { id: NaN, particular: true }, { id: 3 }, { id: 3, particular: "true" }, { id: 3, profesional: null }]) {
      expect(parseSellerChange(bad)).toHaveProperty("error");
    }
  });
  it("formatea el WhatsApp", () => {
    expect(formatWhatsapp("5491156228882")).toBe("+54 9 11 5622-8882");
    expect(formatWhatsapp("5493515551234")).toBe("+54 9 3515551234");
    expect(formatWhatsapp("")).toBe("");
  });
  it("ordena por equipo y por orden, sin equipo al final", () => {
    const list = [["Sin", "", 1], ["B", "Profesionales", 4], ["A", "Particulares", 2], ["C", "Particulares", 5]].map(([nombre, equipo, orden]) => ({
      ...seller(Number(orden), String(nombre), false, false),
      equipo: String(equipo),
    }));
    expect(sortByTeam(list).map((s) => s.nombre)).toEqual(["A", "C", "B", "Sin"]);
  });
  it("resume quién recibe, con nombre completo si se repite el de pila", () => {
    const list = [seller(1, "Anabella Laurenza", true, false), seller(3, "Andy", true, true)];
    expect(receivers(list, "particular")).toBe("Anabella, Andy");
    expect(receivers(list, "profesional")).toBe("Andy");
    expect(receivers([...list, seller(4, "Andy Paz", false, true)], "profesional")).toBe("Andy, Andy Paz");
  });
});
