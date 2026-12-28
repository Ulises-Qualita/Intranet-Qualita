// Lo que la intranet recuerda mientras la persona inicia sesión en el servicio: va
// cifrado en una cookie httpOnly que solo viaja al callback. Solo server.
import { seal, unseal } from "../secret-box";
import type { ConnectionKind } from "../esbirros-shared";
import type { OAuthStart } from "./oauth";

export const OAUTH_COOKIE = "esb_oauth";
export const OAUTH_PATH = "/api/esbirrillos/conexiones";
export const OAUTH_CALLBACK = `${OAUTH_PATH}/callback`;
// Media hora: quien no tiene a mano su contraseña tarda en volver.
export const OAUTH_MAX_AGE = 1800;
const PURPOSE = "esbirro-oauth-start";

type Base = {
  state: string;
  userId: string;
  clientId: string;
  slug: string;
  // El esbirro con el que se venía trabajando (?esbirro=).
  from: string | null;
  connectionId: string | null;
  kind: ConnectionKind;
  // La dirección del servidor MCP a la que se va a conectar.
  url: string;
  name: string;
  esbirros: string[];
  redirectUri: string;
  at: number;
};

// wordpress: se fue al panel del sitio (wp-site.ts); el resto, OAuth.
export type PendingOAuth = Base & Omit<OAuthStart, "url">;
export type PendingLogin = PendingOAuth | (Base & { wordpress: true });

export const sealLogin = (p: PendingLogin) => seal(PURPOSE, JSON.stringify(p));

export function openLogin(value: string | undefined, now = Date.now()): PendingLogin | null {
  const text = value ? unseal(PURPOSE, value) : null;
  if (!text) return null;
  try {
    const p = JSON.parse(text) as PendingLogin;
    return now - p.at < OAUTH_MAX_AGE * 1000 ? p : null;
  } catch {
    return null;
  }
}
