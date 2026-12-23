"use client";

import { usePathname } from "next/navigation";
import { NavLink } from "@/components/nav-link";
import { ScrollTabs } from "@/components/scroll-tabs";

const TABS = [
  { href: "/it", label: "Plan de acción" },
  { href: "/it/n8n", label: "Monitor n8n" },
];

export function ItTabs() {
  const pathname = usePathname();
  return (
    <div className="client-tabbar">
      <ScrollTabs className="client-tabs" label="Secciones de IT">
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
