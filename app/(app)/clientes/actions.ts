"use server";

import { revalidatePath, revalidateTag } from "next/cache";
import { getAreaSession } from "@/lib/auth";
import { isClientStatus } from "@/lib/client-status";
import { applyTabChange, isTabKey, tabInZone, type TabZone } from "@/lib/client-tabs";
import { crmProviderLabel, isCrmProvider } from "@/lib/crm-shared";
import { deleteCrmSecrets, getCrmSecrets, saveCrmSecrets, syncCrmClient } from "@/lib/crm-sync";
import { driveErrorMessage, getItem, isDriveId, isInside } from "@/lib/drive";
import { getAdsAccount, googleAdsErrorMessage, normalizeCustomerId } from "@/lib/google-ads";
import { clearGadsData } from "@/lib/google-ads-sync";
import { CONNECT_PAGES, isIntegration } from "@/lib/integrations";
import { LOGO_MAX_BYTES, LOGO_TYPES, LOGOS_BUCKET, LOGOS_TAG } from "@/lib/logos";
import { deleteMetaSecrets, getAdAccount, getMetaSecrets, saveMetaSecrets } from "@/lib/meta";
import { NOTION_TICKETS_TAG, getPageRef, notionErrorMessage } from "@/lib/notion";
import {
  BANNER_MAX_BYTES,
  BANNER_TYPES,
  BANNERS_BUCKET,
  type BannerPosition,
  type PortalPhase,
  type PortalValidator,
  parseBannerPosition,
  parsePhase,
  parsePortal,
} from "@/lib/portal";
import { MEETINGS_TAG } from "@/lib/calendar";
import { GSC_TAG, listGscSites, searchConsoleErrorMessage } from "@/lib/search-console";
import { GA4_TAG, ga4ErrorMessage, isGa4Property, listGa4Properties } from "@/lib/ga4";
import { GTM_TAG, gtmErrorMessage, isGtmPath, listGtmContainers } from "@/lib/gtm";
import { BILLING_GOAL_MAX, parseBillingGoals } from "@/lib/billing-goals";
import { KommoError, kommoAccount, normalizeKommoUrl } from "@/lib/kommo";
import { normalizeOdooUrl, odooLogin } from "@/lib/odoo";
import { readSalesSheet, salesSheetConfigured, sheetIdFrom } from "@/lib/sales-sheet";
import { createAdminClient, createClient } from "@/lib/supabase/server";

export type FormState = { ok: boolean; error: string | null };

const NO_ACCESS: FormState = { ok: false, error: "No tenés acceso para gestionar clientes." };

// Área Clientes y, además, que el cliente sea visible para el usuario: un miembro
// solo ve los que tiene asignados (la RLS de intranet_clients decide). Hace falta
// en las acciones que después escriben con service_role (secrets, Storage), que
// no pasan por esa RLS.
async function canManageClient(clientId: string): Promise<boolean> {
  if (!(await getAreaSession("clientes"))) return false;
  const supabase = await createClient();
  const { data } = await supabase.from("intranet_clients").select("id").eq("id", clientId).maybeSingle();
  return !!data;
}

const slugify = (value: string) =>
  value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);

type ClientFields = { name: string; sector: string | null; website: string | null };

