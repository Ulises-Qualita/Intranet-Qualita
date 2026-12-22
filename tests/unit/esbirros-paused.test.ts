import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ wip: true, profile: null as null | { role: string; active: boolean } }));
const CLIENT = "11111111-1111-4111-8111-111111111111";

vi.mock("@/lib/features", () => ({ featureEnabled: async () => state.wip }));
vi.mock("@/lib/auth", () => ({ getSession: async () => (state.profile ? { user: { id: "u" }, profile: state.profile } : null) }));
vi.mock("@/lib/data", () => ({ getClientsWithStudio: async () => [{ id: CLIENT }] }));

import { clientScope, esbirroScope, esbirrosPaused } from "@/lib/esbirros/access";

const admin = { role: "admin", active: true };
const member = { role: "member", active: true };

describe("cartel en desarrollo de Esbirrillos", () => {
  beforeEach(() => {
    state.wip = true;
  });

  it("prendido, solo atiende a los administradores", async () => {
    state.profile = admin;
    expect(await esbirrosPaused()).toBe(false);
    expect(await esbirroScope("pauta", CLIENT)).not.toBeNull();
    expect(await clientScope(CLIENT)).not.toBeNull();

    state.profile = member;
    expect(await esbirrosPaused()).toBe(true);
    expect(await esbirroScope("pauta", CLIENT)).toBeNull();
    expect(await clientScope(CLIENT)).toBeNull();
  });

  it("prendido, un admin inactivo o sin sesión tampoco entra", async () => {
    for (const profile of [{ role: "admin", active: false }, null]) {
      state.profile = profile;
      expect(await esbirrosPaused()).toBe(true);
      expect(await esbirroScope("pauta", CLIENT)).toBeNull();
    }
  });

  it("apagado, atiende a todo el equipo", async () => {
    state.wip = false;
    state.profile = member;
    expect(await esbirrosPaused()).toBe(false);
    expect(await esbirroScope("pauta", CLIENT)).not.toBeNull();
  });
});
