import { MarkdownManager } from "@tiptap/markdown";
import { describe, expect, it } from "vitest";
import { planExtensions } from "@/lib/it-markdown";
import { plainDescription } from "@/lib/it-plan";

const { marked, markedOptions } = planExtensions.at(-1)!.options as ConstructorParameters<typeof MarkdownManager>[0] & object;
const manager = new MarkdownManager({ marked, markedOptions, extensions: planExtensions });
const types = (md: string) => manager.parse(md).content?.map((n) => n.type);
const back = (md: string) => manager.serialize(manager.parse(md));

describe("descripción de un ticket en Markdown", () => {
  it("guarda y vuelve a leer el formato sin cambiarlo", () => {
    for (const md of [
      "# Grande\n\n## Mediano\n\n### Chico",
      "**negrita** *cursiva* ++subrayado++ ~~tachado~~ `código`",
      "- [ ] uno\n- [x] dos\n  - [ ] adentro",
      "- a\n- b\n\n1. a\n2. b\n\n> cita",
    ]) {
      expect(back(md)).toBe(md);
    }
    expect(types("- [x] a")).toEqual(["taskList"]);
  });

  it("no pierde nada de una descripción vieja de texto plano", () => {
    expect(plainDescription(back("uno\ndos\n\ntres"))).toBe("uno dos tres");
    expect(manager.parse("uno\ndos").content?.[0].content?.map((n) => n.type)).toEqual(["text", "hardBreak", "text"]);
    // Una tabla y un renglón de guiones quedan como texto.
    expect(plainDescription(back("| a | b |\n|---|---|\n| 1 | 2 |"))).toContain("| 1 | 2 |");
    expect(types("a\n---\nb")).toEqual(["paragraph", "horizontalRule", "paragraph"]);
    const odd = "usar <b>x</b>, a < b && snake_case_x y 2*3*4 [x]";
    expect(plainDescription(back(odd))).toBe(odd);
    expect(back(back(odd))).toBe(back(odd));
  });

  it("la tabla muestra el texto sin las marcas", () => {
    expect(plainDescription("# Título\n\n**Negrita** y *cursiva*\n\n- [x] hecho\n- punto\n\n---\n\n> [link](https://a.com) ++x++ `y`")).toBe(
      "Título Negrita y cursiva hecho punto link x y",
    );
    expect(plainDescription("- [ ] **~~a~~**\n\n&nbsp;\n\n1. b")).toBe("a 1. b");
  });
});
