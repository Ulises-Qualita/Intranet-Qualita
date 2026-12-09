import { expect, test as setup } from "@playwright/test";
import { STAFF_STATE } from "../../playwright.config";

setup("sesión del equipo vigente", async ({ page }) => {
  await page.goto("/");
  await expect(page, "La sesión guardada venció: corré `npm run test:e2e:login`.").not.toHaveURL(/\/login|\/mi-empresa/);
  await page.context().storageState({ path: STAFF_STATE });
});