function readClientFields(formData: FormData): ClientFields | string {
  const name = String(formData.get("name") ?? "").trim();
  const sector = String(formData.get("sector") ?? "").trim();
  const website = String(formData.get("website") ?? "")
    .trim()
    .replace(/^https?:\/\//i, "")
    .replace(/\/+$/, "");

  if (name.length < 2) return "Ingresá el nombre del cliente.";
  if (name.length > 120) return "El nombre es demasiado largo.";
  if (sector.length > 160) return "El rubro es demasiado largo.";
  if (website && !/^[a-z0-9.-]+\.[a-z]{2,}(\/\S*)?$/i.test(website)) return "La web no parece válida (ej.: marca.com).";

  return { name, sector: sector || null, website: website || null };
}

const dbError = (code: string | undefined, fallback: string) => {
  if (code === "42501") return "No tenés permisos para esta acción.";
  // CHECK violado: casi siempre es un proveedor nuevo que la base todavía no acepta.
  if (code === "23514") return "La base rechazó el valor. Puede faltar correr la migración de docs/sql/.";
  return fallback;
};

export type CreateClientResult = { ok: true; clientId: string; slug: string } | { ok: false; error: string };

export async function addClient(formData: FormData): Promise<CreateClientResult> {
  const session = await getAreaSession("clientes");
  if (!session) return { ok: false, error: NO_ACCESS.error! };

  const fields = readClientFields(formData);
  if (typeof fields === "string") return { ok: false, error: fields };

  const status = formData.get("status");
  if (!isClientStatus(status)) return { ok: false, error: "Elegí un estado válido." };

  // Cada miembro ve solo sus clientes asignados (docs/sql/2026-10-20-clientes-asignados.sql),
  // así que los slugs ocupados se buscan con service_role: si no, chocaría con
  // el de un cliente que no ve.
  const admin = createAdminClient();
  const base = slugify(fields.name) || "cliente";
  const { data: taken } = await admin.from("intranet_clients").select("slug").like("slug", `${base}%`);
  const used = new Set((taken ?? []).map((r) => r.slug));
  let slug = base;
  for (let n = 2; used.has(slug); n++) slug = `${base}-${n}`;

  // Sesión del usuario: la RLS de intranet_clients tiene la última palabra. Sin
  // .select(): el cliente recién creado todavía no tiene asignados, así que la
  // RLS no lo deja leer hasta asignar a quien lo crea.
  const supabase = await createClient();
  const id = crypto.randomUUID();
  const { error } = await supabase.from("intranet_clients").insert({ id, ...fields, slug, status });
  if (error) return { ok: false, error: dbError(error.code, "No se pudo crear el cliente.") };

  // Un admin ve todos; a un miembro se lo asigna para que pueda ver lo que creó.
  // Service_role: la RLS de asignaciones solo deja asignar en clientes que uno ya ve.
  if (session.profile?.role !== "admin") {
    const { error: assignError } = await admin.from("intranet_client_assignments").insert({ client_id: id, user_id: session.user.id });
    if (assignError) return { ok: false, error: "Se creó el cliente, pero no se pudo asignártelo. Pedile a un admin que lo haga." };
  }

  revalidatePath("/", "layout");
  return { ok: true, clientId: id, slug };
}

export async function updateClient(clientId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  if (!(await canManageClient(clientId))) return NO_ACCESS;

  const fields = readClientFields(formData);
  if (typeof fields === "string") return { ok: false, error: fields };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("intranet_clients")
    .update({ ...fields, updated_at: new Date().toISOString() })
    .eq("id", clientId)
    .select("id");

  if (error || !data?.length) return { ok: false, error: dbError(error?.code, "No se pudieron guardar los cambios.") };

  revalidatePath("/", "layout");
  return { ok: true, error: null };
}

export async function setClientStatus(clientId: string, status: string): Promise<FormState> {
  if (!(await canManageClient(clientId))) return NO_ACCESS;
  if (!isClientStatus(status)) return { ok: false, error: "Estado inválido." };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("intranet_clients")
    .update({ status, updated_at: new Date().toISOString() })
    .eq("id", clientId)
    .select("id");

  if (error || !data?.length) return { ok: false, error: dbError(error?.code, "No se pudo cambiar el estado.") };

  revalidatePath("/", "layout");
  return { ok: true, error: null };
}

export async function setClientAssignee(clientId: string, userId: string, assigned: boolean): Promise<FormState> {
  if (!(await getAreaSession("clientes"))) return NO_ACCESS;

  const supabase = await createClient();
  const { error } = assigned
    ? await supabase
        .from("intranet_client_assignments")
        .upsert({ client_id: clientId, user_id: userId }, { onConflict: "client_id,user_id", ignoreDuplicates: true })
    : await supabase.from("intranet_client_assignments").delete().eq("client_id", clientId).eq("user_id", userId);

  if (error) return { ok: false, error: dbError(error.code, "No se pudo actualizar el acceso al cliente.") };

  revalidatePath("/", "layout");
  return { ok: true, error: null };
}

// Activa o desactiva una solapa del cliente para el equipo o para la cuenta del
// cliente. Se lee y se reescribe la lista de esa fila: dos clics seguidos sobre
// solapas distintas no se pisan porque cada uno parte de lo que hay guardado.
export async function setClientTab(clientId: string, zone: TabZone, tab: string, visible: boolean): Promise<FormState> {
  if (!(await canManageClient(clientId))) return NO_ACCESS;
  if ((zone !== "team" && zone !== "client") || !isTabKey(tab) || !tabInZone(tab, zone)) {
    return { ok: false, error: "Solapa inválida." };
  }

  const supabase = await createClient();
  const { data: row, error: readError } = await supabase
    .from("intranet_clients")
    .select("hidden_tabs")
    .eq("id", clientId)
    .maybeSingle<{ hidden_tabs: unknown }>();
  if (readError?.code === "42703") return { ok: false, error: "Falta correr docs/sql/2026-09-28-solapas-cliente.sql en Supabase." };
  if (readError || !row) return { ok: false, error: dbError(readError?.code, "No se encontró el cliente.") };

  const hidden = applyTabChange(row.hidden_tabs, zone, tab, visible);

  const { data, error } = await supabase
    .from("intranet_clients")
    .update({ hidden_tabs: hidden, updated_at: new Date().toISOString() })
    .eq("id", clientId)
    .select("id");
  if (error || !data?.length) return { ok: false, error: dbError(error?.code, "No se pudo guardar el cambio.") };

  revalidatePath("/", "layout");
  return { ok: true, error: null };
}

// El archivo va directo del navegador a Storage con una URL firmada, así no pasa
// por el límite de body de las Server Actions. Acá solo se valida y se firma.
export async function createLogoUpload(
  clientId: string,
  file: { type: string; size: number },
): Promise<{ ok: true; path: string; token: string } | { ok: false; error: string }> {
  if (!(await getAreaSession("clientes"))) return { ok: false, error: NO_ACCESS.error! };
  if (!LOGO_TYPES.includes(file.type)) return { ok: false, error: "Subí un PNG, JPG o WebP." };
  if (file.size > LOGO_MAX_BYTES) return { ok: false, error: "El logo no puede pesar más de 2 MB." };

  // Confirmar que el cliente existe y es visible para el usuario.
  const supabase = await createClient();
  const { data: client } = await supabase.from("intranet_clients").select("id").eq("id", clientId).maybeSingle();
  if (!client) return { ok: false, error: "Cliente no encontrado." };

  const { data, error } = await createAdminClient()
    .storage.from(LOGOS_BUCKET)
    .createSignedUploadUrl(clientId, { upsert: true });
  if (error || !data) return { ok: false, error: "No se pudo preparar la subida." };

  return { ok: true, path: data.path, token: data.token };
}

export async function logoUploaded(): Promise<void> {
  if (!(await getAreaSession("clientes"))) return;
  revalidateTag(LOGOS_TAG, { expire: 0 });
  revalidatePath("/", "layout");
}

export async function removeLogo(clientId: string): Promise<FormState> {
  if (!(await canManageClient(clientId))) return NO_ACCESS;

  const { error } = await createAdminClient().storage.from(LOGOS_BUCKET).remove([clientId]);
  if (error) return { ok: false, error: "No se pudo quitar el logo." };

  revalidateTag(LOGOS_TAG, { expire: 0 });
  revalidatePath("/", "layout");
  return { ok: true, error: null };
}

// Tablas que cuelgan de intranet_clients, en orden de borrado.
const CLIENT_CHILD_TABLES = [
  "intranet_client_assignments",
  "intranet_client_integrations",
  "intranet_integration_secrets",
  "intranet_tasks",
  "intranet_meta_daily",
  "intranet_meta_ads",
  "intranet_crm_snapshot",
  "intranet_leads",
];

// Borrado definitivo: solo admins. Usa service_role (tras validar el rol) porque
// intranet_integration_secrets no es visible con la sesión del usuario.
export async function deleteClient(clientId: string, confirmation: string): Promise<FormState> {
  const session = await getAreaSession("clientes");
  if (session?.profile?.role !== "admin") {
    return { ok: false, error: "Solo un administrador puede borrar clientes." };
  }

  const admin = createAdminClient();

  // El texto de confirmación se valida también acá: el botón deshabilitado no alcanza.
  const { data: client } = await admin.from("intranet_clients").select("name").eq("id", clientId).maybeSingle();
  if (!client) return { ok: false, error: "No se encontró el cliente." };
  if (confirmation !== `BORRAR ${client.name}`) {
    return { ok: false, error: "El texto de confirmación no coincide." };
  }

  for (const table of CLIENT_CHILD_TABLES) {
    const { error } = await admin.from(table).delete().eq("client_id", clientId);
    if (error) return { ok: false, error: "No se pudieron borrar los datos asociados al cliente." };
  }

  const { data, error } = await admin.from("intranet_clients").delete().eq("id", clientId).select("id");
  if (error || !data?.length) return { ok: false, error: "No se pudo borrar el cliente." };

  await admin.storage.from(LOGOS_BUCKET).remove([clientId]);

  revalidateTag(LOGOS_TAG, { expire: 0 });
  revalidatePath("/", "layout");
  return { ok: true, error: null };
}

// Conecta o desconecta una integración del cliente (intranet_client_integrations).
// Guarda la referencia de la cuenta; la sincronización de datos corre aparte.
export async function setIntegration(
  clientId: string,
  provider: string,
  change: { connected: boolean; accountRef?: string },
): Promise<FormState> {
  if (!(await canManageClient(clientId))) return NO_ACCESS;
  if (!isIntegration(provider)) return { ok: false, error: "Integración inválida." };
  // Estos tienen pantalla propia: no se conectan escribiendo la referencia a mano.
  if (change.connected && provider in CONNECT_PAGES) {
    return { ok: false, error: CONNECT_PAGES[provider as keyof typeof CONNECT_PAGES].manualError };
  }

  const accountRef = (change.accountRef ?? "").trim();
  if (change.connected && accountRef.length < 2) return { ok: false, error: "Completá los datos de la cuenta." };
  if (accountRef.length > 200) return { ok: false, error: "La referencia de la cuenta es demasiado larga." };

  const now = new Date().toISOString();
  const result = await writeIntegration(
    clientId,
    provider,
    change.connected
      ? { connected: true, account_ref: accountRef, connected_at: now, updated_at: now }
      : { connected: false, connected_at: null, updated_at: now },
  );
  // Al desconectar Meta se descarta también el token de Facebook.
  if (result.ok && provider === "meta") await deleteMetaSecrets(clientId);
  // Ídem con las credenciales del CRM.
  if (result.ok && provider === "crm" && !change.connected) await deleteCrmSecrets(clientId);
  // Ídem con las métricas guardadas de Google Ads.
  if (result.ok && provider === "google_ads" && !change.connected) await clearGadsData(clientId);
  // La carpeta de Guías estaba dentro de la de Drive: sin Drive, se descarta.
  if (result.ok && provider === "drive" && !change.connected) await clearGuidesFolder(clientId);
  // Al desconectar Notion cambian los tickets visibles: se descarta el cache.
  if (result.ok && provider === "notion") revalidateTag(NOTION_TICKETS_TAG, { expire: 0 });
  return result;
}

// Paso final del login con Facebook: vincula la cuenta publicitaria elegida,
// verificando que el token guardado tenga acceso a ella.
export async function connectMetaAccount(clientId: string, accountId: string): Promise<FormState> {
  if (!(await canManageClient(clientId))) return NO_ACCESS;
  if (!/^act_\d+$/.test(accountId)) return { ok: false, error: "Elegí una cuenta publicitaria." };

  const secrets = await getMetaSecrets(clientId);
  if (!secrets) return { ok: false, error: "La sesión de Facebook venció. Volvé a iniciar sesión." };

  let account;
  try {
    account = await getAdAccount(secrets.access_token, accountId);
  } catch {
    return { ok: false, error: "Tu usuario de Facebook no tiene acceso a esa cuenta publicitaria." };
  }

  const now = new Date().toISOString();
  const result = await writeIntegration(clientId, "meta", {
    connected: true,
    account_ref: account.id,
    connected_at: now,
    updated_at: now,
  });
  if (result.ok) await saveMetaSecrets(clientId, { ...secrets, account_name: account.name });
  return result;
}

async function writeIntegration(clientId: string, provider: string, values: Record<string, unknown>): Promise<FormState> {
  const supabase = await createClient();
  const { data: existing, error: readError } = await supabase
    .from("intranet_client_integrations")
    .select("id")
    .eq("client_id", clientId)
    .eq("provider", provider)
    .maybeSingle();
  if (readError) return { ok: false, error: dbError(readError.code, "No se pudo leer la integración.") };

  const { error } = existing
    ? await supabase.from("intranet_client_integrations").update(values).eq("id", existing.id)
    : await supabase.from("intranet_client_integrations").insert({ client_id: clientId, provider, ...values });

  if (error) return { ok: false, error: dbError(error.code, "No se pudo guardar la integración.") };

  revalidatePath("/", "layout");
  return { ok: true, error: null };
}

// Vincula el cliente con una página de la database de Proyectos de Notion.
// Se valida contra Notion que la página exista antes de guardarla.
export async function connectNotionProject(clientId: string, pageId: string): Promise<FormState> {
  if (!(await canManageClient(clientId))) return NO_ACCESS;
  if (!pageId) return { ok: false, error: "Elegí un proyecto de Notion." };

  let project;
  try {
    project = await getPageRef(pageId);
  } catch (e) {
    console.error("[notion] connectNotionProject", e);
    return { ok: false, error: notionErrorMessage(e) };
  }

  const now = new Date().toISOString();
  const result = await writeIntegration(clientId, "notion", {
    connected: true,
    account_ref: project.id,
    connected_at: now,
    updated_at: now,
  });
  // El cliente nuevo cambia qué tickets se muestran: hay que releer Notion.
  if (result.ok) revalidateTag(NOTION_TICKETS_TAG, { expire: 0 });
  return result;
}

// Vincula el cliente con su carpeta de Google Drive. Se valida contra Drive que
// la carpeta exista y que la cuenta de Drive la vea antes de guardarla.
export async function connectDriveFolder(clientId: string, folderId: string): Promise<FormState> {
  if (!(await canManageClient(clientId))) return NO_ACCESS;
  if (!isDriveId(folderId)) return { ok: false, error: "Elegí una carpeta de Drive." };

  try {
    const folder = await getItem(folderId);
    if (!folder.isFolder) return { ok: false, error: "Eso no es una carpeta." };
  } catch (e) {
    return { ok: false, error: driveErrorMessage(e) };
  }

  const now = new Date().toISOString();
  const result = await writeIntegration(clientId, "drive", {
    connected: true,
    account_ref: folderId,
    connected_at: now,
    updated_at: now,
  });
  // La carpeta de Guías se eligió dentro de la anterior: con otra carpeta de Drive
  // ya no estaría adentro, así que se vuelve a elegir.
  if (result.ok) await clearGuidesFolder(clientId);
  return result;
}

// Vincula el cliente con su propiedad de Search Console (solapa SEO). Se valida
// que la propiedad esté en la cuenta del estudio antes de guardarla.
export async function connectSearchConsoleSite(clientId: string, siteUrl: string): Promise<FormState> {
  if (!(await canManageClient(clientId))) return NO_ACCESS;
  if (!siteUrl || siteUrl.length > 300) return { ok: false, error: "Elegí una propiedad de Search Console." };

  try {
    revalidateTag(GSC_TAG, { expire: 0 });
    if (!(await listGscSites()).some((s) => s.siteUrl === siteUrl))
      return { ok: false, error: "Esa propiedad no está en la cuenta de Search Console del estudio." };
  } catch (e) {
    return { ok: false, error: searchConsoleErrorMessage(e) };
  }

  const now = new Date().toISOString();
  return writeIntegration(clientId, "search_console", {
    connected: true,
    account_ref: siteUrl,
    connected_at: now,
    updated_at: now,
  });
}

// Vincula el cliente con su propiedad de GA4 (solapa GA4). Se valida que esté
// entre las que ve el usuario del estudio.
export async function connectGa4Property(clientId: string, property: string): Promise<FormState> {
  if (!(await canManageClient(clientId))) return NO_ACCESS;
  if (!isGa4Property(property)) return { ok: false, error: "Elegí una propiedad de GA4." };
  try {
    revalidateTag(GA4_TAG, { expire: 0 });
    if (!(await listGa4Properties()).some((p) => p.property === property))
      return { ok: false, error: "Esa propiedad no está en la cuenta de Analytics del estudio." };
  } catch (e) {
    return { ok: false, error: ga4ErrorMessage(e) };
  }
  const now = new Date().toISOString();
  return writeIntegration(clientId, "ga4", { connected: true, account_ref: property, connected_at: now, updated_at: now });
}

// Vincula el cliente con su contenedor de GTM (solapa GTM). La lista sale de lo
// guardado (la API de GTM tiene poca cuota): no se descarta antes de validar.
export async function connectGtmContainer(clientId: string, path: string): Promise<FormState> {
  if (!(await canManageClient(clientId))) return NO_ACCESS;
  if (!isGtmPath(path)) return { ok: false, error: "Elegí un contenedor de GTM." };
  try {
    if (!(await listGtmContainers()).some((c) => c.path === path))
      return { ok: false, error: "Ese contenedor no está en la cuenta de Tag Manager del estudio." };
  } catch (e) {
    return { ok: false, error: gtmErrorMessage(e) };
  }
  const now = new Date().toISOString();
  return writeIntegration(clientId, "gtm", { connected: true, account_ref: path, connected_at: now, updated_at: now });
}

// Elige (o quita, con null) la carpeta de la solapa Guías. Tiene que estar dentro
// de la carpeta de Drive del cliente: es la misma regla de acceso de Drive.
export async function setGuidesFolder(clientId: string, folderId: string | null): Promise<FormState> {
  if (!(await canManageClient(clientId))) return NO_ACCESS;
  if (folderId !== null && !isDriveId(folderId)) return { ok: false, error: "Elegí una carpeta de Drive." };

  const supabase = await createClient();
  if (folderId) {
    const { data: drive } = await supabase
      .from("intranet_client_integrations")
      .select("connected, account_ref")
      .eq("client_id", clientId)
      .eq("provider", "drive")
      .maybeSingle<{ connected: boolean; account_ref: string | null }>();
    if (!drive?.connected || !isDriveId(drive.account_ref)) {
      return { ok: false, error: "Primero vinculá la carpeta de Drive del cliente." };
    }
    try {
      if (!(await isInside(drive.account_ref, folderId))) {
        return { ok: false, error: "La carpeta tiene que estar dentro de la carpeta de Drive del cliente." };
      }
      if (!(await getItem(folderId)).isFolder) return { ok: false, error: "Eso no es una carpeta." };
    } catch (e) {
      return { ok: false, error: driveErrorMessage(e) };
    }
  }

  const { data, error } = await supabase
    .from("intranet_clients")
    .update({ guides_folder: folderId, updated_at: new Date().toISOString() })
    .eq("id", clientId)
    .select("id");
  if (error?.code === "42703") return { ok: false, error: "Falta correr docs/sql/2026-10-30-carpeta-guias.sql en Supabase." };
  if (error || !data?.length) return { ok: false, error: dbError(error?.code, "No se pudo guardar la carpeta.") };

  revalidatePath("/", "layout");
  return { ok: true, error: null };
}

// Sin la columna todavía (migración sin correr) no hay nada que borrar.
async function clearGuidesFolder(clientId: string) {
  const supabase = await createClient();
  const { error } = await supabase.from("intranet_clients").update({ guides_folder: null }).eq("id", clientId);
  if (error && error.code !== "42703") console.error("[guias] limpiar carpeta", clientId, error);
}

// Vincula la cuenta de Google Ads del cliente. Se valida contra la API que la
// cuenta cuelgue de la MCC del estudio y no sea una MCC.
export async function connectGoogleAdsAccount(clientId: string, customerId: string): Promise<FormState> {
  if (!(await canManageClient(clientId))) return NO_ACCESS;
  const id = normalizeCustomerId(customerId);
  if (!id) return { ok: false, error: "Elegí una cuenta de Google Ads." };

  try {
    if (!(await getAdsAccount(id))) return { ok: false, error: "Esa cuenta no está bajo la MCC del estudio." };
  } catch (e) {
    return { ok: false, error: googleAdsErrorMessage(e) };
  }

  const now = new Date().toISOString();
  const result = await writeIntegration(clientId, "google_ads", {
    connected: true,
    account_ref: id,
    connected_at: now,
    updated_at: now,
  });
  // Lo guardado era de la cuenta anterior; la vista hace el backfill de la nueva.
  if (result.ok) await clearGadsData(clientId);
  return result;
}

// Fuerza una lectura fresca de Notion sin esperar a que venza el cache.
export async function refreshNotion(): Promise<FormState> {
  if (!(await getAreaSession("tareas"))) return { ok: false, error: "No tenés acceso a las tareas." };
  revalidateTag(NOTION_TICKETS_TAG, { expire: 0 });
  revalidatePath("/", "layout");
  return { ok: true, error: null };
}

// Conecta el CRM del cliente. Cada cliente puede usar uno distinto: el proveedor
// y sus credenciales se guardan del lado server, nunca vuelven al navegador.
// Antes de guardar se prueba la conexión contra el CRM.
export async function connectCrm(clientId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  if (!(await canManageClient(clientId))) return NO_ACCESS;

  const provider = String(formData.get("provider") ?? "");
  if (!isCrmProvider(provider)) return { ok: false, error: "Elegí un CRM de la lista." };

  if (provider === "kommo") return connectKommo(clientId, formData);

  const db = String(formData.get("db") ?? "").trim();
  const username = String(formData.get("username") ?? "").trim();
  const apiKey = String(formData.get("apiKey") ?? "").trim();
  if (!db || !username || !apiKey) return { ok: false, error: "Completá base de datos, usuario y clave de API." };

  let credentials;
  try {
    credentials = { url: normalizeOdooUrl(String(formData.get("url") ?? "")), db, username, apiKey };
  } catch {
    return { ok: false, error: "La dirección de Odoo no es válida (ej.: https://empresa.odoo.com)." };
  }

  // Probar antes de guardar: así el error se ve acá y no en el próximo sync.
  try {
    await odooLogin(credentials);
  } catch (e) {
    console.error("[crm] connectCrm", e);
    return { ok: false, error: e instanceof Error ? e.message : "No se pudo conectar con Odoo." };
  }

  await saveCrmSecrets(clientId, { provider, odoo: credentials });

  const now = new Date().toISOString();
  const result = await writeIntegration(clientId, "crm", {
    connected: true,
    account_ref: `${crmProviderLabel(provider)} · ${db}`,
    connected_at: now,
    updated_at: now,
  });
  // Primera lectura del CRM para que la vista no arranque vacía.
  if (result.ok) await syncCrmClient(clientId);
  return result;
}

// Kommo: cuenta + token de larga duración de una integración privada.
async function connectKommo(clientId: string, formData: FormData): Promise<FormState> {
  const token = String(formData.get("token") ?? "").trim();
  if (!token) return { ok: false, error: "Pegá el token de larga duración de Kommo." };

  let credentials;
  try {
    credentials = { url: normalizeKommoUrl(String(formData.get("account") ?? "")), token };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "La cuenta de Kommo no es válida." };
  }

  // Probar antes de guardar: así el error se ve acá y no en el próximo sync.
  let account;
  try {
    account = await kommoAccount(credentials);
  } catch (e) {
    console.error("[crm] connectKommo", e);
    return { ok: false, error: e instanceof KommoError ? e.message : "No se pudo conectar con Kommo." };
  }

  await saveCrmSecrets(clientId, { provider: "kommo", kommo: credentials });

  const now = new Date().toISOString();
  const result = await writeIntegration(clientId, "crm", {
    connected: true,
    account_ref: `Kommo · ${account}`,
    connected_at: now,
    updated_at: now,
  });
  if (!result.ok) return result;

  // Primera lectura del CRM. Si falla, la conexión queda guardada y el motivo se
  // ve en la pantalla (sync_error), pero conviene decirlo acá también.
  const sync = await syncCrmClient(clientId);
  return sync.ok ? result : { ok: false, error: `Conectado, pero no se pudieron leer los leads: ${sync.error}` };
}

