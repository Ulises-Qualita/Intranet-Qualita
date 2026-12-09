import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test.describe("Login", () => {
  test("muestra logo, Google y el ingreso de clientes, sin errores de consola", async ({ page }) => {
    const errors: string[] = [];
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto("/login");
    await expect(page).toHaveTitle(/Ingresar · Qualita Intranet/);
    await expect(page.getByRole("img", { name: "Qualita" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Continuar con Google" })).toBeEnabled();
    await expect(page.getByLabel("Mail")).toBeVisible();
    await expect(page.getByLabel("Contraseña")).toHaveAttribute("type", "password");
    await expect(page.getByRole("button", { name: "Ingresar" })).toBeVisible();
    await page.waitForLoadState("networkidle");
    expect(errors.filter((e) => !/Download the React DevTools/.test(e))).toEqual([]);
  });

  for (const [code, text] of [
    ["dominio", "Solo se permiten cuentas @qualita.studio"],
    ["auth", "No se pudo completar el ingreso"],
    ["cualquiera", "No se pudo completar el ingreso"],
  ]) {
    test(`?error=${code} muestra el aviso`, async ({ page }) => {
      await page.goto(`/login?error=${code}`);
      await expect(page.locator(".login-err-box")).toContainText(text);
    });
  }

  test("el error no refleja HTML de la URL", async ({ page }) => {
    await page.goto(`/login?error=${encodeURIComponent("<img src=x onerror=alert(1)>")}`);
    await expect(page.locator(".login-err-box")).toContainText("No se pudo completar el ingreso");
    await expect(page.locator(".login-err-box img")).toHaveCount(0);
  });

  test("campos vacíos: el navegador no deja enviar", async ({ page }) => {
    await page.goto("/login");
    await page.getByRole("button", { name: "Ingresar" }).click();
    expect(await page.getByLabel("Mail").evaluate((el: HTMLInputElement) => el.validity.valueMissing)).toBe(true);
    await expect(page).toHaveURL(/\/login$/);
  });

  test("una cuenta del equipo no puede entrar con contraseña", async ({ page }) => {
    await page.goto("/login");
    await page.getByLabel("Mail").fill("alguien@qualita.studio");
    await page.getByLabel("Contraseña").fill("lo-que-sea");
    await page.getByRole("button", { name: "Ingresar" }).click();
    await expect(page.getByText("El equipo de Qualita ingresa con Google.")).toBeVisible();
  });

  test("credenciales incorrectas: mensaje genérico y el form vuelve a habilitarse", async ({ page }) => {
    await page.goto("/login");
    await page.getByLabel("Mail").fill("e2e-no-existe@example.com");
    await page.getByLabel("Contraseña").fill("incorrecta-123");
    await page.getByRole("button", { name: "Ingresar" }).click();
    await expect(page.getByText("Mail o contraseña incorrectos.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Ingresar" })).toBeEnabled();
    await expect(page).toHaveURL(/\/login$/);
  });

  test("se puede usar entero con el teclado", async ({ page }) => {
    await page.goto("/login");
    const order: string[] = [];
    for (let i = 0; i < 4; i++) {
      await page.keyboard.press("Tab");
      order.push(await page.evaluate(() => document.activeElement?.textContent?.trim() || (document.activeElement as HTMLInputElement)?.name || ""));
    }
    expect(order).toEqual(["Continuar con Google", "email", "password", "Ingresar"]);
    // El foco se ve: algún contorno o sombra distinto al de reposo.
    const styles = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement;
      const s = getComputedStyle(el);
      return { outline: s.outlineStyle, width: s.outlineWidth, shadow: s.boxShadow };
    });
    expect(styles.outline !== "none" && styles.width !== "0px" || styles.shadow !== "none").toBe(true);
  });

  test("accesibilidad (axe, WCAG 2.1 AA)", async ({ page }) => {
    await page.goto("/login");
    const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
    expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
  });

  test("accesibilidad con el aviso de error visible", async ({ page }) => {
    await page.goto("/login?error=dominio");
    await expect(page.locator(".login-err-box")).toBeVisible();
    const { violations } = await new AxeBuilder({ page }).withTags(["wcag2aa"]).analyze();
    expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
  });

  test("accesibilidad en tema oscuro", async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("theme", "dark"));
    await page.goto("/login");
    const { violations } = await new AxeBuilder({ page }).withTags(["wcag2aa"]).analyze();
    expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
  });

  test("sin scroll horizontal y con blancos de toque cómodos", async ({ page }, info) => {
    await page.goto("/login");
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    for (const name of ["Continuar con Google", "Ingresar"]) {
      const box = await page.getByRole("button", { name }).boundingBox();
      expect(box!.height, `${name} alto`).toBeGreaterThanOrEqual(40);
    }
    for (const label of ["Mail", "Contraseña"]) {
      const box = await page.getByLabel(label).boundingBox();
      expect(box!.height, `${label} alto`).toBeGreaterThanOrEqual(36);
    }
    await page.screenshot({ path: `test-results/login-${info.project.name}.png`, fullPage: true });
  });
});
