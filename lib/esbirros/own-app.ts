// Servicios que no dejan registrar la intranet sola (Slack): se crea una app a mano en su
// portal, una sola vez, y sus claves van en variables de entorno. Solo server.
import type { ConnectionKind } from "../esbirros-shared";

export type OwnApp = { clientId: string; clientSecret: string; scope: string };

// Los mismos permisos que docs/slack-app-manifest.json. Sin mensajes directos.
const SLACK_SCOPES = [
  "search:read.public",
  "search:read.private",
  "search:read.files",
  "search:read.users",
  "channels:read",
  "channels:history",
  "groups:read",
  "groups:history",
  "files:read",
  "users:read",
  "canvases:read",
  "canvases:write",
  "chat:write",
];

export function ownApp(kind: ConnectionKind): OwnApp | null {
  if (kind !== "slack") return null;
  const clientId = process.env.SLACK_CLIENT_ID?.trim();
  const clientSecret = process.env.SLACK_CLIENT_SECRET?.trim();
  return clientId && clientSecret ? { clientId, clientSecret, scope: SLACK_SCOPES.join(",") } : null;
}
