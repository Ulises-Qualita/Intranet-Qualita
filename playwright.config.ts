import { existsSync } from "node:fs";
import { defineConfig, devices } from "@playwright/test";

// E2E en dos partes:
// - tests/e2e/publico: lo que se ve sin sesión (login, redirecciones, APIs, cabeceras).
// - tests/e2e/equipo: las pantallas del equipo, con una sesión real guardada por
//   `npm run test:e2e:login` (Google no deja loguearse desde Playwright). Si no hay
//   sesión guardada, esa parte no corre. Son de solo lectura: corren contra la base real.
//
// Levanta `next dev` en el 3000 (el puerto al que Supabase deja volver del login de
// Google). Si ya hay algo corriendo ahí, lo usa. Con E2E_BASE_URL apunta a otro server.
const PORT = 3000;
const baseURL = process.env.E2E_BASE_URL ?? `http://localhost:${PORT}`;
export const STAFF_STATE = "playwright/.auth/equipo.json";
const hasStaff = existsSync(STAFF_STATE);

const shared = { locale: "es-AR", timezoneId: "America/Argentina/Buenos_Aires" };

export default defineConfig({
  testDir: "tests/e2e",
  timeout: 90_000,
  expect: { timeout: 20_000 },
  fullyParallel: true,
  workers: 2,
  reporter: [["list"], ["html", { open: "never" }]],
  use: { baseURL, ...shared, trace: "retain-on-failure" },
  projects: [
    { name: "publico-desktop", testDir: "tests/e2e/publico", use: { ...devices["Desktop Chrome"], ...shared } },
    { name: "publico-mobile", testDir: "tests/e2e/publico", use: { ...devices["Pixel 7"], ...shared } },
    ...(hasStaff
      ? [
          // Refresca la sesión una vez y la vuelve a guardar: Supabase rota el refresh
          // token, y que varios tests usen el viejo a la vez puede cerrar la sesión.
          { name: "sesion", testDir: "tests/e2e", testMatch: /sesion\.setup\.ts/, use: { storageState: STAFF_STATE } },
          {
            name: "equipo-desktop",
            testDir: "tests/e2e/equipo",
            dependencies: ["sesion"],
            use: { ...devices["Desktop Chrome"], ...shared, storageState: STAFF_STATE },
          },
          {
            name: "equipo-mobile",
            testDir: "tests/e2e/equipo",
            dependencies: ["sesion"],
            use: { ...devices["Pixel 7"], ...shared, storageState: STAFF_STATE },
          },
        ]
      : []),
  ],
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : { command: `npx next dev -p ${PORT}`, url: `${baseURL}/login`, timeout: 300_000, reuseExistingServer: true },
});