// Etapas del CRM que cuentan como venta ganada. El pipeline de cada cliente sigue
// después del cierre (producción, entrega), así que no alcanza con lo que el CRM
// marca como ganado: lo define el equipo por cliente.
// `byAmount`: además, todo lead con Presupuesto cargado cuenta como venta (won_by_amount).
export async function setCrmWonStages(clientId: string, stages: string[], byAmount = false): Promise<FormState> {
  if (!(await canManageClient(clientId))) return NO_ACCESS;

  const secrets = await getCrmSecrets(clientId);
  if (!secrets) return { ok: false, error: "El cliente no tiene un CRM conectado." };

  // Solo etapas que el CRM informó: evita guardar nombres que no existen.
  const known = new Set(secrets.stage_order ?? []);
  await saveCrmSecrets(clientId, {
    ...secrets,
    won_stages: stages.filter((s) => known.has(s)),
    won_by_amount: byAmount || undefined,
  });

  // Cambia el estado de cada oportunidad: hay que recalcularlo.
  const result = await syncCrmClient(clientId);
  if (!result.ok) return { ok: false, error: result.error ?? "No se pudo releer el CRM." };

  revalidatePath("/", "layout");
  return { ok: true, error: null };
}

// Listas de etapas del CRM que usa el Ciclo de venta: las que significan
// oportunidad perdida aunque el CRM la deje abierta (lost_stages) y las que
// atiende un bot (bot_stages, no van en la tabla por etapa). No cambian nada de lo
// guardado, así que no hace falta releer el CRM.
export async function setCrmStageList(
  clientId: string,
  list: "lost_stages" | "bot_stages" | "advanced_stages",
  stages: string[],
): Promise<FormState> {
  if (list !== "lost_stages" && list !== "bot_stages" && list !== "advanced_stages")
    return { ok: false, error: "Lista desconocida." };
  if (!(await canManageClient(clientId))) return NO_ACCESS;

  const secrets = await getCrmSecrets(clientId);
  if (!secrets) return { ok: false, error: "El cliente no tiene un CRM conectado." };

  const known = new Set(secrets.stage_order ?? []);
  await saveCrmSecrets(clientId, { ...secrets, [list]: stages.filter((s) => known.has(s)) });
  revalidatePath("/", "layout");
  return { ok: true, error: null };
}

