// Quién puede usar un esbirro sobre un cliente. Solo server.
//
// Esbirrillos lo ve todo el equipo (perfil activo, sin área propia), pero cada
// uno solo trabaja sobre los clientes que ve: getClients lee con su sesión y la
// RLS deja los asignados (un admin, todos), más el panel interno de Qualita, que
// lo ve todo el equipo. Todo lo que después usa service_role
// (memoria, conexiones, acciones) pasa antes por acá.
import { BRAIN_AREAS } from "../brains";
import { getSession, type Session } from "../auth";
import { getClientsWithStudio, type Client } from "../data";
import { featureEnabled } from "../features";

export const isEsbirro = (key: unknown): key is string => typeof key === "string" && BRAIN_AREAS.some((a) => a.key === key);

export async function esbirroSession(): Promise<Session | null> {
  const session = await getSession();
  return session?.profile?.active ? session : null;
}

export async function visibleClient(clientId: unknown): Promise<Client | null> {
  if (typeof clientId !== "string" || !/^[0-9a-f-]{36}$/i.test(clientId)) return null;
  return (await getClientsWithStudio().catch(() => [])).find((c) => c.id === clientId) ?? null;
}

// Con el cartel "en desarrollo" prendido (Administración → Funciones en prueba)
// los esbirros no atienden: ni chat, ni memoria, ni aprobaciones, ni conexiones nuevas.
// Los administradores no quedan pausados: los prueban mientras el resto ve el cartel.
export async function esbirrosPaused() {
  const [wip, session] = await Promise.all([featureEnabled("esbirrosWip"), esbirroSession()]);
  return wip && session?.profile?.role !== "admin";
}
export const PAUSED = "Los esbirrillos están en desarrollo: por ahora solo los pueden usar los administradores.";

// Sesión + cliente válidos, o null (también con los esbirros pausados). Para las
// conexiones, que son del cliente y no de un esbirro.
export async function clientScope(clientId: unknown) {
  const session = await esbirroSession();
  if (!session || (await esbirrosPaused())) return null;
  const client = await visibleClient(clientId);
  return client ? { session, client } : null;
}

// Sesión + esbirro + cliente válidos, o null (también con los esbirros pausados).
export async function esbirroScope(esbirro: unknown, clientId: unknown) {
  const session = await esbirroSession();
  if (!session || !isEsbirro(esbirro) || (await esbirrosPaused())) return null;
  const client = await visibleClient(clientId);
  return client ? { session, esbirro, client } : null;
}
