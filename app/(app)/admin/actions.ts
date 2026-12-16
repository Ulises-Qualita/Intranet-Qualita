"use server";

import { revalidatePath, revalidateTag } from "next/cache";
import {
  AREAS,
  DEFAULT_MEMBER_AREAS,
  EXTERNAL_STAFF_KEY,
  externalStaffLogin,
  isQualitaEmail,
  type AreaKey,
  type Role,
  type StaffLogin,
} from "@/lib/auth-shared";
import { getSession } from "@/lib/auth";
import { AI_SETTINGS_KEY } from "@/lib/ai-config";
import { readClientPassword, storeClientPassword } from "@/lib/client-passwords";
import { AI_TASKS, type AiConfig, isAiEffort, isAiModel } from "@/lib/ai-models";
import { NOTION_SETTINGS_KEY } from "@/lib/data";
import { FEATURES_SETTINGS_KEY, getFeatures, isFeatureKey } from "@/lib/features";
import { NOTION_TICKETS_TAG, getDataSource, notionErrorMessage, type NotionProperty } from "@/lib/notion";
import type { NotionConfig } from "@/lib/notion-map";
import { createAdminClient, createClient } from "@/lib/supabase/server";

const AREA_KEYS = new Set<string>(AREAS.map(([k]) => k));
const MAX_JOB_TITLE = 60;

export type ActionResult = { ok: true; error: null } | { ok: false; error: string };

async function requireAdmin() {
  const session = await getSession();
  return session?.profile?.role === "admin" && session.profile.active ? session : null;
}

export async function updateUserAccess(
  userId: string,
  patch: { role?: Role; areas?: Record<AreaKey, boolean>; active?: boolean; jobTitle?: string | null },
): Promise<ActionResult> {
  const session = await requireAdmin();
  if (!session) return { ok: false, error: "Solo un administrador puede cambiar accesos." };

  const isSelf = userId === session.user.id;
  const update: Record<string, unknown> = { updated_at: new Date().toISOString() };

  if (patch.role !== undefined) {
    if (patch.role !== "admin" && patch.role !== "member") return { ok: false, error: "Rol inválido." };
    if (isSelf) return { ok: false, error: "No podés cambiar tu propio rol." };
    update.role = patch.role;
  }

  if (patch.active !== undefined) {
    if (isSelf) return { ok: false, error: "No podés desactivar tu propia cuenta." };
    update.active = patch.active === true;
  }

  if (patch.areas !== undefined) {
    const entries = Object.entries(patch.areas);
    if (entries.some(([k, v]) => !AREA_KEYS.has(k) || typeof v !== "boolean")) {
      return { ok: false, error: "Áreas inválidas." };
    }
    update.areas = Object.fromEntries(entries);
  }

  // Puesto: texto libre, solo para mostrar. Vacío lo borra.
  if (patch.jobTitle !== undefined) {
    const title = String(patch.jobTitle ?? "").trim().replace(/\s+/g, " ");
    if (title.length > MAX_JOB_TITLE) return { ok: false, error: `El puesto admite hasta ${MAX_JOB_TITLE} caracteres.` };
    update.job_title = title || null;
  }

  // Cliente con la sesión del usuario: la RLS de intranet_profiles vuelve a exigir admin.
  const supabase = await createClient();
  const { data, error } = await supabase.from("intranet_profiles").update(update).eq("id", userId).select("id");

  if (error?.code === "PGRST204" || error?.code === "42703") {
    return { ok: false, error: "Falta la columna job_title (docs/sql/2026-09-26-perfil-puesto.sql)." };
  }
  if (error || !data?.length) return { ok: false, error: "No se pudo guardar el cambio." };

  revalidatePath("/", "layout");
  return { ok: true, error: null };
}

export type AddMemberResult = (ActionResult & { password?: undefined }) | { ok: true; error: null; password: string; email: string };

