import { Topbar } from "@/components/topbar";
import { getAdminSession } from "@/lib/auth";
import { ItTabs } from "./it-tabs";

// IT en solapas, como Administración: el encabezado y la barra son de este layout
// y las páginas no dibujan Topbar. Cada página vuelve a validar el acceso (solo
// administradores); esto solo arma la navegación.
export default async function ItLayout({ children }: { children: React.ReactNode }) {
  const session = await getAdminSession();
  return (
    <div className="client-shell">
      <div className="client-head">
        <Topbar crumb="Qualita" title="IT" />
        {session && <ItTabs />}
      </div>
      <div className="client-content">{children}</div>
    </div>
  );
}
