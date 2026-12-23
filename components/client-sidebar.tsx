"use client";

import { usePathname } from "next/navigation";
import { useState } from "react";
import type { ClientNavTab } from "@/lib/client-zone";
import { signOut } from "@/app/auth/actions";
import type { Client } from "@/lib/data";
import { ClientAvatar } from "./client-avatar";
import { Icon, type IconName } from "./icons";
import { NavDrawerCloser } from "./mobile-nav";
import { NavLink } from "./nav-link";

const TAB_ICONS: Record<string, IconName> = {
  "Vista general": "home",
  META: "bolt",
  CRM: "funnel",
  "Tiempos de respuesta": "clock",
  "Ciclo de venta": "target",
  Conversaciones: "chat",
  SEO: "search",
  WEB: "eye",
  Calendario: "media",
  Reuniones: "calendar",
  Repositorio: "folder",
  Equipo: "team",
  Automatización: "users",
};

// Sidebar de la cuenta de un cliente (/mi-empresa): su empresa y sus pestañas,
// sin nada del estudio. Las pestañas llegan armadas del layout (clientTabs).
export function ClientSidebar({
  client,
  email,
  tabs,
}: {
  client: Pick<Client, "name" | "initials" | "logoUrl" | "sector">;
  email: string;
  tabs: ClientNavTab[];
}) {
  const pathname = usePathname();

  return (
    <>
    <aside className="sidebar">
      <div className="side-scroll">
        {/* Sin el logo de Qualita: acá la marca que se ve es la del cliente. */}
        <div className="client-zone-head">
          <ClientAvatar client={client} />
          <div>
            <b>{client.name}</b>
            {client.sector && <span>{client.sector}</span>}
          </div>
        </div>

        {tabs.map((t) =>
          t.children ? (
            <NavGroup key={t.href} tab={t} pathname={pathname} />
          ) : (
            <NavLink key={t.href} href={t.href} className={`nav-btn${pathname === t.href ? " active" : ""}`}>
              <Icon name={TAB_ICONS[t.label] ?? "media"} />
              {t.label}
            </NavLink>
          ),
        )}
      </div>

      <div className="side-bottom">
        <div className="side-foot">
          <div className="who">
            <b>Tu cuenta</b>
            <span>{email}</span>
          </div>
          <form action={signOut} className="logout-form">
            <button type="submit" className="logout" title="Salir" aria-label="Salir">
              <Icon name="logout" size={17} strokeWidth={1.9} />
            </button>
          </form>
        </div>
      </div>
    </aside>
    {/* Fuera del <aside>: con el transform del cajón, un fixed adentro quedaría atado a él. */}
    <NavDrawerCloser />
    </>
  );
}

// Una solapa con hijas (CRM → Tiempos de respuesta, Ciclo de venta,
// Conversaciones): el link lleva a la solapa y la flecha despliega las hijas.
// Arranca abierta si se está en alguna de ellas.
function NavGroup({ tab, pathname }: { tab: ClientNavTab; pathname: string }) {
  const children = tab.children ?? [];
  const inside = children.some((c) => pathname === c.href);
  const [open, setOpen] = useState(inside);
  const shown = open || inside;
  return (
    <div className={`nav-group${shown ? " open" : ""}`}>
      <div className="nav-group-row">
        <NavLink href={tab.href} className={`nav-btn${pathname === tab.href ? " active" : ""}`}>
          <Icon name={TAB_ICONS[tab.label] ?? "media"} />
          {tab.label}
        </NavLink>
        <button
          type="button"
          className="nav-group-toggle"
          aria-expanded={shown}
          aria-label={shown ? `Cerrar ${tab.label}` : `Ver más de ${tab.label}`}
          onClick={() => setOpen(!shown)}
        >
          <Icon name="chevron" size={15} strokeWidth={2} />
        </button>
      </div>
      {shown && (
        <div className="nav-group-items">
          {children.map((c) => (
            <NavLink key={c.href} href={c.href} className={`nav-btn nav-sub-btn${pathname === c.href ? " active" : ""}`}>
              <Icon name={TAB_ICONS[c.label] ?? "media"} size={16} />
              {c.label}
            </NavLink>
          ))}
        </div>
      )}
    </div>
  );
}
