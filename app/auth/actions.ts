"use server";

import { redirect } from "next/navigation";
import { isQualitaEmail, isStaffClaims } from "@/lib/auth-shared";
import { createClient } from "@/lib/supabase/server";

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}

export type PasswordLoginState = { error: string | null };

// Ingreso con mail + contraseña: cuentas de clientes y miembros externos del
// equipo dados de alta con contraseña. Una cuenta @qualita.studio acá se rechaza
// aunque tenga contraseña (entra con Google). Un cliente pasa solo si tiene
// empresa asignada y está activo; si no, se cierra la sesión recién abierta para
// no dejar a nadie logueado sin acceso.
export async function signInWithPassword(_prev: PasswordLoginState, form: FormData): Promise<PasswordLoginState> {
  const email = String(form.get("email") ?? "")
    .trim()
    .toLowerCase();
  const password = String(form.get("password") ?? "");
  if (!email || !password) return { error: "Completá el mail y la contraseña." };
  if (isQualitaEmail(email)) return { error: "El equipo de Qualita ingresa con Google." };

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error || !data.user) return { error: "Mail o contraseña incorrectos." };

  // Miembro externo del equipo dado de alta con contraseña: va al panel del
  // equipo, donde getSession vuelve a validar el JWT y el perfil activo.
  const { data: verified } = await supabase.auth.getClaims();
  if (verified?.claims?.sub === data.user.id && isStaffClaims(verified.claims)) redirect("/");

  const { data: account } = await supabase
    .from("intranet_client_users")
    .select("active")
    .eq("user_id", data.user.id)
    .maybeSingle<{ active: boolean }>();
  if (!account?.active) {
    await supabase.auth.signOut();
    return { error: account ? "Esta cuenta está desactivada. Escribile a tu contacto en Qualita." : "Esta cuenta no tiene acceso a la intranet." };
  }

  // El cliente entra al Portal (pedido); sin Portal, su layout lo manda a Vista general.
  redirect("/mi-empresa/portal");
}