// Las ventas del cliente no se registran en el CRM (sales_off): nada cuenta como
// ganado ni trae monto, y las vistas muestran las ventas como pendientes.
// `milestone`: etapa que reemplaza a "Ganadas" (cuántas oportunidades llegaron a ella).
export async function setCrmSalesOff(clientId: string, off: boolean, milestone = ""): Promise<FormState> {
  if (!(await canManageClient(clientId))) return NO_ACCESS;

  const secrets = await getCrmSecrets(clientId);
  if (!secrets) return { ok: false, error: "El cliente no tiene un CRM conectado." };

  const known = new Set(secrets.stage_order ?? []);
  await saveCrmSecrets(clientId, {
    ...secrets,
    sales_off: off || undefined,
    milestone_stage: off && known.has(milestone) ? milestone : undefined,
  });

  // Cambia el estado y el monto de cada oportunidad: hay que releer.
  const result = await syncCrmClient(clientId);
  if (!result.ok) return { ok: false, error: result.error ?? "No se pudo releer el CRM." };

  revalidatePath("/", "layout");
  return { ok: true, error: null };
}

// Qué leads del CRM cuentan como oportunidad nueva: desde qué día el registro es
// completo y qué etapas quedan afuera (pruebas internas). Los contactos que ya
// estaban y los duplicados se detectan solos (crmExclusions en lib/crm-shared.ts).
export async function setCrmLeadBase(clientId: string, since: string, stages: string[]): Promise<FormState> {
  if (!(await canManageClient(clientId))) return NO_ACCESS;

  const secrets = await getCrmSecrets(clientId);
  if (!secrets) return { ok: false, error: "El cliente no tiene un CRM conectado." };
  if (since && (!/^\d{4}-\d{2}-\d{2}$/.test(since) || Number.isNaN(Date.parse(since)))) {
    return { ok: false, error: "La fecha no es válida." };
  }

  const known = new Set(secrets.stage_order ?? []);
  await saveCrmSecrets(clientId, {
    ...secrets,
    since: since || undefined,
    excluded_stages: stages.filter((s) => known.has(s)),
  });

  // Cambia qué oportunidades cuentan: hay que volver a marcarlas.
  const result = await syncCrmClient(clientId);
  if (!result.ok) return { ok: false, error: result.error ?? "No se pudo releer el CRM." };

  revalidatePath("/", "layout");
  return { ok: true, error: null };
}

