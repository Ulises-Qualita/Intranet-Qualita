import { NextResponse, type NextRequest } from "next/server";
import { ALLOWED_DOMAIN, DEFAULT_MEMBER_AREAS, isQualitaEmail, isStaffClaims } from "@/lib/auth-shared";
import { createAdminClient, createClient } from "@/lib/supabase/server";

// Destino del OAuth de Google: canjea el code por la sesión y valida el dominio.
export async function GET(request: NextRequest) {
  const { searchParams, origin } = request.nextUrl;
  const code = searchParams.get("code");
  const next = searchParams.get("next");
  // Solo rutas propias: "//otro.com" y "/\otro.com" el navegador los toma como
  // otro sitio (open redirect).
  const safeNext = next && /^\/(?![/\\])/.test(next) && !/[\\\s]/.test(next) ? next : "/";

  if (!code) return NextResponse.redirect(new URL("/login?error=auth", origin));

  const supabase = await createClient();
  const { data, error } = await supabase.auth.exchangeCodeForSession(code);

  if (error) return NextResponse.redirect(new URL("/login?error=auth", origin));

  // Equipo: isStaffClaims, el mismo chequeo que hacen proxy.ts y getSession, sobre
  // los claims de la sesión recién abierta (trae el amr). Con mail del dominio,
  // además el hd que manda Google, que solo traen las cuentas del Workspace (una
  // cuenta personal de Google con ese mail no lo tiene). Un externo pasa solo si
  // un admin lo dio de alta para entrar con Google (EXTERNAL_STAFF_KEY).
  const user = data.user;
  const { data: verified } = await supabase.auth.getClaims();
  const hd = (user?.user_metadata?.custom_claims as { hd?: unknown } | undefined)?.hd;
  if (
    !user ||
    !verified?.claims ||
    verified.claims.sub !== user.id ||
    !isStaffClaims(verified.claims) ||
    (isQualitaEmail(user.email) && hd !== ALLOWED_DOMAIN)
  ) {
    await supabase.auth.signOut();
    return NextResponse.redirect(new URL("/login?error=dominio", origin));
  }

  // Primer ingreso de alguien que ya estaba en Auth por el otro app (el trigger solo
  // crea el perfil al registrarse): se le crea con las áreas por defecto.
  // ignoreDuplicates: un perfil existente (o desactivado por un admin) no se toca.
  const meta = user.user_metadata ?? {};
  await createAdminClient()
    .from("intranet_profiles")
    .upsert(
      {
        id: user.id,
        email: user.email,
        full_name: meta.full_name ?? meta.name ?? null,
        role: "member",
        areas: DEFAULT_MEMBER_AREAS,
        active: true,
      },
      { onConflict: "id", ignoreDuplicates: true },
    );

  return NextResponse.redirect(new URL(safeNext, origin));
}