// Da de alta a alguien del equipo antes de su primer ingreso, para poder asignarle
// áreas de antemano. Crea el usuario en Auth (sin mandar mails).
// - @qualita.studio: entra siempre con Google; Supabase vincula la identidad por
//   email verificado.
// - Otro mail (miembro externo): el admin elige si entra con Google (cualquier
//   cuenta de Google con ese mail) o con mail y contraseña. El modo va en
//   app_metadata (EXTERNAL_STAFF_KEY), que es lo que mira isStaffClaims.
export async function addMember(_prev: AddMemberResult | null, formData: FormData): Promise<AddMemberResult> {
  if (!(await requireAdmin())) return { ok: false, error: "Solo un administrador puede agregar miembros." };

  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { ok: false, error: "Ingresá un correo válido." };

  const internal = isQualitaEmail(email);
  const login: StaffLogin = internal || formData.get("login") !== "password" ? "google" : "password";
  const password = String(formData.get("password") ?? "");
  if (login === "password" && password.length < MIN_PASSWORD) {
    return { ok: false, error: `La contraseña tiene que tener al menos ${MIN_PASSWORD} caracteres.` };
  }

  const admin = createAdminClient();

  const { data: existing } = await admin.from("intranet_profiles").select("id").eq("email", email).maybeSingle();
  if (existing) return { ok: false, error: "Ese correo ya está en la lista." };
  const { data: clientUser } = await admin.from("intranet_client_users").select("user_id").eq("email", email).maybeSingle();
  if (clientUser) return { ok: false, error: "Ese correo es de una cuenta de cliente. Usá otro." };

  // Auth es compartido con el otro app: puede que la persona ya exista ahí.
  const { data: list, error: listError } = await admin.auth.admin.listUsers({ perPage: 1000 });
  if (listError) return { ok: false, error: "No se pudo verificar el correo." };
  const found = list.users.find((u) => u.email?.toLowerCase() === email);
  let userId = found?.id;
  const app_metadata = internal ? undefined : { [EXTERNAL_STAFF_KEY]: login };

  // Una cuenta externa que ya existe se reusa, también con contraseña (pedido
  // 2026-12-14: "borré el usuario y al crearlo de nuevo con mail y contraseña me
  // dice que ya tiene una cuenta"; deleteMember deja la cuenta de un externo de
  // Google). Es seguro porque el otro app solo usa cuentas de Google
  // @qualita.studio (AGENTS.md), a las que nunca se les pone contraseña (login es
  // "google" para el dominio), y las cuentas de clientes se rechazan arriba.
  if (found && login === "password" && internal) {
    return { ok: false, error: "Ese correo ya tiene una cuenta. Elegí que entre con Google." };
  }
  if (found && app_metadata) {
    // Auth suma estas claves a las que ya tiene app_metadata (no las reemplaza).
    const { error } = await admin.auth.admin.updateUserById(found.id, {
      app_metadata,
      ...(login === "password" ? { password } : {}),
    });
    if (error) return { ok: false, error: "No se pudo dar de alta al usuario." };
  }
  if (!userId) {
    const { data: created, error } = await admin.auth.admin.createUser({
      email,
      email_confirm: true,
      ...(login === "password" ? { password } : {}),
      ...(app_metadata ? { app_metadata } : {}),
    });
    if (error || !created.user) return { ok: false, error: "No se pudo crear el usuario." };
    userId = created.user.id;
  }

  // El trigger on_auth_user_created_intranet crea el perfil; el upsert cubre usuarios
  // que ya existían en Auth sin perfil de intranet.
  const { error: profileError } = await admin
    .from("intranet_profiles")
    .upsert({ id: userId, email, role: "member", areas: DEFAULT_MEMBER_AREAS, active: true }, { onConflict: "id", ignoreDuplicates: true });
  if (profileError) return { ok: false, error: "Se creó el usuario pero no su perfil de intranet." };

  revalidatePath("/", "layout");
  // La contraseña vuelve para que el admin la copie y se la pase; no se guarda.
  return login === "password" ? { ok: true, error: null, password, email } : { ok: true, error: null };
}