// Planilla de Google Sheets con las ventas confirmadas (lib/sales-sheet.ts). Con
// ella, las ventas y la facturación del CRM salen de la planilla. Se lee antes de
// guardarla, así un link mal copiado o sin compartir se avisa acá.
export async function setCrmSalesSheet(clientId: string, link: string): Promise<FormState> {
  if (!(await canManageClient(clientId))) return NO_ACCESS;
  if (!salesSheetConfigured()) return { ok: false, error: "Falta configurar la cuenta de servicio de Google en el servidor." };

  const secrets = await getCrmSecrets(clientId);
  if (!secrets) return { ok: false, error: "El cliente no tiene un CRM conectado." };
  const id = sheetIdFrom(link);
  if (!id) return { ok: false, error: "Pegá el link de la planilla de Google Sheets." };

  let title: string;
  try {
    ({ title } = await readSalesSheet(id));
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "No se pudo leer la planilla." };
  }

  await saveCrmSecrets(clientId, {
    ...secrets,
    sales_sheet: { id, url: `https://docs.google.com/spreadsheets/d/${id}`, title },
    sales_error: null,
    sales_stats: undefined,
  });

  // Cambia qué oportunidades son ventas y de cuánto: hay que releer.
  const result = await syncCrmClient(clientId);
  if (!result.ok) return { ok: false, error: result.error ?? "No se pudo releer el CRM." };

  revalidatePath("/", "layout");
  const after = await getCrmSecrets(clientId);
  return after?.sales_error ? { ok: false, error: after.sales_error } : { ok: true, error: null };
}

