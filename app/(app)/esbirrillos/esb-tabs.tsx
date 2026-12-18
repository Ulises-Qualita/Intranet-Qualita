"use client";

import { usePathname } from "next/navigation";
import { NavLink } from "@/components/nav-link";

const TABS = [
  { href: "/esbirrillos", label: "Esbirros" },
  { href: "/esbirrillos/conexiones", label: "Conexiones" },
];

export function EsbTabs() {
  const pathname = usePathname();
  return (
    <div className="client-tabbar">
      <nav className="client-tabs" aria-label="Secciones de Esbirrillos">
        {TABS.map((t) => {
          const on = pathname === t.href;
          return (
            <NavLink key={t.href} href={t.href} className={`client-tab${on ? " on" : ""}`} aria-current={on ? "page" : undefined}>
              {t.label}
            </NavLink>
          );
        })}
      </nav>
    </div>
  );
}
