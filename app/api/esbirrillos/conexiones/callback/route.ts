import { revalidatePath } from "next/cache";
import { NextResponse, type NextRequest } from "next/server";
import { clientScope } from "@/lib/esbirros/access";
import { saveLogin, type LoginCredential } from "@/lib/esbirros/connections";
import { exchangeCode } from "@/lib/esbirros/oauth";
import { OAUTH_COOKIE, OAUTH_PATH, openLogin } from "@/lib/esbirros/oauth-cookie";

export const maxDuration = 120;

// Vuelta del inicio de sesión de una herramienta: valida que sea la misma persona y el
// mismo pedido, guarda el acceso cifrado, prueba la conexión y vuelve a Conexiones.
export async function GET(request: NextRequest) {
  const { origin, searchParams } = request.nextUrl;
  const login = openLogin(request.cookies.get(OAUTH_COOKIE)?.value);

  const finish = (result: "ok" | "revisar" | "cancelado" | "vencido" | "fallo" | "sql" | "sql-herramientas") => {
    const url = new URL("/esbirrillos/conexiones", origin);
    if (login) url.searchParams.set("cliente", login.slug);
    if (login?.from) url.searchParams.set("esbirro", login.from);
    if (login) url.searchParams.set("con", login.kind);
    url.searchParams.set("login", result);
    const response = NextResponse.redirect(url);
    response.headers.set("Cache-Control", "no-store");
    response.cookies.delete({ name: OAUTH_COOKIE, path: OAUTH_PATH });
    return response;
  };

  if (!login || searchParams.get("state") !== login.state) return finish("vencido");
  const scope = await clientScope(login.clientId);
  if (!scope || scope.session.user.id !== login.userId) return finish("vencido");
  const save = async (got: LoginCredential) => {
    const saved = await saveLogin(login, got);
    revalidatePath("/esbirrillos/conexiones");
    return finish(saved);
  };

  // WordPress vuelve con el usuario y la contraseña de aplicación recién creada, que se
  // manda solo al sitio que se había elegido (login.url).
  if ("wordpress" in login) {
    const username = searchParams.get("user_login")?.trim().slice(0, 120);
    const password = searchParams.get("password")?.trim();
    if (!username || !password) return finish(searchParams.get("success") === "false" ? "cancelado" : "fallo");
    return save({ username, password });
  }

  // Que el código venga del servicio al que se fue, y no de otro.
  const iss = searchParams.get("iss");
  if (iss ? iss !== login.app.issuer : login.issRequired) return finish("fallo");

  const code = searchParams.get("code");
  if (!code) return finish(searchParams.get("error") === "access_denied" ? "cancelado" : "fallo");

  try {
    return await save({ grant: await exchangeCode(login.app, code, login.verifier, login.redirectUri) });
  } catch (e) {
    console.error("[esbirros] login", login.kind, e instanceof Error ? e.message : "error");
    return finish("fallo");
  }
}