// Deja de usar la planilla: las ventas vuelven a salir del CRM.
export async function removeCrmSalesSheet(clientId: string): Promise<FormState> {
  if (!(await canManageClient(clientId))) return NO_ACCESS;

  const secrets = await getCrmSecrets(clientId);
  if (!secrets) return { ok: false, error: "El cliente no tiene un CRM conectado." };

  const rest = { ...secrets };
  delete rest.sales_sheet;
  delete rest.sales_error;
  delete rest.sales_stats;
  delete rest.quotes_error;
  await saveCrmSecrets(clientId, rest);
  await createAdminClient().from("intranet_crm_sales").delete().eq("client_id", clientId);
  await createAdminClient().from("intranet_crm_quotes").delete().eq("client_id", clientId);
  await createAdminClient().from("intranet_crm_quote_details").delete().eq("client_id", clientId);

  const result = await syncCrmClient(clientId);
  if (!result.ok) return { ok: false, error: result.error ?? "No se pudo releer el CRM." };

  revalidatePath("/", "layout");
  return { ok: true, error: null };
}

// ---------- Objetivo de facturación (intranet_clients.billing_goals) ----------

// Objetivo en pesos de un mes (YYYY-MM). null lo borra y el mes vuelve a heredar
// el del último mes cargado antes. Con la sesión: la RLS vuelve a validar.
export async function saveBillingGoal(clientId: string, month: string, amount: number | null): Promise<FormState> {
  if (!(await getAreaSession("clientes"))) return NO_ACCESS;
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return { ok: false, error: "Mes inválido." };
  if (amount !== null && !(Number.isFinite(amount) && amount > 0 && amount < BILLING_GOAL_MAX))
    return { ok: false, error: "Ingresá un monto válido." };

  const supabase = await createClient();
  const { data: row, error: readError } = await supabase
    .from("intranet_clients")
    .select("billing_goals")
    .eq("id", clientId)
    .maybeSingle<{ billing_goals: unknown }>();
  if (readError?.code === "42703")
    return { ok: false, error: "Falta correr docs/sql/2026-11-02-objetivo-facturacion.sql en Supabase." };
  if (readError || !row) return { ok: false, error: dbError(readError?.code, "No se encontró el cliente.") };

  const goals = parseBillingGoals(row.billing_goals);
  if (amount === null) delete goals[month];
  else goals[month] = Math.round(amount);
  const { data, error } = await supabase
    .from("intranet_clients")
    .update({ billing_goals: goals, updated_at: new Date().toISOString() })
    .eq("id", clientId)
    .select("id");
  if (error || !data?.length) return { ok: false, error: dbError(error?.code, "No se pudo guardar el objetivo.") };

  revalidatePath("/", "layout");
  return { ok: true, error: null };
}

