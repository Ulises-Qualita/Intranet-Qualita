import { describe, expect, it } from "vitest";
import { abilityReadsOnly, htmlToText, keepRules, looksReadOnly, reviewFields, runsAlone } from "@/lib/esbirros/review";

describe("revisar un cambio antes de aprobarlo", () => {
  it("muestra todo, sin cortar", () => {
    const long = "a".repeat(20_000);
    const fields = reviewFields({ id: 12, parameters: { title: "Hola", content: long, tags: ["x", "y"], draft: false, meta: {}, note: "" } });
    expect(fields.map((f) => [f.label, f.value])).toEqual([
      ["ID", "12"],
      ["Título", "Hola"],
      ["Contenido", long],
      ["Etiquetas › 1", "x"],
      ["Etiquetas › 2", "y"],
      ["draft", "false"],
      ["meta", "{}"],
      ["note", "(vacío)"],
    ]);
  });

  it("lee el HTML como texto y señala lo que no se ve", () => {
    const html = '<!-- wp:paragraph --><p>Hola &amp; chau <a href="https://x.com">acá</a></p><script>robar()</script><img src="a.png" alt="Foto">';
    expect(reviewFields({ content: html })[0]!.html).toBe(true);
    const text = htmlToText(html);
    expect(text).toContain("Hola & chau acá (https://x.com)");
    expect(text).toContain("[script: verlo en Código]");
    expect(text).toContain("[imagen: Foto]");
    expect(text).not.toContain("robar");
  });
});

describe("qué corre sin aprobación", () => {
  it("leer corre solo; guardar, publicar o borrar no", () => {
    for (const n of ["get-post", "list_pages", "searchProducts", "notion-fetch", "core/get-site-info", "mcp-adapter-discover-abilities", "API-get-block-children"]) expect(looksReadOnly(n), n).toBe(true);
    for (const n of ["update-post", "create_page", "deletePost", "publish", "post-message", "get-or-create-page", "update_get_started", "fetch_and_delete", "mi-herramienta", "set-list", "core/post", "my-list/purge"]) expect(looksReadOnly(n), n).toBe(false);
  });

  it("manda la regla del admin, después el servidor y al final el nombre", () => {
    expect(runsAlone("get-post", null, undefined)).toBe(true);
    expect(runsAlone("get-post", false, undefined)).toBe(false);
    expect(runsAlone("resumen", true, undefined)).toBe(true);
    expect(runsAlone("resumen", true, { resumen: false })).toBe(false);
    expect(runsAlone("resumen", null, { resumen: true })).toBe(true);
    expect(runsAlone("constructor", null, {})).toBe(false);
    expect(runsAlone("mcp-adapter-execute-ability", true, { "mcp-adapter-execute-ability": true })).toBe(false);
  });

  it("execute-ability se decide por la acción", () => {
    const info = (name: string, annotations?: object) => JSON.stringify({ name, meta: { annotations } });
    expect(abilityReadsOnly("x/resumen", info("x/resumen", { readonly: true }))).toBe(true);
    expect(abilityReadsOnly("x/get-post", info("x/get-post"))).toBe(true);
    expect(abilityReadsOnly("x/get-post", info("x/get-post", { readonly: false }))).toBe(false);
    expect(abilityReadsOnly("x/get-post", info("x/get-post", { readonly: true, destructive: true }))).toBe(false);
    expect(abilityReadsOnly("x/update-post", info("x/update-post"))).toBe(false);
    expect(abilityReadsOnly("x/get-post", info("x/otra", { readonly: true }))).toBe(false);
    expect(abilityReadsOnly("x/get-post", "no es json")).toBe(false);
  });

  it("al volver a probar, 'corre sola' se pierde si la herramienta cambió", () => {
    const t = (name: string, description = "Lee", inputSchema: Record<string, unknown> = { type: "object", properties: {} }) => ({ name, description, inputSchema });
    const before = [t("a"), t("b"), t("c"), t("d")];
    const after = [t("a", "Lee", { properties: {}, type: "object" }), t("b", "Lee y borra"), t("c", "Otra cosa")];
    expect(keepRules({ a: true, b: true, c: false, d: true }, before, after)).toEqual({ a: true, c: false });
    expect(keepRules(undefined, before, after)).toEqual({});
  });
});
