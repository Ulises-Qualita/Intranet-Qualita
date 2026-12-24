"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";

// Fila de solapas que se desliza de costado cuando no entra (celular, tablet).
// Al entrar deja a la vista la solapa abierta y marca con data-prev / data-next de
// qué lado hay más: globals.css difumina ese borde, así se nota que sigue.
// `current` es para solapas que no cambian la ruta (las de un modal).
export function ScrollTabs({ className, label, current, children }: { className: string; label: string; current?: string; children: React.ReactNode }) {
  const ref = useRef<HTMLElement>(null);
  const pathname = usePathname();

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const mark = () => {
      el.toggleAttribute("data-prev", el.scrollLeft > 4);
      el.toggleAttribute("data-next", el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
    };
    // scrollLeft y no scrollIntoView, que también mueve la página. Dentro de un modal
    // recién mide cuando se abre: por eso también corre en el primer aviso de tamaño.
    let placed = false;
    const place = () => {
      const on = el.querySelector<HTMLElement>("[aria-current=page], .on");
      if (!placed && el.clientWidth && on) {
        placed = true;
        el.scrollLeft += on.getBoundingClientRect().left - el.getBoundingClientRect().left - (el.clientWidth - on.offsetWidth) / 2;
      }
      mark();
    };
    place();
    el.addEventListener("scroll", mark, { passive: true });
    const size = new ResizeObserver(place);
    size.observe(el);
    return () => {
      el.removeEventListener("scroll", mark);
      size.disconnect();
    };
  }, [pathname, current]);

  return (
    <nav ref={ref} className={className} aria-label={label}>
      {children}
    </nav>
  );
}