// ---------- Portal del cliente (intranet_clients.portal) ----------

const PORTAL_MISSING: FormState = { ok: false, error: "Falta correr docs/sql/2026-10-05-portal-intranet.sql en Supabase." };

// Lee, cambia y guarda el jsonb del portal con la sesión (la RLS vuelve a validar).
async function updatePortal(clientId: string, change: (portal: Record<string, unknown>) => void): Promise<FormState> {
  if (!(await getAreaSession("clientes"))) return NO_ACCESS;
  const supabase = await createClient();
  const { data: row, error: readError } = await supabase
    .from("intranet_clients")
    .select("portal")
    .eq("id", clientId)
    .maybeSingle<{ portal: Record<string, unknown> | null }>();
  if (readError?.code === "42703") return PORTAL_MISSING;
  if (readError || !row) return { ok: false, error: dbError(readError?.code, "No se encontró el cliente.") };

  const portal = { ...(row.portal ?? {}) };
  change(portal);
  const { data, error } = await supabase
    .from("intranet_clients")
    .update({ portal, updated_at: new Date().toISOString() })
    .eq("id", clientId)
    .select("id");
  if (error || !data?.length) return { ok: false, error: dbError(error?.code, "No se pudo guardar el portal.") };

  revalidatePath("/", "layout");
  return { ok: true, error: null };
}

