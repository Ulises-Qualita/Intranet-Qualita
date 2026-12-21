import { describe, expect, it } from "vitest";
import { countBrand, sortBrandFiles } from "@/lib/brand-sort";

const file = (path: string, size = path.length) => ({ id: path, name: path.split("/").at(-1)!, mimeType: "", size, path });
const names = (list: { name: string }[]) => list.map((f) => f.name);

describe("carpeta de marca: qué es cada archivo", () => {
  // La estructura real con la que entregan las diseñadoras (Arteplac).
  const sorted = sortBrandFiles([
    file("/Manual de marca Arteplac.pdf"),
    file("/Manual Editable/Manual de marca Arteplac.ai"),
    file("/Manual Editable/Links/tarjetas-mockup.png"),
    file("/Manual Editable/Links/cocina.jpg", 10),
    file("/Manual Editable/Fonts/Montserrat-Bold.ttf"),
    file("/Recursos/Íconos/PNG/cama.png"),
    file("/Aplicaciones/Papelería/Tarjetas/PDF/Tarjetas.pdf"),
    file("/Aplicaciones/Papelería/Tarjetas/AI/Fonts/Montserrat-Bold.ttf"),
    file("/Aplicaciones/Redes Sociales/Post/PNG/post1.jpg"),
    file("/Aplicaciones/Redes Sociales/Post/AI/Links/cocina.jpg", 10),
    file("/Logo Arteplac/PNG/Logo-principal.png"),
    file("/Logo Arteplac/PDF/Logo principal.pdf"),
    file("/Viejo/Logo/logo2019.png"),
  ]);

  it("encuentra el PDF del manual y no confunde su editable", () => {
    expect(sorted.manual?.name).toBe("Manual de marca Arteplac.pdf");
    expect(names(sorted.plantillas)).toEqual(["Tarjetas.pdf"]);
  });
  it("manda la carpeta más cercana y los repetidos van una vez", () => {
    expect(names(sorted.redes)).toEqual(["post1.jpg"]);
    expect(names(sorted.imagenes)).toEqual(["tarjetas-mockup.png", "cocina.jpg"]);
    expect(names(sorted.fuentes)).toEqual(["Montserrat-Bold.ttf"]);
    expect(countBrand(sorted).recursos).toBe(1);
  });
  it("logos: todos los formatos, sin las versiones viejas", () => {
    expect(names(sorted.logos)).toEqual(["Logo-principal.png", "Logo principal.pdf"]);
  });
  it("conserva la subcarpeta de cada logo, para no mezclar dos con el mismo nombre", () => {
    const { logos } = sortBrandFiles([file("/Logotipo/Isotipo/PNG/Negro.png"), file("/Logotipo/Principal/PNG/Negro.png")]);
    expect(logos.map((f) => f.path)).toEqual(["/Isotipo/PNG/Negro.png", "/Principal/PNG/Negro.png"]);
  });
  it("no adivina el manual si hay varios PDF sueltos", () => {
    expect(sortBrandFiles([file("/a.pdf"), file("/b.pdf")]).manual).toBeNull();
    expect(sortBrandFiles([file("/a.pdf")]).manual?.name).toBe("a.pdf");
  });
});
