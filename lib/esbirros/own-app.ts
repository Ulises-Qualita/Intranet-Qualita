// Servicios que no dejan registrar la intranet sola (Slack, Canva): se crea una app a mano en su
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

// Lo que piden sus herramientas para buscar, crear, editar, comentar y usar el kit de marca.
const CANVA_SCOPES = [
  "profile:read",
  "design:meta:read",
  "design:content:read",
  "design:content:write",
  "folder:read",
  "folder:write",
  "asset:read",
  "asset:write",
  "comment:read",
  "comment:write",
  "brandkit:read",
  "brandtemplate:meta:read",
  "brandtemplate:content:read",
];

const APPS: Partial<Record<ConnectionKind, () => { id?: string; secret?: string; scope: string }>> = {
  slack: () => ({ id: process.env.SLACK_CLIENT_ID, secret: process.env.SLACK_CLIENT_SECRET, scope: SLACK_SCOPES.join(",") }),
  canva: () => ({ id: process.env.CANVA_CLIENT_ID, secret: process.env.CANVA_CLIENT_SECRET, scope: CANVA_SCOPES.join(" ") }),
};

export function ownApp(kind: ConnectionKind): OwnApp | null {
  const app = APPS[kind]?.();
  const clientId = app?.id?.trim();
  const clientSecret = app?.secret?.trim();
  return app && clientId && clientSecret ? { clientId, clientSecret, scope: app.scope } : null;
}
