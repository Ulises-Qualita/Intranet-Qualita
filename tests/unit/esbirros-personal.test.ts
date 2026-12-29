import { afterEach, describe, expect, it, vi } from "vitest";
import { canUseConnection, connectionTool, connectionWays, isPersonal } from "@/lib/esbirros-shared";
import { ownApp } from "@/lib/esbirros/own-app";

afterEach(() => vi.unstubAllEnvs());

describe("cuentas personales (Canva)", () => {
  it("solo la usa quien la conectó; las del cliente, todo el equipo", () => {
    expect(isPersonal("canva")).toBe(true);
    expect(canUseConnection({ kind: "canva", created_by: "ana" }, "ana")).toBe(true);
    expect(canUseConnection({ kind: "canva", created_by: "ana" }, "beto")).toBe(false);
    // Sin dueño (se borró su usuario), no la usa nadie.
    expect(canUseConnection({ kind: "canva", created_by: null }, "ana")).toBe(false);
    expect(canUseConnection({ kind: "notion", created_by: "ana" }, "beto")).toBe(true);
    expect(canUseConnection({ kind: "notion", created_by: null }, "beto")).toBe(true);
  });

  it("no ofrece pedírsela a otra persona", () => {
    expect(connectionWays(connectionTool("canva"), null).map((w) => w.way)).toEqual(["login"]);
    expect(connectionWays(connectionTool("notion"), null).map((w) => w.way)).toContain("ask");
  });

  it("necesita las dos claves de su app, y no usa las de Slack", () => {
    vi.stubEnv("SLACK_CLIENT_ID", "s");
    vi.stubEnv("SLACK_CLIENT_SECRET", "s");
    vi.stubEnv("CANVA_CLIENT_ID", "id");
    vi.stubEnv("CANVA_CLIENT_SECRET", "");
    expect(ownApp("canva")).toBeNull();
    vi.stubEnv("CANVA_CLIENT_SECRET", " clave ");
    expect(ownApp("canva")).toMatchObject({ clientId: "id", clientSecret: "clave" });
    expect(ownApp("canva")!.scope).toContain("design:meta:read design:content:read");
    expect(ownApp("notion")).toBeNull();
  });
});
