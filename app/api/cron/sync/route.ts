import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { revalidatePath } from "next/cache";
import { syncAllClarityClients } from "@/lib/clarity-sync";
import { syncAllCrmClients } from "@/lib/crm-sync";
import { syncAllGadsClients } from "@/lib/google-ads-sync";
import { syncAllMetaClients } from "@/lib/meta-sync";
import { esbirroSpendAlerts } from "@/lib/alerts/esbirro-spend";
import { runAlerts } from "@/lib/alerts/run";

// Sincroniza las métricas de Meta y Google Ads, los CRM y Clarity de todos los
// clientes conectados. Lo dispara el cron de Vercel (ver vercel.json), que manda
// `Authorization: Bearer ${CRON_SECRET}`. Se puede llamar a mano con el mismo
// header, y con ?full=1 para rehacer la ventana completa de Meta (90 días) y de
// Google Ads (182).
//
// Clarity va solo en la corrida de la mañana: su API permite 10 consultas por
// proyecto por día y devuelve una ventana de 24 h, así que dos fotos diarias se
// solaparían sin aportar nada. Se puede forzar con ?clarity=1.
export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ error: "Falta CRON_SECRET" }, { status: 500 });
  // Comparación en tiempo constante: no deja adivinar el secreto midiendo demoras.
  const given = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }

  const params = request.nextUrl.searchParams;
  // La corrida de las 13 UTC (10 hs AR, ver vercel.json) es la que toma la foto
  // diaria; la de las 19 UTC (16 hs) es la de la tarde.
  const conClarity = params.get("clarity") === "1" || new Date().getUTCHours() < 16;

  const full = params.get("full") === "1";
  const [meta, gads, crm, clarity] = await Promise.all([
    syncAllMetaClients(full),
    syncAllGadsClients(full),
    syncAllCrmClients(),
    conClarity ? syncAllClarityClients() : Promise.resolve([]),
  ]);
  revalidatePath("/", "layout");

  // Alertas por Telegram (lib/alerts/), con los datos recién traídos. La corrida
  // de la mañana suma los chequeos diarios; ?alertas=0 las saltea.
  const alerts =
    params.get("alertas") === "0"
      ? "omitidas"
      : await runAlerts({ morning: conClarity }).catch((e) => {
          console.error("[alertas]", e);
          return { ok: false, error: e instanceof Error ? e.message : "error" };
        });

  // El gasto de los esbirros se avisa al terminar cada pedido; acá se reintenta lo que no salió.
  if (params.get("alertas") !== "0") await esbirroSpendAlerts().catch((e) => console.error("[alertas] gasto de esbirro", e));

  const summary = (results: { ok: boolean }[]) => ({
    synced: results.filter((r) => r.ok).length,
    failed: results.filter((r) => !r.ok),
  });

  return NextResponse.json({
    ok: [...meta, ...gads, ...crm, ...clarity].every((r) => r.ok),
    meta: summary(meta),
    google_ads: summary(gads),
    crm: summary(crm),
    alerts,
    clarity: conClarity ? summary(clarity) : "omitido: la foto de Clarity se toma en la corrida de la mañana",
  });
}
