import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Tests unitarios de la lógica pura de lib/ (sin server, sin Supabase).
export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./", import.meta.url)) } },
  test: {
    include: ["tests/unit/**/*.test.ts"],
    environment: "node",
    // Todo lo que formatea fechas usa la hora de Argentina; los tests fijan el reloj.
    env: { TZ: "UTC" },
  },
});
