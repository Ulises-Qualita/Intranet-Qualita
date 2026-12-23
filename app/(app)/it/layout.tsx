import { Topbar } from "@/components/topbar";
import { ItTabs } from "./it-tabs";

// IT en solapas, como Administración: el encabezado y la barra son de este layout
// y las páginas no dibujan Topbar. La ve todo el equipo; cada página vuelve a
// validar el perfil, esto solo arma la navegación.
export default function ItLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="client-shell">
      <div className="client-head">
        <Topbar crumb="Qualita" title="IT" />
        <ItTabs />
      </div>
      <div className="client-content">{children}</div>
    </div>
  );
}
