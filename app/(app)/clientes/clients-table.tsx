"use client";

import { Fragment, type ReactNode, useDeferredValue, useState } from "react";
import { Icon } from "@/components/icons";
import { EmptyState } from "@/components/ui";
import { CLIENT_STATUSES, type ClientStatus } from "@/lib/client-status";

type Row = { id: string; status: ClientStatus; search: string; row: ReactNode };

// Sin tildes ni mayúsculas: "Pañalera" se encuentra escribiendo "panalera".
const fold = (text: string) =>
  text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();

// Tabla de clientes con filtro por estado y buscador (nombre, rubro, dominio o
// alguien del equipo). Las filas las arma el server (page.tsx); acá solo se
// eligen cuáles se ven.
export function ClientsTable({ rows }: { rows: Row[] }) {
  const [filter, setFilter] = useState<ClientStatus | "all">("all");
  const [query, setQuery] = useState("");
  const q = fold(useDeferredValue(query).trim());

  const filters = [{ value: "all" as const, label: "Todos" }, ...CLIENT_STATUSES];
  const count = (value: ClientStatus | "all") => (value === "all" ? rows.length : rows.filter((r) => r.status === value).length);
  const shown = rows.filter((r) => (filter === "all" || r.status === filter) && (!q || fold(r.search).includes(q)));

  return (
    <>
      <div className="acc-toolbar">
        <div className="rec-filters acc-filters" role="tablist" aria-label="Filtrar clientes por estado">
          {filters.map((f) => (
            <button
              key={f.value}
              type="button"
              role="tab"
              aria-selected={filter === f.value}
              className={`chip${filter === f.value ? " on" : ""}`}
              onClick={() => setFilter(f.value)}
            >
              {f.label}
              <span>{count(f.value)}</span>
            </button>
          ))}
        </div>
        <label className="dv-search">
          <Icon name="search" size={15} />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar cliente o persona"
            aria-label="Buscar cliente o persona"
          />
        </label>
      </div>

      {shown.length ? (
        <div className="table-wrap">
          <table className="ctable stacked roomy cl-table">
            <thead>
              <tr>
                <th>Cliente</th>
                <th>Estado</th>
                <th>Equipo</th>
                <th>Integraciones</th>
                <th>
                  <span className="sr-only">Acciones</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <Fragment key={r.id}>{r.row}</Fragment>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <EmptyState label="Sin resultados">Ningún cliente coincide con el filtro.</EmptyState>
      )}
    </>
  );
}
