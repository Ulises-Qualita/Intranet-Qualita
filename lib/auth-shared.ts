// Utilidades de auth sin dependencias de server, usables desde proxy.ts y el cliente.

export const ALLOWED_DOMAIN = "qualita.studio";

export const isQualitaEmail = (email?: string | null) =>
  !!email && email.toLowerCase().endsWith(`@${ALLOWED_DOMAIN}`);

// Miembro del equipo sin mail @qualita.studio: lo da de alta un admin en
// Administración, que le pone esta clave en app_metadata (solo la escribe
// service_role; el usuario no la puede tocar) con el modo con que ingresa.
export const EXTERNAL_STAFF_KEY = "intranet_staff";
export type StaffLogin = "google" | "password";

export const externalStaffLogin = (app: Record<string, unknown> | null | undefined): StaffLogin | null => {
  const value = app?.[EXTERNAL_STAFF_KEY];
  return value === "google" || value === "password" ? value : null;
};

// Claims del JWT que importan para saber si la sesión es del equipo.
export type AuthClaims = {
  email?: unknown;
  app_metadata?: ({ provider?: unknown; providers?: unknown } & Record<string, unknown>) | null;
  amr?: unknown;
};

const amrMethods = (amr: unknown): string[] | null =>
  Array.isArray(amr) && amr.length
    ? amr.map((m) => (typeof m === "string" ? m : ((m as { method?: string } | null)?.method ?? "")))
    : null;

// Sesión del equipo, una de dos:
// - mail @qualita.studio **y** cuenta de Google, con la sesión abierta por Google.
//   El mail solo no alcanza: Auth admite registrarse con mail y contraseña (las
//   cuentas de clientes), y un registro suelto con un mail @qualita.studio no debe
//   entrar como equipo.
// - miembro externo (EXTERNAL_STAFF_KEY en app_metadata), con la sesión abierta
//   exactamente por el modo que le dio el admin: Google, o mail y contraseña.
// app_metadata y amr los pone Auth; el usuario no los puede cambiar (user_metadata, sí).
export function isStaffClaims(claims: AuthClaims | null | undefined): boolean {
  if (!claims) return false;
  const app = claims.app_metadata ?? {};
  const providers = Array.isArray(app.providers) ? app.providers : [app.provider];
  const methods = amrMethods(claims.amr);

  if (isQualitaEmail(typeof claims.email === "string" ? claims.email : null)) {
    if (!providers.includes("google")) return false;
    // Cómo se abrió esta sesión: OAuth (Google). Una sesión con contraseña de una
    // cuenta que además tenga Google no pasa. Sin amr (no debería pasar) queda el
    // chequeo del proveedor.
    return !methods || methods.includes("oauth");
  }

  // Externos: sin amr no se sabe cómo entró, y no se acepta.
  const login = externalStaffLogin(app);
  if (!login || !methods) return false;
  if (login === "google") return providers.includes("google") && methods.includes("oauth");
  return methods.includes("password");
}

// Claves de intranet_profiles.areas
export const AREAS = [
  ["inicio", "Inicio"],
  ["equipo", "Equipo"],
  ["clientes", "Clientes"],
  ["meta", "META"],
  ["crm", "CRM"],
  ["tareas", "Tareas"],
  ["admin", "Admin"],
] as const;

export type AreaKey = (typeof AREAS)[number][0];

// Áreas con las que arranca un miembro nuevo del equipo: todas menos admin.
// Mantener igual que handle_new_user_intranet (docs/sql/2026-10-16-areas-por-defecto.sql).
export const DEFAULT_MEMBER_AREAS = Object.fromEntries(
  AREAS.filter(([k]) => k !== "admin").map(([k]) => [k, true]),
) as Partial<Record<AreaKey, boolean>>;
export type Role = "admin" | "member";

export type Profile = {
  id: string;
  email: string | null;
  full_name: string | null;
  role: Role;
  areas: Partial<Record<AreaKey, boolean>> | null;
  active: boolean;
};

export const canAccess = (profile: Profile | null, area: AreaKey) =>
  !!profile && profile.active && (profile.role === "admin" || profile.areas?.[area] === true);

export const initialsOf = (name: string) =>
  name
    .split(/[\s@.]+/)
    .filter(Boolean)
    .map((x) => x[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
