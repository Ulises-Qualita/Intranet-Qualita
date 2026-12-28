import { expect, test } from "@playwright/test";

// Solo lectura: entra por URL, sigue las solapas y abre "Herramientas" (un GET).
// No escribe en el chat ni toca conexiones.
test("Conexiones abre en el cliente con el que se trabaja y al volver sigue el chat", async ({ page }, info) => {
  await page.goto("/esbirrillos");
  const clients = page.locator(".esb-client");
  await expect(clients.first()).toBeVisible();
  test.skip((await clients.count()) < 2, "Hace falta un cliente además de Qualita");
  // El primero es Qualita, que era adonde se iba siempre.
  const name = (await clients.nth(1).locator("span").last().innerText()).trim();
  await clients.nth(1).click();
  await page.locator(".esb-go").click();
  await expect(page.locator(".esb-head small")).toContainText(name);
  const chat = page.url();

  await page.getByRole("button", { name: "Herramientas", exact: true }).click();
  const box = page.locator("dialog[open]");
  await expect(box.getByRole("heading", { name: "Datos de la intranet" })).toBeVisible();
  await expect(box.getByRole("heading", { level: 2 })).toContainText(name);
  await page.screenshot({ path: info.outputPath("herramientas.png") });
  await box.getByRole("button", { name: "Cerrar" }).click();

  const tabs = page.locator(".client-tabbar");
  await tabs.getByRole("link", { name: "Conexiones" }).click();
  await expect(page.getByRole("heading", { name: `Conectado en ${name}` })).toBeVisible();
  await page.screenshot({ path: info.outputPath("conexiones.png"), fullPage: true });

  await tabs.getByRole("link", { name: "Esbirros" }).click();
  await expect(page.locator(".esb-head small")).toContainText(name);
  expect(page.url()).toBe(chat);
});
