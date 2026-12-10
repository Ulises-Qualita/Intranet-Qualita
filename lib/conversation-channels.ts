// Por dónde llega cada conversación (solapa Conversaciones). Client-safe.
//
// Pedido del usuario (2026-12-10): cuatro canales. Los links del formulario web y
// de los perfiles de Instagram y Facebook abren WhatsApp con un mensaje
// precargado ("Hola! Me contacto desde la web de Arteplac.", "...desde el perfil
// de Instagram de Arteplac"); todo lo demás es WhatsApp directo. Lo clasifica el
// código, no Claude: el primer mensaje del cliente con un texto precargado. Un
// mensaje directo de Instagram (chat con origen instagram_business en Kommo)
// cuenta como Instagram.
export const CHANNELS = [
  { id: "web", label: "Formulario web" },
  { id: "instagram", label: "Perfil de Instagram" },
  { id: "facebook", label: "Perfil de Facebook" },
  { id: "whatsapp", label: "WhatsApp directo" },
] as const;

export type ChannelId = (typeof CHANNELS)[number]["id"];

export const channelLabel = (id: string) => CHANNELS.find((c) => c.id === id)?.label ?? id;

const normalize = (text: string) =>
  text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\s+/g, " ");

// Variantes vistas en Arteplac: "desde la web de Arteplac.", "desde la web.
// *Showroom:* ..." (formulario con datos) y "desd la web" (typo de un link).
const PREFILLED: { channel: ChannelId; re: RegExp }[] = [
  { channel: "web", re: /contacto desde? (la |el )?(pagina |sitio )?web/ },
  { channel: "instagram", re: /contacto desde? (el )?(perfil de )?instagram/ },
  { channel: "facebook", re: /contacto desde? (el )?(perfil de )?facebook/ },
];

// El canal de un mensaje precargado, o null si es un mensaje cualquiera.
export function prefilledChannel(text: string | null | undefined): ChannelId | null {
  if (!text) return null;
  const t = normalize(text);
  return PREFILLED.find((p) => p.re.test(t))?.channel ?? null;
}

// Para filtrar en la base solo los mensajes que pueden ser precargados.
export const PREFILLED_HINT = "%contacto des%";

// Canal de una conversación: el precargado si lo hubo; si no, el origen del chat.
export function channelOf(prefilled: ChannelId | null | undefined, origin: string | null): ChannelId {
  if (prefilled) return prefilled;
  if (origin?.startsWith("instagram")) return "instagram";
  if (origin?.startsWith("facebook")) return "facebook";
  return "whatsapp";
}