// Responsable validador: lo carga el equipo a mano. Sin nombre se borra.
export async function savePortalValidator(clientId: string, validator: PortalValidator): Promise<FormState> {
  const clean = parsePortal({ validator }).validator;
  return updatePortal(clientId, (portal) => {
    if (clean) portal.validator = clean;
    else delete portal.validator;
  });
}

// Etapa del proyecto (la card del % del portal): en cuál está el cliente y cuánto
// lleva de ella. null la borra y la card no aparece. `stages` es la lista libre de
// antes, reemplazada por las tres etapas fijas: se limpia al guardar.
export async function savePortalPhase(clientId: string, phase: PortalPhase | null): Promise<FormState> {
  const clean = parsePhase(phase);
  return updatePortal(clientId, (portal) => {
    delete portal.stages;
    if (clean) portal.phase = clean;
    else delete portal.phase;
  });
}

// Banner: como el logo, va del navegador a Storage con una URL firmada.
export async function createBannerUpload(
  clientId: string,
  file: { type: string; size: number },
): Promise<{ ok: true; path: string; token: string } | { ok: false; error: string }> {
  if (!(await getAreaSession("clientes"))) return { ok: false, error: NO_ACCESS.error! };
  if (!BANNER_TYPES.includes(file.type)) return { ok: false, error: "Subí un PNG, JPG o WebP." };
  if (file.size > BANNER_MAX_BYTES) return { ok: false, error: "El banner no puede pesar más de 5 MB." };

  const supabase = await createClient();
  const { data: client } = await supabase.from("intranet_clients").select("id").eq("id", clientId).maybeSingle();
  if (!client) return { ok: false, error: "Cliente no encontrado." };

  const { data, error } = await createAdminClient()
    .storage.from(BANNERS_BUCKET)
    .createSignedUploadUrl(clientId, { upsert: true });
  if (error || !data) return { ok: false, error: "No se pudo preparar la subida. Puede faltar crear el bucket (docs/sql/2026-10-05-portal-intranet.sql)." };

  return { ok: true, path: data.path, token: data.token };
}

// Ya subido: se guarda cuándo, que es la versión que lleva la URL del banner, y
// qué parte se ve (la acomodada en "Editar portal" antes de subirlo).
export async function bannerUploaded(clientId: string, position: BannerPosition): Promise<FormState> {
  const clean = parseBannerPosition(position);
  return updatePortal(clientId, (portal) => {
    portal.banner = Date.now();
    portal.bannerPosition = clean;
  });
}

// Qué parte del banner ya subido se ve, elegida arrastrando la imagen en "Editar portal".
export async function saveBannerPosition(clientId: string, position: BannerPosition): Promise<FormState> {
  const clean = parseBannerPosition(position);
  return updatePortal(clientId, (portal) => {
    portal.bannerPosition = clean;
  });
}

export async function removeBanner(clientId: string): Promise<FormState> {
  const result = await updatePortal(clientId, (portal) => {
    delete portal.banner;
    delete portal.bannerPosition;
  });
  if (!result.ok) return result;
  await createAdminClient().storage.from(BANNERS_BUCKET).remove([clientId]);
  return result;
}

// Fuerza una lectura fresca de lo que el portal trae de afuera: los tickets de
// Notion y las reuniones de Google Calendar.
// Descarta lo guardado de Search Console y lo vuelve a leer (solapa SEO).
export async function refreshSearchConsole(): Promise<FormState> {
  if (!(await getAreaSession("clientes"))) return NO_ACCESS;
  revalidateTag(GSC_TAG, { expire: 0 });
  revalidatePath("/", "layout");
  return { ok: true, error: null };
}

// Descartan lo guardado de GA4 / GTM y lo vuelven a leer.
export async function refreshGa4(): Promise<FormState> {
  if (!(await getAreaSession("clientes"))) return NO_ACCESS;
  revalidateTag(GA4_TAG, { expire: 0 });
  revalidatePath("/", "layout");
  return { ok: true, error: null };
}

export async function refreshGtm(): Promise<FormState> {
  if (!(await getAreaSession("clientes"))) return NO_ACCESS;
  revalidateTag(GTM_TAG, { expire: 0 });
  revalidatePath("/", "layout");
  return { ok: true, error: null };
}

export async function refreshPortal(): Promise<FormState> {
  if (!(await getAreaSession("clientes"))) return NO_ACCESS;
  revalidateTag(NOTION_TICKETS_TAG, { expire: 0 });
  revalidateTag(MEETINGS_TAG, { expire: 0 });
  revalidatePath("/", "layout");
  return { ok: true, error: null };
}
