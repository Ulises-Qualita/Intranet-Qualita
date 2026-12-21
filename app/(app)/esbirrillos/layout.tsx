import { Icon } from "@/components/icons";
import { Topbar } from "@/components/topbar";
import { esbirrosPaused } from "@/lib/esbirros/access";
import { EsbTabs } from "./esb-tabs";

// Esbirrillos en dos solapas (pedido 2026-12-18): los esbirros (chat) y sus
// Conexiones. Como Administración, el encabezado y la barra son de este layout;
// las páginas no dibujan Topbar.
//
// Cartel "en desarrollo": lo prende un admin en Administración → Funciones en
// prueba (`esbirrosWip`). Tapa las dos solapas: el contenido queda atenuado e
// `inert`, y las rutas de /api/esbirrillos tampoco atienden (lib/esbirros/access.ts).
// A los administradores no se les muestra: los usan para probarlos.
export default async function EsbirrillosLayout({ children }: { children: React.ReactNode }) {
  const wip = await esbirrosPaused();
  return (
    <div className="client-shell">
      <div className="client-head">
        <Topbar crumb="Qualita" title="Esbirrillos" />
        <EsbTabs />
      </div>
      <div className="client-content">
        {wip ? (
          <div className="esb-wip-area">
            <div className="esb-wip-under" inert aria-hidden="true">
              {children}
            </div>
            <div className="esb-wip" role="dialog" aria-modal="false" aria-labelledby="esb-wip-title">
              <div className="esb-wip-card">
                <span className="esb-wip-ico">
                  <Icon name="robot" size={28} />
                </span>
                <h2 id="esb-wip-title">Los esbirrillos todavía están en desarrollo</h2>
                <p>Pronto vas a poder pedirle tareas a un especialista de cada área, con el criterio de su cerebro.</p>
              </div>
            </div>
          </div>
        ) : (
          children
        )}
      </div>
    </div>
  );
}
