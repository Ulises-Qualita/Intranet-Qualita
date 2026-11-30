"use client";

import { useState, type ReactNode } from "react";
import { Icon, type IconName } from "@/components/icons";

// Solapas de Cerebros: el cerebro (o el mapa) y la Biblioteca de skills. Cambian en
// pantalla, sin ir al server; ?ver=biblioteca queda en la URL para recargar o compartir.
export function BrainTabs({
  main,
  library,
  count,
  initial,
  children,
}: {
  main: { label: string; icon: IconName };
  library: ReactNode;
  count: number | null;
  initial: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(initial);
  const show = (next: boolean) => {
    setOpen(next);
    window.history.replaceState(null, "", next ? "?ver=biblioteca" : window.location.pathname);
  };
  return (
    <>
      <div className="brain-tabs" role="group" aria-label="Secciones">
        <button type="button" className={open ? "" : "on"} aria-pressed={!open} onClick={() => show(false)}>
          <Icon name={main.icon} size={16} />
          {main.label}
        </button>
        <button type="button" className={open ? "on" : ""} aria-pressed={open} onClick={() => show(true)}>
          <Icon name="graduation" size={16} />
          Biblioteca
          {count !== null && <span>{count}</span>}
        </button>
      </div>
      {/* El cerebro no se desmonta: puede haber una reunión cargándose. */}
      <div className="brain-panel" hidden={open}>
        {children}
      </div>
      {open && library}
    </>
  );
}
