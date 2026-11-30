import type { ReactNode } from "react";

// Todo lo que carga en la intranet usa estos cuatro. Nunca un texto con puntos
// suspensivos ("Guardando…"): el movimiento lo da el spinner (pedido del usuario).

// Anillo que gira. `brand`: con el degradado de marca; si no, del color del texto.
export function Spinner({ size = 14, brand }: { size?: number; brand?: boolean }) {
  return <span className={`q-spin${brand ? " q-grad" : ""}`} style={{ "--s": `${size}px` } as React.CSSProperties} aria-hidden />;
}

// Adentro de un botón (reemplaza a su ícono) o en una línea.
export function Busy({ children, brand }: { children: ReactNode; brand?: boolean }) {
  return (
    <span className="q-busy">
      <Spinner brand={brand} />
      <span>{children}</span>
    </span>
  );
}

const WIDTHS = [92, 74, 86, 58];

// Líneas con brillo, donde va a aparecer el contenido.
export function Skeleton({ rows }: { rows: number }) {
  return (
    <span className="q-skel" aria-hidden>
      {Array.from({ length: rows }, (_, i) => (
        <span key={i} className="skel" style={{ width: `${WIDTHS[i % WIDTHS.length]}%` }} />
      ))}
    </span>
  );
}

// Un bloque que todavía se está leyendo.
export function Loading({ children, rows = 0 }: { children: ReactNode; rows?: number }) {
  return (
    <div className="q-loading" role="status">
      <Busy brand>{children}</Busy>
      {rows > 0 && <Skeleton rows={rows} />}
    </div>
  );
}

// Un proceso largo: qué está haciendo y cuánto puede tardar.
export function Working({ title, children }: { title: ReactNode; children: ReactNode }) {
  return (
    <div className="q-working" role="status">
      <Spinner size={30} brand />
      <div>
        <b>{title}</b>
        <small>{children}</small>
      </div>
    </div>
  );
}