// Contraseña nueva para un miembro externo que ingresa con mail y contraseña (por
// ejemplo, si la olvidó). Solo esos: a un miembro de
// Google no se le crea una contraseña, porque con ella no pasaría isStaffClaims.
export async function setMemberPassword(userId: string, password: string): Promise<ActionResult> {
  if (!(await requireAdmin())) return { ok: false, error: "Solo un administrador puede cambiar contraseñas." };
  if (password.length < MIN_PASSWORD) return { ok: false, error: `La contraseña tiene que tener al menos ${MIN_PASSWORD} caracteres.` };

  const admin = createAdminClient();
  const { data, error: getError } = await admin.auth.admin.getUserById(userId);
  if (getError || !data.user) return { ok: false, error: "No se encontró el usuario." };
  if (isQualitaEmail(data.user.email) || externalStaffLogin(data.user.app_metadata) !== "password") {
    return { ok: false, error: "Este miembro ingresa con Google." };
  }

  const { error } = await admin.auth.admin.updateUserById(userId, { password });
  if (error) return { ok: false, error: "No se pudo cambiar la contraseña." };
  return { ok: true, error: null };
}

// Sacar a alguien del equipo de la intranet (pedido 2026-12-14: "no puedo borrar
// usuarios"). Auth es COMPARTIDO con el otro app, que solo usa cuentas de Google
// @qualita.studio (AGENTS.md):
// - externo (otro dominio, con Google o contraseña): la cuenta es de la intranet y
//   se borra de Auth (el perfil cae en cascada); se puede volver a dar de alta;
// - @qualita.studio: se borra su perfil y sus asignaciones; la cuenta de Google
//   sigue en el otro app. Si vuelve a entrar, el callback le crea un perfil nuevo
//   con los accesos por defecto: para que no entre, se desactiva.
// Con el perfil borrado, una sesión abierta ve "Cuenta sin acceso" al navegar.
export async function deleteMember(userId: string): Promise<ActionResult> {
  const session = await requireAdmin();
  if (!session) return { ok: false, error: "Solo un administrador puede borrar usuarios." };
  if (userId === session.user.id) return { ok: false, error: "No podés borrar tu propia cuenta." };

  const admin = createAdminClient();
  const { data: profile } = await admin.from("intranet_profiles").select("id, email").eq("id", userId).maybeSingle<{ id: string; email: string | null }>();
  if (!profile) return { ok: false, error: "Ese usuario ya no está en la lista." };
  const { data: clientUser } = await admin.from("intranet_client_users").select("user_id").eq("user_id", userId).maybeSingle();
  if (clientUser) return { ok: false, error: "Es una cuenta de cliente: borrala desde Cuentas de clientes." };

  const { data: auth } = await admin.auth.admin.getUserById(userId);
  const email = auth?.user?.email ?? profile.email;
  const internal = isQualitaEmail(email);

  const { error: assignError } = await admin.from("intranet_client_assignments").delete().eq("user_id", userId);
  if (assignError) return { ok: false, error: "No se pudieron sacar sus clientes asignados." };

  if (!internal && auth?.user) {
    const { error } = await admin.auth.admin.deleteUser(userId);
    if (error) return { ok: false, error: "No se pudo borrar la cuenta." };
  } else {
    const { error } = await admin.from("intranet_profiles").delete().eq("id", userId);
    if (error) return { ok: false, error: "No se pudo borrar el usuario." };
  }

  revalidatePath("/", "layout");
  return { ok: true, error: null };
}

// ---------- Modelo de IA (intranet_settings) ----------

