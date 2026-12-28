// Lo que la intranet recuerda mientras la persona inicia sesión en el servicio: va
// cifrado en una cookie httpOnly que solo viaja al callback. Solo server.
import { seal, unseal } from "../secret-box";
import type { ConnectionKind } from "../esbirros-shared";
import type { OAuthStart } from "./oauth";

export const OAUTH_COOKIE = "esb_oauth";
export const OAUTH_PATH = "/api/esbirrillos/conexiones";
export const OAUTH_CALLBACK = `${OAUTH_PATH}/callback`;
export const OAUTH_MAX_AGE = 600;
const PURPOSE = "esbirro-oauth-start";

export type PendingLogin = Omit<OAuthStart, "url"> & {
  userId: string;
  clientId: string;
  slug: string;
  // El esbirro con el que se venía trabajando (?esbirro=).
  from: string | null;
  connectionId: string | null;
  kind: ConnectionKind;
  name: string;
  esbirros: string[];
  redirectUri: string;
  at: number;
};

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
