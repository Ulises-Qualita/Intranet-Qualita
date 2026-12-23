"use client";

import Image from "next/image";
import { usePathname } from "next/navigation";
import { signOut } from "@/app/auth/actions";
import type { AreaKey } from "@/lib/auth-shared";
import type { SessionUser } from "@/lib/auth";
import type { Client } from "@/lib/data";
import { ClientAvatar } from "./client-avatar";
import { Icon, type IconName } from "./icons";
import { NavDrawerCloser } from "./mobile-nav";
import { NavLink } from "./nav-link";
import { UserAvatar } from "./user-avatar";

// area null = no pertenece a un área: el agente consulta las que el usuario
// tenga, así que aparece con cualquiera habilitada.
// adminOnly = solo el rol admin (el área "admin" no alcanza).
const STUDIO_NAV: { href: string; label: string; icon: IconName; area: AreaKey | null; adminOnly?: boolean }[] = [
  { href: "/", label: "Inicio", icon: "home", area: "inicio" },
  { href: "/clientes", label: "Clientes", icon: "briefcase", area: "clientes" },
  // Desarrollo de la intranet: plan de acción y monitor n8n.
  { href: "/it", label: "IT", icon: "bolt", area: null, adminOnly: true },
  { href: "/equipo", label: "Equipo", icon: "team", area: "equipo" },
  // Las reuniones con clientes de quien entra, de su propio calendario.
  { href: "/reuniones", label: "Reuniones", icon: "calendar", area: null },
  // Agentes por área con el criterio de los Cerebros. Por ahora solo la interfaz.
  { href: "/esbirrillos", label: "Esbirrillos", icon: "robot", area: null },
  { href: "/agente", label: "Agente", icon: "sparkles", area: null },
  { href: "/foro", label: "Foro", icon: "chat", area: null },
  { href: "/admin", label: "Administración", icon: "settings", area: "admin" },
];

// El cliente de demostración no se difumina con el ojito de "Clientes".
const isDemo = (c: Client) => c.name.trim().toLowerCase() === "cliente x";

// El estado vive en la clase "hide-clients" de <html> (y en localStorage): el
// script del tema la aplica antes del primer paint y el ícono lo elige el CSS.
function toggleHidden() {
  const on = document.documentElement.classList.toggle("hide-clients");
  try {
    localStorage.setItem("hide-clients", on ? "1" : "0");
  } catch {}
}

// Las solapas de cada cliente no van acá: están arriba del contenido
// (app/(app)/clientes/[id]/layout.tsx).
export function Sidebar({
  user,
  access,
  clients,
  studio = null,
  hidden = [],
  isAdmin = false,
}: {
  user: SessionUser;
  access: Record<AreaKey, boolean>;
  clients: Client[];
  // El panel interno de Qualita (un "cliente" que es el estudio): va en la zona
  // Qualita, debajo de Inicio, y no en la lista de clientes.
  studio?: Client | null;
  // Items apagados en Administración → Funciones en prueba (p. ej. "/foro").
  hidden?: string[];
  isAdmin?: boolean;
}) {
  const pathname = usePathname();

  return (
    <>
    <aside className="sidebar">
      {/* Solo esta parte scrollea: el pie con el usuario queda siempre a la vista. */}
      <div className="side-scroll">
        <div className="brand">
          {/* Ambos logos se renderizan y el CSS muestra el del tema activo (sin flash al hidratar). */}
          <Image className="logo logo-light" src="/Logo-nuevo.png" alt="Qualita" width={130} height={34} unoptimized priority />
          <Image className="logo logo-dark" src="/Logo-Nuevo-Blanco.png" alt="Qualita" width={130} height={34} unoptimized priority />
          <div className="brand-tag">INTRANET</div>
        </div>

        <div className="nav-title">Qualita</div>
        {STUDIO_NAV.filter(
          // Con el panel interno de Qualita a la vista, el equipo está en su solapa Equipo.
          (item) =>
            !hidden.includes(item.href) &&
            (!item.adminOnly || isAdmin) &&
            !(item.href === "/equipo" && studio) &&
            (item.area ? access[item.area] : Object.values(access).some(Boolean)),
        ).flatMap((item) => [
          // Las que tienen solapas con ruta propia (/admin/cuentas…) siguen marcadas en todas.
          <NavLink
            key={item.href}
            href={item.href}
            className={`nav-btn${pathname === item.href || (["/admin", "/esbirrillos", "/it"].includes(item.href) && pathname.startsWith(`${item.href}/`)) ? " active" : ""}`}
          >
            <Icon name={item.icon} />
            {item.label}
          </NavLink>,
          ...(item.href === "/" && studio
            ? [
                <NavLink
                  key="studio"
                  href={`/clientes/${studio.slug}`}
                  className={`nav-btn${pathname === `/clientes/${studio.slug}` || pathname.startsWith(`/clientes/${studio.slug}/`) ? " active" : ""}`}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element -- isotipo de la intranet (o el logo subido). */}
                  <img className="nav-logo" src={studio.logoUrl ?? "/qualita-isotipo.png"} alt="" />
                  {studio.name}
                </NavLink>,
              ]
            : []),
        ])}

        {access.clientes && (
          <>
            <div className="nav-title-row">
              <div className="nav-title">Clientes</div>
              {/* Difumina nombres y logos (p. ej. al compartir pantalla); el demo queda a la vista. */}
              <button
                type="button"
                className="nav-eye"
                onClick={toggleHidden}
                title="Ocultar o mostrar los clientes"
                aria-label="Ocultar o mostrar los clientes"
              >
                <Icon name="eye" className="eye-open" />
                <Icon name="eye-off" className="eye-closed" />
              </button>
            </div>
            {clients.length === 0 && <div className="nav-empty">Sin clientes cargados</div>}
            {clients.map((c) => {
              const base = `/clientes/${c.slug}`;
              const selected = pathname === base || pathname.startsWith(`${base}/`);
              return (
                <NavLink
                  key={c.id}
                  href={base}
                  className={`client-btn${selected ? " sel" : ""}${isDemo(c) ? " demo" : ""}`}
                  // Difuminado no se entra (el CSS corta el mouse; esto, el teclado).
                  onClick={(e) => {
                    if (!isDemo(c) && document.documentElement.classList.contains("hide-clients")) e.preventDefault();
                  }}
                  aria-current={selected ? "page" : undefined}
                >
                  <ClientAvatar client={c} />
                  <span className="cn">{c.name}</span>
                </NavLink>
              );
            })}
          </>
        )}
      </div>

      <div className="side-bottom">
        <div className="side-foot">
          <UserAvatar className="fav" name={user.name} avatarUrl={user.avatarUrl} />
          <div className="who">
            <b>{user.name}</b>
            <span>{user.email}</span>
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