// Modelo y esfuerzo de cada uso de Claude. Solo admin: cambia lo que gasta todo el equipo.
export async function saveAiConfig(config: AiConfig): Promise<ActionResult> {
  if (!(await requireAdmin())) return { ok: false, error: "Solo un administrador puede cambiar el modelo de IA." };

  const value: Partial<AiConfig> = {};
  for (const { key, label } of AI_TASKS) {
    const choice = config[key];
    if (!isAiModel(choice?.model)) return { ok: false, error: `Elegí un modelo para ${label}.` };
    if (choice.effort !== null && !isAiEffort(choice.effort)) return { ok: false, error: `Elegí un esfuerzo para ${label}.` };
    value[key] = { model: choice.model, effort: choice.effort };
  }

  const supabase = await createClient();
  const { error } = await supabase
    .from("intranet_settings")
    .upsert({ key: AI_SETTINGS_KEY, value, updated_at: new Date().toISOString() });
  if (error) {
    console.error("[admin] saveAiConfig", error);
    return { ok: false, error: "No se pudo guardar el modelo de IA." };
  }

  revalidatePath("/admin/modelos");
  return { ok: true, error: null };
}

// ---------- Funciones en prueba (intranet_settings, fila "features") ----------

// Activa o desactiva una función para todo el equipo. Solo admin.
export async function setFeature(key: string, enabled: boolean): Promise<ActionResult> {
  if (!(await requireAdmin())) return { ok: false, error: "Solo un administrador puede activar funciones." };
  if (!isFeatureKey(key)) return { ok: false, error: "Función desconocida." };

  const current = await getFeatures();
  const supabase = await createClient();
  const { error } = await supabase
    .from("intranet_settings")
    .upsert({ key: FEATURES_SETTINGS_KEY, value: { ...current, [key]: enabled === true }, updated_at: new Date().toISOString() });
  if (error) {
    console.error("[admin] setFeature", error);
    return { ok: false, error: "No se pudo guardar el cambio." };
  }

  // La función aparece o desaparece en las pantallas de los clientes.
  revalidatePath("/", "layout");
  return { ok: true, error: null };
}

// ---------- Configuración de Notion (intranet_settings) ----------

// Guarda qué data sources de Notion usar y cómo se mapean sus propiedades.
// Solo admin: define lo que ve todo el equipo en Tareas.
export async function saveNotionConfig(config: NotionConfig): Promise<ActionResult> {
  if (!(await requireAdmin())) return { ok: false, error: "Solo un administrador puede configurar Notion." };

  if (!config.ticketsDataSourceId) return { ok: false, error: "Elegí la database de Tickets." };
  if (!config.projectsDataSourceId) return { ok: false, error: "Elegí la database de Proyectos." };
  if (!config.props.project) return { ok: false, error: "Elegí qué propiedad relaciona el ticket con su proyecto." };

  // Se normaliza para no guardar campos de más en el jsonb.
  const value: NotionConfig = {
    projectsDataSourceId: config.projectsDataSourceId,
    ticketsDataSourceId: config.ticketsDataSourceId,
    props: {
      status: config.props.status ?? "",
      priority: config.props.priority ?? "",
      assignee: config.props.assignee ?? "",
      dueDate: config.props.dueDate ?? "",
      project: config.props.project,
    },
    statusMap: config.statusMap ?? {},
    priorityMap: config.priorityMap ?? {},
    hiddenStatuses: config.hiddenStatuses ?? [],
    // Portal del cliente: checkbox de Tickets. Vacío = detección automática.
    portalProp: config.portalProp ?? "",
    // Cerebros: database de Reuniones. Vacío = detección automática.
    meetingsDataSourceId: config.meetingsDataSourceId ?? "",
  };

  const supabase = await createClient();
  const { error } = await supabase
    .from("intranet_settings")
    .upsert({ key: NOTION_SETTINGS_KEY, value, updated_at: new Date().toISOString() });

  if (error) {
    return {
      ok: false,
      error:
        error.code === "42P01"
          ? "Falta crear la tabla intranet_settings (docs/sql/2026-09-17-intranet-settings.sql)."
          : "No se pudo guardar la configuración de Notion.",
    };
  }

  // Cambió el mapeo: lo que estaba cacheado ya no sirve.
  revalidateTag(NOTION_TICKETS_TAG, { expire: 0 });
  revalidatePath("/", "layout");
  return { ok: true, error: null };
}

