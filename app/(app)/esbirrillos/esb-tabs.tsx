"use client";

import { usePathname } from "next/navigation";
import { NavLink } from "@/components/nav-link";
import { ScrollTabs } from "@/components/scroll-tabs";

const TABS = [
  { href: "/esbirrillos", label: "Esbirros" },
  { href: "/esbirrillos/conexiones", label: "Conexiones" },
];

export function EsbTabs() {
  const pathname = usePathname();
  return (
    <div className="client-tabbar">
      <ScrollTabs className="client-tabs" label="Secciones de Esbirrillos">
        {TABS.map((t) => {
          const on = pathname === t.href;
          return (
            <NavLink key={t.href} href={t.href} className={`client-tab${on ? " on" : ""}`} aria-current={on ? "page" : undefined}>
              {t.label}
            </NavLink>
          );
        })}
      </ScrollTabs>
    </div>
  );
}
