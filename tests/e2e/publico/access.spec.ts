import { expect, test } from "@playwright/test";

// Sin sesión: nada del equipo ni de los clientes se ve, todo lleva al login.
test.describe("Sin sesión", () => {
  for (const path of ["/", "/clientes", "/admin", "/admin/cuentas", "/equipo", "/it", "/it/n8n", "/agente", "/foro", "/mi-empresa", "/mi-empresa/portal", "/clientes/qualita/meta?mes=2026-10"]) {
    test(`${path} → /login`, async ({ page }) => {
      await page.goto(path);
      await expect(page).toHaveURL(/\/login$/);
    });
  }

  for (const path of ["/api/agente", "/api/reportes", "/api/skills/x", "/api/drive/x", "/api/marca/logos", "/api/integraciones/meta/start"]) {
    test(`API ${path} no responde datos`, async ({ request }) => {
      const res = await request.get(path, { maxRedirects: 0 });
      expect([301, 302, 303, 307, 308, 401, 403, 405]).toContain(res.status());
      if (res.status() >= 300 && res.status() < 400) expect(res.headers().location).toMatch(/\/login$/);
    });
  }

  test("POST a una API sin sesión tampoco pasa", async ({ request }) => {
    const res = await request.post("/api/agente", { data: { messages: [] }, maxRedirects: 0 });
    expect(res.status()).not.toBe(200);
  });

  test("cron sin secreto o con uno incorrecto: 401", async ({ request }) => {
    expect((await request.get("/api/cron/sync")).status()).toBe(401);
    const wrong = await request.get("/api/cron/sync", { headers: { authorization: "Bearer nope" } });
    expect(wrong.status()).toBe(401);
  });
});

test.describe("Callback de OAuth", () => {
  test("sin code vuelve al login con error", async ({ request }) => {
    const res = await request.get("/auth/callback", { maxRedirects: 0 });
    expect(res.headers().location).toMatch(/\/login\?error=auth$/);
  });

  for (const next of ["//evil.example", "/\\evil.example", "https://evil.example"]) {
    test(`code inválido + next=${next} nunca sale del sitio`, async ({ request, baseURL }) => {
      const res = await request.get(`/auth/callback?code=fake&next=${encodeURIComponent(next)}`, { maxRedirects: 0 });
      const location = new URL(res.headers().location, baseURL);
      expect(location.origin).toBe(new URL(baseURL!).origin);
      expect(location.pathname).toBe("/login");
    });
  }
});

test.describe("Cabeceras de seguridad", () => {
  test("presentes y sin X-Powered-By", async ({ request }) => {
    const h = (await request.get("/login")).headers();
    expect(h["x-frame-options"]).toBe("SAMEORIGIN");
    expect(h["x-content-type-options"]).toBe("nosniff");
    expect(h["referrer-policy"]).toBe("strict-origin-when-cross-origin");
    expect(h["strict-transport-security"]).toContain("max-age=");
    expect(h["permissions-policy"]).toContain("camera=()");
    expect(h["x-powered-by"]).toBeUndefined();
  });

  test("también en las redirecciones del proxy", async ({ request }) => {
    const h = (await request.get("/admin", { maxRedirects: 0 })).headers();
    expect(h["x-frame-options"]).toBe("SAMEORIGIN");
  });
});
