import { expect, test } from "@playwright/test";
import { firstClient, watchErrors } from "./helpers";

// Con streaming Next sirve el 404 con status 200 (doc de not-found en Next 16):
// se chequea la pantalla, no el status.
test("cliente inexistente: el 404 propio, en español", async ({ page }) => {
  await page.goto("/clientes/no-existe-e2e-xyz");
  await expect(page.getByRole("heading", { name: "No encontramos esta página" })).toBeVisible();
  await expect(page.locator("body")).not.toContainText(/This page could not be found|Application error/);
  await page.getByRole("link", { name: "Volver al inicio" }).click();
  await expect(page).toHaveURL(/\/$/);
});

test("período: cambiar de mes actualiza la URL, el atajo activo y viaja a otras solapas", async ({ page }, info) => {
  test.skip(info.project.name.endsWith("mobile"), "el selector se prueba en escritorio");
  const errors = watchErrors(page);
  const base = await firstClient(page);
  await page.goto(base);
  // Los atajos son botones (navegan con useTransition): el primero es el mes más viejo.
  const months = page.locator(".client-period .range > button");
  await expect(months).toHaveCount(3);
  await expect(months.last()).toHaveClass(/\bon\b/);
  await months.first().click();
  await expect(page).toHaveURL(/[?&]mes=\d{4}-\d{2}/);
  const mes = new URL(page.url()).searchParams.get("mes");
  await expect(months.first()).toHaveClass(/\bon\b/);
  await expect(months.last()).not.toHaveClass(/\bon\b/);
  const tabWithPeriod = page.locator(".client-tabbar a[href*='mes=']").first();
  if (await tabWithPeriod.count()) await expect(tabWithPeriod).toHaveAttribute("href", new RegExp(`mes=${mes}`));
  expect(errors).toEqual([]);
});

test("solapa activa marcada con aria-current", async ({ page }) => {
  const base = await firstClient(page);
  await page.goto(base);
  await expect(page.locator(".client-tabbar [aria-current='page']")).toHaveCount(1);
});

test("tema oscuro: se activa, sobrevive a recargar y vuelve", async ({ page }) => {
  await page.goto("/");
  const html = page.locator("html");
  const toggle = page.getByRole("button", { name: /Cambiar a modo (oscuro|claro)/ }).first();
  const wasDark = ((await html.getAttribute("class")) ?? "").includes("dark");
  if (!(await toggle.isVisible())) await page.getByRole("button", { name: "Abrir menú" }).click();
  await toggle.click();
  await expect(html).toHaveClass(wasDark ? /^(?!.*\bdark\b)/ : /\bdark\b/);
  await page.reload();
  await expect(html).toHaveClass(wasDark ? /^(?!.*\bdark\b)/ : /\bdark\b/);
  // Sin parpadeo: la clase ya está antes de hidratar (la pone el script del layout).
  const early = await page.evaluate(() => document.documentElement.classList.contains("dark"));
  expect(early).toBe(!wasDark);
});

test.describe("móvil", () => {
  test.beforeEach(({}, info) => test.skip(!info.project.name.endsWith("mobile"), "solo en celular"));

  test("el menú se abre, se cierra con Escape, tocando afuera y al navegar", async ({ page }) => {
    await page.goto("/");
    const html = page.locator("html");
    const toggle = page.getByRole("button", { name: "Abrir menú" }).first();
    await expect(page.locator(".sidebar")).not.toBeInViewport();
    await toggle.click();
    await expect(html).toHaveAttribute("data-nav", "open");
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await expect(page.locator(".sidebar")).toBeInViewport();
    await page.keyboard.press("Escape");
    await expect(html).not.toHaveAttribute("data-nav", "open");

    await toggle.click();
    await page.locator(".nav-backdrop").click({ position: { x: 380, y: 300 } });
    await expect(html).not.toHaveAttribute("data-nav", "open");

    await toggle.click();
    await page.locator(".sidebar .nav-btn[href='/clientes']").click();
    await expect(page).toHaveURL(/\/clientes$/);
    await expect(html).not.toHaveAttribute("data-nav", "open");
  });

  test("el panel de un cliente también tiene menú", async ({ page }) => {
    const base = await firstClient(page);
    await page.goto(base);
    await expect(page.getByRole("button", { name: "Abrir menú" }).first()).toBeVisible();
  });
});
