import { revalidatePath } from "next/cache";
import { NextResponse, type NextRequest } from "next/server";
import { clientScope } from "@/lib/esbirros/access";
import { saveLogin } from "@/lib/esbirros/connections";
import { exchangeCode } from "@/lib/esbirros/oauth";
import { OAUTH_COOKIE, OAUTH_PATH, openLogin } from "@/lib/esbirros/oauth-cookie";

export const maxDuration = 120;

// Vuelta del inicio de sesión de una herramienta: valida que sea la misma persona y el
// mismo pedido, guarda el acceso cifrado, prueba la conexión y vuelve a Conexiones.
export async function GET(request: NextRequest) {
  const { origin, searchParams } = request.nextUrl;
  const login = openLogin(request.cookies.get(OAUTH_COOKIE)?.value);

  const finish = (result: "ok" | "cancelado" | "vencido" | "fallo" | "sql") => {
    const url = new URL("/esbirrillos/conexiones", origin);
    if (login) url.searchParams.set("cliente", login.slug);
    if (login?.from) url.searchParams.set("esbirro", login.from);
    url.searchParams.set("login", result);
    const response = NextResponse.redirect(url);
    response.headers.set("Cache-Control", "no-store");
    response.cookies.delete({ name: OAUTH_COOKIE, path: OAUTH_PATH });
    return response;
  };

  if (!login || searchParams.get("state") !== login.state) return finish("vencido");
  const scope = await clientScope(login.clientId);
  if (!scope || scope.session.user.id !== login.userId) return finish("vencido");
  // Que el código venga del servicio al que se fue, y no de otro.
  const iss = searchParams.get("iss");
  if (iss ? iss !== login.app.issuer : login.issRequired) return finish("fallo");

  const code = searchParams.get("code");
  if (!code) return finish(searchParams.get("error") === "access_denied" ? "cancelado" : "fallo");

  try {
    const grant = await exchangeCode(login.app, code, login.verifier, login.redirectUri);
    const saved = await saveLogin(login, grant);
    revalidatePath("/esbirrillos/conexiones");
    return finish(saved);
  } catch (e) {
    console.error("[esbirros] login", login.kind, e instanceof Error ? e.message : "error");
    return finish("fallo");
  }
}
