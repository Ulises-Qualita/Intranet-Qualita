import { describe, expect, it } from "vitest";
import { DEFAULT_MEMBER_AREAS, type Profile, canAccess, initialsOf, isQualitaEmail, isStaffClaims } from "@/lib/auth-shared";

const google = { provider: "google", providers: ["google"] };
const oauth = [{ method: "oauth", timestamp: 1 }];

describe("isQualitaEmail", () => {
  it("acepta el dominio, sin importar mayúsculas", () => {
    expect(isQualitaEmail("ulises@qualita.studio")).toBe(true);
    expect(isQualitaEmail("Ulises@Qualita.Studio")).toBe(true);
  });
  it("rechaza dominios parecidos", () => {
    expect(isQualitaEmail("x@evilqualita.studio")).toBe(false);
    expect(isQualitaEmail("x@qualita.studio.evil.com")).toBe(false);
    expect(isQualitaEmail("x@sub.qualita.studio")).toBe(false);
    expect(isQualitaEmail("qualita.studio")).toBe(false);
  });
  it("rechaza vacíos", () => {
    expect(isQualitaEmail(null)).toBe(false);
    expect(isQualitaEmail(undefined)).toBe(false);
    expect(isQualitaEmail("")).toBe(false);
  });
});

describe("isStaffClaims", () => {
  it("equipo: mail del dominio + Google + sesión OAuth", () => {
    expect(isStaffClaims({ email: "a@qualita.studio", app_metadata: google, amr: oauth })).toBe(true);
  });
  it("acepta amr como lista de strings", () => {
    expect(isStaffClaims({ email: "a@qualita.studio", app_metadata: google, amr: ["oauth"] })).toBe(true);
  });
  it("registro con mail y contraseña del dominio no es equipo", () => {
    expect(
      isStaffClaims({ email: "a@qualita.studio", app_metadata: { provider: "email", providers: ["email"] }, amr: [{ method: "password" }] }),
    ).toBe(false);
  });
  it("cuenta con Google pero sesión abierta con contraseña no es equipo", () => {
    expect(
      isStaffClaims({
        email: "a@qualita.studio",
        app_metadata: { provider: "email", providers: ["email", "google"] },
        amr: [{ method: "password" }],
      }),
    ).toBe(false);
  });
  it("Google con otro dominio no es equipo", () => {
    expect(isStaffClaims({ email: "a@gmail.com", app_metadata: google, amr: oauth })).toBe(false);
  });
  it("sin amr queda el chequeo del proveedor", () => {
    expect(isStaffClaims({ email: "a@qualita.studio", app_metadata: { provider: "google" } })).toBe(true);
    expect(isStaffClaims({ email: "a@qualita.studio", app_metadata: { provider: "email" } })).toBe(false);
  });
  describe("miembro externo (dado de alta por un admin)", () => {
    const extGoogle = { ...google, intranet_staff: "google" };
    const extPassword = { provider: "email", providers: ["email"], intranet_staff: "password" };
    const password = [{ method: "password", timestamp: 1 }];

    it("modo Google: entra con Google", () => {
      expect(isStaffClaims({ email: "a@gmail.com", app_metadata: extGoogle, amr: oauth })).toBe(true);
    });
    it("modo Google: con contraseña no entra", () => {
      expect(
        isStaffClaims({ email: "a@gmail.com", app_metadata: { ...extGoogle, providers: ["email", "google"] }, amr: password }),
      ).toBe(false);
    });
    it("modo contraseña: entra con contraseña", () => {
      expect(isStaffClaims({ email: "a@estudio.com", app_metadata: extPassword, amr: password })).toBe(true);
    });
    it("modo contraseña: con Google no entra", () => {
      expect(isStaffClaims({ email: "a@estudio.com", app_metadata: { ...extPassword, providers: ["email", "google"] }, amr: oauth })).toBe(false);
    });
    it("sin amr no entra", () => {
      expect(isStaffClaims({ email: "a@gmail.com", app_metadata: extGoogle })).toBe(false);
      expect(isStaffClaims({ email: "a@estudio.com", app_metadata: extPassword })).toBe(false);
    });
    it("sin la marca, o con un valor raro, es una cuenta de cliente", () => {
      expect(isStaffClaims({ email: "a@estudio.com", app_metadata: { provider: "email" }, amr: password })).toBe(false);
      expect(isStaffClaims({ email: "a@estudio.com", app_metadata: { provider: "email", intranet_staff: true }, amr: password })).toBe(false);
    });
    it("la marca no cambia las reglas del dominio: @qualita.studio con contraseña no entra", () => {
      expect(
        isStaffClaims({ email: "a@qualita.studio", app_metadata: { ...extPassword }, amr: password }),
      ).toBe(false);
    });
  });
  it("claims raras o ausentes no pasan", () => {
    expect(isStaffClaims(null)).toBe(false);
    expect(isStaffClaims(undefined)).toBe(false);
    expect(isStaffClaims({ email: 123, app_metadata: google, amr: oauth })).toBe(false);
    expect(isStaffClaims({ email: "a@qualita.studio", app_metadata: null, amr: oauth })).toBe(false);
    expect(isStaffClaims({ email: "a@qualita.studio", app_metadata: google, amr: [null] })).toBe(false);
  });
});

describe("canAccess", () => {
  const base: Profile = { id: "1", email: null, full_name: null, role: "member", areas: { meta: true }, active: true };
  it("miembro: solo sus áreas", () => {
    expect(canAccess(base, "meta")).toBe(true);
    expect(canAccess(base, "crm")).toBe(false);
  });
  it("admin: todo", () => {
    expect(canAccess({ ...base, role: "admin", areas: null }, "admin")).toBe(true);
  });
  it("inactivo o sin perfil: nada", () => {
    expect(canAccess({ ...base, role: "admin", active: false }, "inicio")).toBe(false);
    expect(canAccess(null, "inicio")).toBe(false);
  });
});

describe("DEFAULT_MEMBER_AREAS / initialsOf", () => {
  it("todas las áreas menos admin", () => {
    expect(DEFAULT_MEMBER_AREAS.admin).toBeUndefined();
    expect(Object.values(DEFAULT_MEMBER_AREAS).every(Boolean)).toBe(true);
    expect(Object.keys(DEFAULT_MEMBER_AREAS)).toHaveLength(6);
  });
  it("iniciales de nombres y mails", () => {
    expect(initialsOf("Ulises Molina")).toBe("UM");
    expect(initialsOf("ulises@qualita.studio")).toBe("UQ");
    expect(initialsOf("  ana  ")).toBe("A");
    expect(initialsOf("")).toBe("");
  });
});
