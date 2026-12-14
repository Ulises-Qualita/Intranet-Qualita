"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { openPicker } from "@/components/custom-range";
import { Icon } from "@/components/icons";
import { Spinner } from "@/components/loader";
import { todayISO } from "@/lib/format";

// Ícono del embudo del KPI "Leads generados" de Inicio: abre un calendario para
// elegir desde y hasta (pedido 2026-12-14). El rango va a la URL de Inicio como
// ?desde=&hasta=; "Últimos N días" vuelve al valor por defecto.
export function LeadsRange({
  since,
  until,
  custom,
  defaultDays,
}: {
  since: string;
  until: string;
  custom: boolean;
  defaultDays: number;
}) {
  const router = useRouter();
  const ref = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState(since);
  const [to, setTo] = useState(until);
  const [pending, startTransition] = useTransition();
  const today = todayISO();

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    const onClick = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onClick);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onClick);
    };
  }, [open]);

  function toggle() {
    if (!open) {
      setFrom(since);
      setTo(until);
    }
    setOpen((v) => !v);
  }

  function go(href: string) {
    setOpen(false);
    startTransition(() => router.push(href, { scroll: false }));
  }

  function apply(e: React.FormEvent) {
    e.preventDefault();
    if (!from || !to) return;
    const [a, b] = from <= to ? [from, to] : [to, from];
    go(`/?desde=${a}&hasta=${b}`);
  }

  return (
    <div className="kpi-range" ref={ref}>
      <button
        type="button"
        className={`ico kpi-range-btn${custom ? " on" : ""}`}
        aria-expanded={open}
        aria-label="Filtrar los leads por fecha"
        title="Filtrar por fecha"
        onClick={toggle}
      >
        {pending ? <Spinner /> : <Icon name="funnel" />}
      </button>

      {open && (
        <form className="range-pop kpi-range-pop" onSubmit={apply} aria-label="Elegir período de los leads">
          <label>
            Desde
            <input type="date" value={from} max={to || today} onChange={(e) => setFrom(e.target.value)} onClick={openPicker} required />
          </label>
          <label>
            Hasta
            <input type="date" value={to} min={from} max={today} onChange={(e) => setTo(e.target.value)} onClick={openPicker} required />
          </label>
          <button type="submit" className="connect-btn">
            Aplicar
          </button>
          {custom && (
            <button type="button" className="kpi-range-reset" onClick={() => go("/")}>
              Volver a los últimos {defaultDays} días
            </button>
          )}
        </form>
      )}
    </div>
  );
}
