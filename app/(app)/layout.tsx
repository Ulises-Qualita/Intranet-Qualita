import Image from "next/image";
import { redirect } from "next/navigation";
import { signOut } from "@/app/auth/actions";
import { AgentChat } from "@/components/agent/agent-chat";
import { AgentProvider } from "@/components/agent/agent-store";
import { PresenceProvider } from "@/components/presence";
import { Sidebar } from "@/components/sidebar";
import { agentOptions } from "@/lib/agent/suggestions";
import { AREAS, canAccess, type AreaKey } from "@/lib/auth-shared";
import { getSession } from "@/lib/auth";
import { getClients, getInternalClient } from "@/lib/data";
import { featureEnabled } from "@/lib/features";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  // proxy.ts ya redirige sin sesión; esto es la segunda barrera.
  const session = await getSession();
  if (!session) redirect("/login");

  const { user, profile } = session;

  if (!profile?.active) {
    return (
      <main className="login">
        <div className="login-card">
          <Image className="login-logo" src="/Logo-nuevo.png" alt="Qualita" width={145} height={38} unoptimized priority />
          <h1>Cuenta sin acceso</h1>
          <p className="sub">
            {user.email} todavía no está habilitada en la intranet. Pedile a un administrador que te dé acceso.
          </p>
          <form action={signOut}>
            <button type="submit" className="logout-link">
              Salir e ingresar con otra cuenta
            </button>
          </form>
        </div>
      </main>
    );
  }

  const access = Object.fromEntries(AREAS.map(([k]) => [k, canAccess(profile, k)])) as Record<AreaKey, boolean>;
  const [clients, studio, forum] = await Promise.all([
    access.clientes ? getClients() : [],
    access.clientes ? getInternalClient() : null,
    featureEnabled("forum"),
  ]);

  return (
    // El provider guarda la conversación del agente: al estar en el layout,
    // sobrevive a cerrar la burbuja y a navegar entre la burbuja y /agente.
    <AgentProvider>
      {/* Presencia en el layout: cualquier pantalla abierta cuenta como en línea. */}
      <PresenceProvider userId={user.id}>
        <div className="shell">
          <Sidebar user={user} access={access} clients={clients} studio={studio} hidden={forum ? [] : ["/foro"]} isAdmin={profile.role === "admin"} />
          <div className="main">{children}</div>
          {/* El agente solo consulta áreas habilitadas; sin ninguna no tendría nada
              que responder, así que directamente no aparece. */}
          {Object.values(access).some(Boolean) && (
            <AgentChat userName={user.name} options={agentOptions(clients, access)} />
          )}
        </div>
      </PresenceProvider>
    </AgentProvider>
  );
}
