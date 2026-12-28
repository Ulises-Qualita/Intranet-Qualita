"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { NavLink } from "@/components/nav-link";
import { ScrollTabs } from "@/components/scroll-tabs";

const TABS = [
  { href: "/esbirrillos", label: "Esbirros" },
  { href: "/esbirrillos/conexiones", label: "Conexiones" },
];

export function EsbTabs() {
  const pathname = usePathname();
  // El cliente y el esbirro con los que se trabaja viajan en las dos solapas.
  const params = useSearchParams();
  const keep = new URLSearchParams();
  for (const k of ["cliente", "esbirro"]) {
    const v = params.get(k);
    if (v) keep.set(k, v);
  }
  const query = keep.size ? `?${keep}` : "";
  return (
    <div className="client-tabbar">
      <ScrollTabs className="client-tabs" label="Secciones de Esbirrillos">
        {TABS.map((t) => {
          const on = pathname === t.href;
          return (
            <NavLink key={t.href} href={`${t.href}${query}`} className={`client-tab${on ? " on" : ""}`} aria-current={on ? "page" : undefined}>
              {t.label}
            </NavLink>
          );
        })}
      </ScrollTabs>
    </div>
  );
}
