"use client";

import Link from "next/link";
import { useState } from "react";
import { Icon } from "@/components/icons";
import type { AdStatus } from "@/lib/ad-status";
import type { AdStats } from "@/lib/data";
import { dollars, integer, money } from "@/lib/format";
import { AdStatusPill } from "../meta/ad-status-pill";

// Cuántos anuncios se ven antes de pedir el resto.
const PREVIEW = 4;

// Anuncios que el CRM atribuye a cada oportunidad. Cada fila abre el anuncio en
// la vista de META, con su campaña ya desplegada.
// `query` es el período actual (periodQuery): el anuncio se abre en META con el mismo corte.
// `showWon` en false saca Ganadas y Facturado (ventas registradas fuera del CRM).
// `base` es la ruta de las pestañas del cliente (/clientes/[slug] o /mi-empresa).
export function AdsTable({
  ads,
  base,
  query,
  showWon = true,
  statuses,
}: {
  ads: AdStats[];
  base: string;
  query: string;
  showWon?: boolean;
  // Estado en Meta por nombre de anuncio; null si no se puede ver Meta. Los que no
  // están (Google Ads, sin entrega en el período) van con "—".
  statuses: Record<string, AdStatus> | null;
}) {
  const [expanded, setExpanded] = useState(false);
  const visible = expanded ? ads : ads.slice(0, PREVIEW);
  const hidden = ads.length - visible.length;

  return (
    <>
      <div className="table-wrap">
        <table className="ctable stacked">
          <thead>
            <tr>
              <th>Anuncio</th>
              {statuses && <th>Estado</th>}
              <th>Leads</th>
              {showWon && (
                <>
                  <th>Ganadas</th>
                  <th>Facturado</th>
                </>
              )}
              <th />
            </tr>
          </thead>
          <tbody>
            {visible.map((ad) => {
              const href = `${base}/meta?${query}&anuncio=${encodeURIComponent(ad.name)}`;
              return (
                <tr key={ad.name} className="link-row">
                  <td>
                    <Link href={href} title={ad.name}>
                      <b>{ad.name}</b>
                    </Link>
                  </td>
                  {statuses && <td data-label="Estado">{Object.hasOwn(statuses, ad.name) ? <AdStatusPill status={statuses[ad.name]} /> : "—"}</td>}
                  <td data-label="Leads" className="num">{integer(ad.leads)}</td>
                  {showWon && (
                    <>
                      <td data-label="Ganadas" className="num">{integer(ad.won)}</td>
                      <td data-label="Facturado" className="num">
                        {ad.ticketTotal || ad.usdTotal
                          ? [ad.ticketTotal ? money(ad.ticketTotal) : null, ad.usdTotal ? dollars(ad.usdTotal) : null]
                              .filter(Boolean)
                              .join(" + ")
                          : "—"}
                      </td>
                    </>
                  )}
                  <td className="go">
                    <Link href={href} aria-label={`Ver ${ad.name} en META`}>
                      <Icon name="chevron" size={18} strokeWidth={2} />
                    </Link>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {ads.length > PREVIEW && (
        <button type="button" className="link-connect mt-4" onClick={() => setExpanded((v) => !v)}>
          {expanded ? "Ver menos" : `Ver ${hidden} anuncios más`}
        </button>
      )}
    </>
  );
}