// Schema de un data source, para armar el mapeo de propiedades. El buscador de
// Notion no siempre devuelve las opciones de cada select, así que se pide aparte.
export async function loadNotionProperties(
  dataSourceId: string,
): Promise<{ ok: true; properties: NotionProperty[] } | { ok: false; error: string }> {
  if (!(await requireAdmin())) return { ok: false, error: "Solo un administrador puede configurar Notion." };
  if (!dataSourceId) return { ok: false, error: "Elegí una database." };

  try {
    const ds = await getDataSource(dataSourceId);
    return { ok: true, properties: ds.properties };
  } catch (e) {
    console.error("[notion] loadNotionProperties", e);
    return { ok: false, error: notionErrorMessage(e) };
  }
}

// ---------- Cuentas de clientes (/mi-empresa) ----------
//
// Una o varias cuentas por empresa (una por persona, pedido 2026-10-19), con mail
// y contraseña que define el admin. Van con
// service_role porque Auth se administra desde el server; cada acción exige admin
// y las que tocan un usuario existente verifican antes que sea una cuenta de
// cliente, para que por acá no se pueda borrar ni cambiarle la clave a nadie del
// equipo ni del otro app.

const MIN_PASSWORD = 8;

async function clientAccount(userId: string) {
  const { data } = await createAdminClient()
    .from("intranet_client_users")
    .select("user_id, client_id")
    .eq("user_id", userId)
    .maybeSingle<{ user_id: string; client_id: string }>();
  return data;
}

export async function createClientAccount(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  if (!(await requireAdmin())) return { ok: false, error: "Solo un administrador puede crear cuentas de clientes." };

  const clientId = String(form.get("clientId") ?? "");
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  const password = String(form.get("password") ?? "");

  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { ok: false, error: "Ingresá un mail válido." };
  if (isQualitaEmail(email)) return { ok: false, error: "Las cuentas @qualita.studio son del equipo, no de clientes." };
  if (password.length < MIN_PASSWORD) return { ok: false, error: `La contraseña tiene que tener al menos ${MIN_PASSWORD} caracteres.` };

  const admin = createAdminClient();
  const { data: client } = await admin.from("intranet_clients").select("id, name").eq("id", clientId).maybeSingle();
  if (!client) return { ok: false, error: "No se encontró el cliente." };

  // Auth es compartido con el otro app: si el mail ya existe no se reutiliza,
  // porque habría que pisarle la contraseña a alguien que ya la tiene.
  const { data: created, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: client.name },
  });
  if (error || !created.user) {
    const exists = error?.status === 422 || /already/i.test(error?.message ?? "");
    return { ok: false, error: exists ? "Ese mail ya tiene una cuenta. Usá otro." : "No se pudo crear el usuario." };
  }
  const userId = created.user.id;

  // on_auth_user_created_intranet le crea un perfil de equipo activo a todo
  // usuario nuevo. Una cuenta de cliente no puede tenerlo: pasaría las políticas
  // de "perfil activo" y leería datos de otros clientes.
  const { error: profileError } = await admin.from("intranet_profiles").delete().eq("id", userId);
  const { error: linkError } = profileError
    ? { error: profileError }
    : await admin.from("intranet_client_users").insert({ user_id: userId, client_id: clientId, email });

  if (profileError || linkError) {
    // Sin el vínculo (o con el perfil de equipo) la cuenta no sirve y es un
    // riesgo: se borra el usuario recién creado.
    console.error("[admin] createClientAccount", profileError ?? linkError);
    await admin.auth.admin.deleteUser(userId);
    // 23505: todavía está el unique de una cuenta por empresa.
    const oneOnly = linkError?.code === "23505";
    return {
      ok: false,
      error: oneOnly
        ? `Para sumarle otra cuenta a ${client.name} falta correr docs/sql/2026-10-19-varias-cuentas-por-cliente.sql en Supabase.`
        : "No se pudo crear la cuenta. ¿Corriste docs/sql/2026-09-25-cuentas-clientes.sql?",
    };
  }
  await storeClientPassword(userId, password);

  revalidatePath("/admin/cuentas");
  return { ok: true, error: null };
}

