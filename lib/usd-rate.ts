// Dólar (venta) para pasar a pesos las ventas en dólares, cada una al del día en
// que se cerró: blue en el objetivo de facturación de la Vista general, oficial en
// las alertas. Solo server.
// - Hoy: dolarapi.com (se actualiza durante el día).
// - Un día anterior: argentinadatos.com, que guarda el histórico (también fines
//   de semana; si falta un día, se prueba con los anteriores).
import { unstable_cache } from "next/cache";
import { todayISO } from "./format";
import { shiftDate } from "./period";

export type UsdHouse = "oficial" | "blue";
export type UsdRate = { rate: number; date: string };

const venta = (raw: unknown): number | null => {
  const v = (raw as { venta?: unknown } | null)?.venta;
  return typeof v === "number" && v > 0 ? v : null;
};

async function fetchJson(url: string): Promise<unknown> {
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return res.json();
}

const todayRate = unstable_cache(
  async (house: UsdHouse): Promise<UsdRate> => {
    const rate = venta(await fetchJson(`https://dolarapi.com/v1/dolares/${house}`));
    if (!rate) throw new Error("dolarapi sin venta");
    return { rate, date: todayISO() };
  },
  ["usd-hoy"],
  { revalidate: 3600 },
);

// Un día pasado no cambia: se guarda un mes.
const pastRate = unstable_cache(
  async (house: UsdHouse, date: string): Promise<UsdRate> => {
    for (let back = 0; back < 6; back++) {
      const day = shiftDate(date, back);
      const rate = venta(await fetchJson(`https://api.argentinadatos.com/v1/cotizaciones/dolares/${house}/${day.replaceAll("-", "/")}`).catch(() => null));
      if (rate) return { rate, date: day };
    }
    throw new Error(`sin cotización cerca del ${date}`);
  },
  ["usd-dia"],
  { revalidate: 30 * 86_400 },
);

// Cotización del día `date` (YYYY-MM-DD); null si no se pudo leer.
export async function getUsdRate(date: string, house: UsdHouse = "oficial"): Promise<UsdRate | null> {
  try {
    return date >= todayISO() ? await todayRate(house) : await pastRate(house, date);
  } catch (e) {
    console.error("[usd-rate]", e);
    return null;
  }
}

export type UsdSale = { date: string; usd: number };
export type UsdConversion = {
  // Pesos de los dólares que se pudieron convertir.
  ars: number;
  // Dólares convertidos y los que quedaron sin cotización.
  converted: number;
  missing: number;
};

// Pasa a pesos cada venta en dólares a la cotización del día en que se cerró
// (pedido 2026-12-15), no a una sola del período. Una cotización por día distinto.
export async function convertUsdSales(sales: UsdSale[], house: UsdHouse = "oficial"): Promise<UsdConversion> {
  const valid = sales.filter((s) => s.usd > 0);
  const days = [...new Set(valid.map((s) => s.date))];
  const rates = new Map(await Promise.all(days.map(async (d) => [d, await getUsdRate(d, house)] as const)));
  const result: UsdConversion = { ars: 0, converted: 0, missing: 0 };
  for (const s of valid) {
    const rate = rates.get(s.date);
    if (rate) {
      result.ars += s.usd * rate.rate;
      result.converted += s.usd;
    } else result.missing += s.usd;
  }
  return result;
}
