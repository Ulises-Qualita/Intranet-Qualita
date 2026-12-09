// Utilidades de auth sin dependencias de server, usables desde proxy.ts y el cliente.

export const ALLOWED_DOMAIN = "qualita.studio";

export const isQualitaEmail = (email?: string | null) =>
  !!email && email.toLowerCase().endsWith(`@${ALLOWED_DOMAIN}`);

// Claims del JWT que importan para saber si la sesión es del equipo.
export type AuthClaims = {
  email?: unknown;
  app_metadata?: { provider?: unknown; providers?: unknown } | null;
  amr?: unknown;
};

// Sesión del equipo = mail @qualita.studio **y** cuenta de Google, con la sesión
// abierta por Google. El mail solo no alcanza: Auth admite registrarse con mail y
// contraseña (las cuentas de clientes), y un registro suelto con un mail
// @qualita.studio no debe entrar como equipo. app_metadata y amr los pone Auth;
// el usuario no los puede cambiar (user_metadata, sí).
export function isStaffClaims(claims: AuthClaims | null | undefined): boolean {
  if (!claims || !isQualitaEmail(typeof claims.email === "string" ? claims.email : null)) return false;
  const app = claims.app_metadata ?? {};
  const providers = Array.isArray(app.providers) ? app.providers : [app.provider];
  if (!providers.includes("google")) return false;
  // Cómo se abrió esta sesión: OAuth (Google). Una sesión con contraseña de una
  // cuenta que además tenga Google no pasa. Sin amr (no debería pasar) queda el
  // chequeo del proveedor.
  if (!Array.isArray(claims.amr) || claims.amr.length === 0) return true;
  return claims.amr.some((m) => (typeof m === "string" ? m : (m as { method?: string } | null)?.method) === "oauth");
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