export async function setClientAccountPassword(userId: string, password: string): Promise<ActionResult> {
  if (!(await requireAdmin())) return { ok: false, error: "Solo un administrador puede cambiar contraseñas." };
  if (password.length < MIN_PASSWORD) return { ok: false, error: `La contraseña tiene que tener al menos ${MIN_PASSWORD} caracteres.` };
  if (!(await clientAccount(userId))) return { ok: false, error: "No es una cuenta de cliente." };

  const { error } = await createAdminClient().auth.admin.updateUserById(userId, { password });
  if (error) return { ok: false, error: "No se pudo cambiar la contraseña." };
  await storeClientPassword(userId, password);
  return { ok: true, error: null };
}

// Contraseña actual de una cuenta de cliente (la copia cifrada que guarda la
// intranet). Las cuentas anteriores a guardarlas no la tienen: hay que generar una.
export type RevealResult = { ok: true; password: string } | { ok: false; error: string; canReset: boolean };

export async function revealClientAccountPassword(userId: string): Promise<RevealResult> {
  if (!(await requireAdmin())) return { ok: false, error: "Solo un administrador puede ver contraseñas.", canReset: false };
  if (!(await clientAccount(userId))) return { ok: false, error: "No es una cuenta de cliente.", canReset: false };

  const stored = await readClientPassword(userId);
  if (stored.state === "ok") return { ok: true, password: stored.password };
  return {
    ok: false,
    canReset: stored.state !== "missing-table",
    error:
      stored.state === "missing-table"
        ? "Para poder ver contraseñas falta correr docs/sql/2026-10-19-claves-clientes.sql en Supabase."
        : stored.state === "unreadable"
          ? "La contraseña guardada no se puede leer (cambió la clave de cifrado). Generá una nueva."
          : "Esta cuenta es anterior a que se guardaran las contraseñas, así que no hay una para mostrar. Generá una nueva y desde ahí vas a poder verla cuando quieras.",
  };
}

// Desactivar corta el acceso en el acto: intranet_my_client_id() deja de
// devolver su empresa, así que la RLS ya no le muestra nada aunque tenga sesión.
export async function setClientAccountActive(userId: string, active: boolean): Promise<ActionResult> {
  if (!(await requireAdmin())) return { ok: false, error: "Solo un administrador puede cambiar cuentas." };

  const { data, error } = await createAdminClient()
    .from("intranet_client_users")
    .update({ active: active === true })
    .eq("user_id", userId)
    .select("user_id");
  if (error || !data?.length) return { ok: false, error: "No se pudo guardar el cambio." };

  revalidatePath("/admin/cuentas");
  return { ok: true, error: null };
}

// Borra el usuario de Auth (la fila de intranet_client_users cae en cascada).
export async function deleteClientAccount(userId: string): Promise<ActionResult> {
  if (!(await requireAdmin())) return { ok: false, error: "Solo un administrador puede borrar cuentas." };
  if (!(await clientAccount(userId))) return { ok: false, error: "No es una cuenta de cliente." };

  const { error } = await createAdminClient().auth.admin.deleteUser(userId);
  if (error) return { ok: false, error: "No se pudo borrar la cuenta." };

  revalidatePath("/admin/cuentas");
  return { ok: true, error: null };
}
