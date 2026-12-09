import { expect, test } from "@playwright/test";
import { checkA11y, firstClient, internalLinks, noHorizontalScroll, visit, watchErrors } from "./helpers";

// Recorre las pantallas siguiendo solo links (nunca botones): solo lectura.
test.describe.configure({ mode: "parallel" });
test.setTimeout(10 * 60_000);

const timings: Record<string, number> = {};
test.afterAll(async () => {
  const slow = Object.entries(timings).filter(([, ms]) => ms > 3000);
  if (slow.length) console.log("Pantallas lentas (> 3 s):", slow.map(([p, ms]) => `${p} ${ms} ms`).join(", "));
});

test("zona Qualita: todas las entradas de la sidebar", async ({ page }, info) => {
  const errors = watchErrors(page);
  await page.goto("/");
  const links = await internalLinks(page, ".sidebar .nav-btn[href]");
  expect(links.length, "la sidebar no tiene entradas").toBeGreaterThan(2);
  for (const path of links) {
    await test.step(path, async () => {
      timings[path] = (await visit(page, path, errors)).ms;
      await noHorizontalScroll(page, path);
      if (info.project.name.endsWith("desktop")) await checkA11y(page, info, path);
    });
  }
});

test("Administración: todas las solapas", async ({ page }, info) => {
  const errors = watchErrors(page);
  await page.goto("/admin");
  test.skip(page.url().includes("/login") || (await page.getByText("Sin acceso a esta sección").count()) > 0, "la cuenta no es admin");
  const tabs = await internalLinks(page, ".client-tabbar a.client-tab");
  for (const path of tabs) {
    await test.step(path, async () => {
      timings[path] = (await visit(page, path, errors)).ms;
      await noHorizontalScroll(page, path);
      if (info.project.name.endsWith("desktop")) await checkA11y(page, info, path);
    });
  }
});

for (const which of ["cliente", "interno"] as const) {
  test(`panel de un ${which}: todas las solapas y sub-solapas`, async ({ page }, info) => {
    const errors = watchErrors(page);
    const base = which === "interno" ? "/clientes/qualita" : await firstClient(page);
    await page.goto(base);
    const seen = new Set<string>();
    const queue = await internalLinks(page, ".client-tabbar a");
    expect(queue.length, `${base} sin solapas`).toBeGreaterThan(0);
    while (queue.length) {
      const path = queue.shift()!;
      if (seen.has(path) || !path.startsWith(base)) continue;
      seen.add(path);
      await test.step(path, async () => {
        timings[path] = (await visit(page, path, errors)).ms;
        await noHorizontalScroll(page, path);
        if (info.project.name.endsWith("desktop")) await checkA11y(page, info, path);
        // Las hermanas del grupo aparecen recién dentro del padre.
        for (const sub of await internalLinks(page, ".client-subtabs a")) if (!seen.has(sub)) queue.push(sub);
      });
    }
    console.log(`${base}: ${seen.size} solapas recorridas`);
  });
}
