"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";

// Fila de solapas que se desliza de costado cuando no entra (celular, tablet).
// Al entrar deja a la vista la solapa abierta y marca con data-prev / data-next de
// qué lado hay más: globals.css difumina ese borde, así se nota que sigue.
export function ScrollTabs({ className, label, children }: { className: string; label: string; children: React.ReactNode }) {
  const ref = useRef<HTMLElement>(null);
  const pathname = usePathname();

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const mark = () => {
      el.toggleAttribute("data-prev", el.scrollLeft > 4);
      el.toggleAttribute("data-next", el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
    };
    const on = el.querySelector<HTMLElement>("[aria-current=page], .on");
    // scrollLeft y no scrollIntoView, que también mueve la página.
    if (on) el.scrollLeft += on.getBoundingClientRect().left - el.getBoundingClientRect().left - (el.clientWidth - on.offsetWidth) / 2;
    mark();
    el.addEventListener("scroll", mark, { passive: true });
    const size = new ResizeObserver(mark);
    size.observe(el);
    return () => {
      el.removeEventListener("scroll", mark);
      size.disconnect();
    };
  }, [pathname]);

  return (
    <nav ref={ref} className={className} aria-label={label}>
      {children}
    </nav>
  );
}
