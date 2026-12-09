// Guarda una sesión del equipo para los E2E (tests/e2e/equipo).
//
// Google no deja iniciar sesión en un navegador controlado por Playwright, así que
// esto abre el Chrome instalado, normal, con un perfil temporal vacío, en el login
// de la intranet. Entrás con Google a mano; cuando llegás a Inicio, se conecta por
// CDP, guarda las cookies en playwright/.auth/equipo.json y cierra ese Chrome.
//
// Requiere la intranet corriendo (npm run dev, en el 3000 o en E2E_BASE_URL).
// El archivo tiene tokens de tu sesión: está en .gitignore, no compartirlo.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "@playwright/test";

const BASE = process.env.E2E_BASE_URL ?? "http://localhost:3000";
const OUT = "playwright/.auth/equipo.json";
const PORT = 9333;
const CHROME = [
  process.env.CHROME_PATH,
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
].find((p) => p && existsSync(p));
if (!CHROME) throw new Error("No encontré Chrome. Pasá su ruta en CHROME_PATH.");

const res = await fetch(`${BASE}/login`).catch(() => null);
if (!res?.ok) throw new Error(`La intranet no responde en ${BASE}. Levantala con npm run dev.`);

const profile = mkdtempSync(join(tmpdir(), "intranet-e2e-"));
const chrome = spawn(
  CHROME,
  [`--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, "--no-first-run", "--no-default-browser-check", `${BASE}/login`],
  { stdio: "ignore" },
);

let browser;
for (let i = 0; i < 40 && !browser; i++) {
  await new Promise((r) => setTimeout(r, 500));
  browser = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`).catch(() => undefined);
}
if (!browser) throw new Error("No me pude conectar a Chrome.");

console.log("Iniciá sesión con Google en la ventana de Chrome que se abrió (tenés 10 minutos).");
const context = browser.contexts()[0];
const deadline = Date.now() + 10 * 60_000;
const home = new URL("/", BASE).href;
while (Date.now() < deadline) {
  if (context.pages().some((p) => p.url() === home)) break;
  await new Promise((r) => setTimeout(r, 1000));
}
if (!context.pages().some((p) => p.url() === home)) {
  chrome.kill();
  throw new Error("No llegaste a Inicio a tiempo (o la cuenta no es del equipo).");
}

mkdirSync("playwright/.auth", { recursive: true });
await context.storageState({ path: OUT });
await browser.close().catch(() => {});
chrome.kill();
await new Promise((r) => setTimeout(r, 1000));
rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
console.log(`Sesión guardada en ${OUT}.`);
