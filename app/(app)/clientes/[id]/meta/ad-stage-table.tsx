import { type AdStageRow, type BucketStats, type StageBucket, STAGE_BUCKETS } from "@/lib/ad-stages";
import { integer } from "@/lib/format";

const TITLES: Record<StageBucket, string> = {
  advanced: "Avanzó",
  progress: "En proceso",
  noAnswer: "No contesta",
  filtered: "Filtrados",
};

// Hasta tres etapas debajo del número ("3 bot · 1 contactado"); en Avanzó, las
// ventas en plural.
function detail(stats: BucketStats) {
  const shown = stats.detail.slice(0, 3).map((d) => `${d.count} ${d.label === "venta" && d.count > 1 ? "ventas" : d.label}`);
  const rest = stats.detail.slice(3).reduce((t, d) => t + d.count, 0);
  return [...shown, ...(rest ? [`${rest} más`] : [])].join(" · ");
}

function Cell({ stats, total, bucket, details }: { stats: BucketStats; total: number; bucket: StageBucket; details: boolean }) {
  if (!stats.count) return <td data-label={TITLES[bucket]} className="as-cell as-empty">—</td>;
  return (
    <td data-label={TITLES[bucket]} className={`as-cell as-${bucket}`}>
      <span className="as-fig">
        <b>{integer(stats.count)}</b> {Math.round((stats.count * 100) / total)}%
      </span>
      {details && <small>{detail(stats)}</small>}
    </td>
  );
}

function Row({ row, unsent }: { row: AdStageRow; unsent: boolean }) {
  return (
    <tr>
      <td className="as-name">
        <b>{row.name}</b>
        <span className={row.inMeta ? "as-meta" : "as-off"}>{row.inMeta ? "Meta Ads" : "Sin entrega en Meta en el período"}</span>
      </td>
      <td data-label="Leads en el CRM" className="num as-total">{integer(row.leads)}</td>
      {STAGE_BUCKETS.map((b) => (
        // En No contesta y Filtrados el detalle va solo si hay más de una etapa.
        <Cell
          key={b}
          stats={row.buckets[b]}
          total={row.leads}
          bucket={b}
          details={b === "advanced" || b === "progress" || row.buckets[b].detail.length > 1}
        />
      ))}
      {unsent && (
        <td data-label="No envió WhatsApp" className={row.unsent ? "num as-unsent" : "as-cell as-empty"}>{row.unsent ? integer(row.unsent) : "—"}</td>
      )}
    </tr>
  );
}

// `unsent`: la columna "No envió WhatsApp", solo si el cliente manda los envíos
// del formulario (n8n) en el período.
export function AdStageTable({
  rows,
  unidentified,
  unsent = false,
}: {
  rows: AdStageRow[];
  unidentified: AdStageRow | null;
  unsent?: boolean;
}) {
  return (
    <div className="table-wrap">
      <table className="ctable stacked as-table">
        <thead>
          <tr>
            <th>Anuncio</th>
            <th className="as-right">Leads en el CRM</th>
            {STAGE_BUCKETS.map((b) => (
              <th key={b} className="as-right">
                {TITLES[b]}
              </th>
            ))}
            {unsent && (
              <th className="as-right" title="Completaron el formulario y no escribieron por WhatsApp: no hay lead en el CRM">
                No envió WhatsApp
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <Row key={row.name} row={row} unsent={unsent} />
          ))}
          {unidentified && (
            <>
              <tr className="as-section">
                <td colSpan={2 + STAGE_BUCKETS.length + (unsent ? 1 : 0)}>Leads de Meta sin anuncio identificado</td>
              </tr>
              <Row row={unidentified} unsent={unsent} />
            </>
          )}
        </tbody>
      </table>
    </div>
  );
}
