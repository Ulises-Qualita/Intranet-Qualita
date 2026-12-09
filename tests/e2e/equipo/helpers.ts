import AxeBuilder from "@axe-core/playwright";
import { type Page, type TestInfo, expect } from "@playwright/test";

// Ruido que no es de la intranet.
const IGNORE = [/Download the React DevTools/, /\[HMR\]/, /\[Fast Refresh\]/, /favicon/];

// Junta los errores de JS y de consola de la página.
export function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() !== "error" || IGNORE.some((r) => r.test(m.text()))) return;
    // Recursos de otros dominios que fallan (miniaturas firmadas de Meta que vencen):
    // la pantalla ya los resuelve con un ícono; no es un error de la intranet.
    const from = m.location().url;
    if (/^Failed to load resource/.test(m.text()) && from && new URL(from).origin !== new URL(page.url()).origin) return;
    errors.push(`console: ${m.text()}`);
  });
  return errors;
}

// Abre una pantalla del equipo y verifica que cargó bien: sin redirigir al login,
// sin pantalla de error de Next, sin errores de JS. Soft: junta todas las fallas.
export async function visit(page: Page, path: string, errors: string[]) {
  errors.length = 0;
  const started = Date.now();
  const res = await page.goto(path, { waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle", { timeout: 30_000 }).catch(() => {});
  const ms = Date.now() - started;
  expect.soft(res?.status() ?? 0, `${path}: status HTTP`).toBeLessThan(400);
  expect.soft(page.url(), `${path}: me mandó al login`).not.toMatch(/\/login/);
  const body = (await page.locator("body").innerText().catch(() => "")) ?? "";
  expect
    .soft(body, `${path}: pantalla de error`)
    .not.toMatch(/Application error|Unhandled Runtime Error|This page couldn.t load|Something went wrong|Algo salió mal/);
  expect.soft(errors, `${path}: errores de JS o consola`).toEqual([]);
  return { ms, body };
}

// Links internos de un selector, sin repetir, sin API, sin parámetros de período.
export async function internalLinks(page: Page, selector: string) {
  const hrefs = await page.locator(selector).evaluateAll((els) => els.map((a) => (a as HTMLAnchorElement).getAttribute("href") ?? ""));
  return [...new Set(hrefs.filter((h) => h.startsWith("/") && !h.startsWith("/api/")).map((h) => h.split("?")[0]))];
}

// axe (WCAG 2.1 AA). Falla con lo crítico o serio; el resto queda adjunto al reporte.
export async function checkA11y(page: Page, info: TestInfo, name: string) {
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  const lines = violations.map((v) => `[${v.impact}] ${v.id} (${v.nodes.length}): ${v.help} — ${v.nodes.slice(0, 3).map((n) => n.target.join(" ")).join(" | ")}`);
  if (lines.length) await info.attach(`axe ${name}`, { body: lines.join("\n"), contentType: "text/plain" });
  const grave = violations.filter((v) => v.impact === "critical" || v.impact === "serious");
  expect.soft(grave.map((v) => `${v.id}: ${v.nodes.slice(0, 3).map((n) => n.target.join(" ")).join(" | ")}`), `${name}: axe grave`).toEqual([]);
}

export async function noHorizontalScroll(page: Page, name: string) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect.soft(overflow, `${name}: scroll horizontal de ${overflow}px`).toBeLessThanOrEqual(1);
}

// El primer cliente común de la lista (no el panel interno).
export async function firstClient(page: Page) {
  await page.goto("/clientes");
  const hrefs = await internalLinks(page, 'a[href^="/clientes/"]');
  const slug = hrefs.map((h) => h.split("/")[2]).find((s) => s && s !== "qualita");
  expect(slug, "no hay clientes visibles para esta cuenta").toBeTruthy();
  return `/clientes/${slug}`;
}
