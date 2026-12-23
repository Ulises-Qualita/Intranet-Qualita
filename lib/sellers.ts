// Vendedores de Disegno Milano: quién recibe las consultas de la web y de Meta. Los
// datos viven en n8n; la intranet los lee y los cambia por app/api/vendedores. Sin
// imports de server: lo usan la ruta, la pantalla y la barra de solapas.

// Único cliente que tiene la solapa (lib/client-nav.ts) y la ruta.
export const SELLERS_CLIENT = "disegno-milano";

export type SellerGroup = "particular" | "profesional";

export type Seller = {
  id: number;
  nombre: string;
  email: string;
  whatsapp: string;
  // Informativo ("Particulares", "Venta online"…), puede venir vacío. No define qué
  // recibe: eso son los dos interruptores, y cualquiera puede prender los dos.
  equipo: string;
  particular: boolean;
  profesional: boolean;
  orden: number;
  actualizado: string;
};

// Respuesta de n8n, y la de la ruta cuando falla antes de llegar a n8n.
export type SellersResponse = { ok: true; vendedores: Seller[] } | { ok: false; error: string };

export type SellerChange = { id: number; particular?: boolean; profesional?: boolean };

// Body del POST, validado: solo los campos conocidos, o el motivo del rechazo.
export function parseSellerChange(raw: unknown): { change: SellerChange } | { error: string } {
  const body = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  if (typeof body.id !== "number" || !Number.isInteger(body.id)) return { error: "Falta el id del vendedor o no es un número." };
  const change: SellerChange = { id: body.id };
  for (const group of ["particular", "profesional"] as const) {
    const value = body[group];
    if (value === undefined) continue;
    if (typeof value !== "boolean") return { error: `El campo "${group}" tiene que ser verdadero o falso.` };
    change[group] = value;
  }
  if (change.particular === undefined && change.profesional === undefined) return { error: "No hay ningún cambio para guardar." };
  return { change };
}

// "5491156228882" → "+54 9 11 5622-8882". Fuera de Buenos Aires el largo del código
// de área varía, así que el número va sin partir. Lo que no se reconoce queda igual.
export function formatWhatsapp(raw: string) {
  const digits = raw.replace(/\D/g, "");
  const ba = digits.match(/^54911(\d{4})(\d{4})$/);
  if (ba) return `+54 9 11 ${ba[1]}-${ba[2]}`;
  const ar = digits.match(/^549(\d{10})$/);
  if (ar) return `+54 9 ${ar[1]}`;
  return digits ? `+${digits}` : raw;
}

// Por equipo (en el orden de su primer vendedor; sin equipo, al final) y, adentro, por `orden`.
export function sortByTeam(sellers: Seller[]) {
  const sorted = [...sellers].sort((a, b) => a.orden - b.orden);
  const teams = [...new Set(sorted.map((s) => s.equipo))].filter(Boolean);
  const rank = (s: Seller) => (s.equipo ? teams.indexOf(s.equipo) : teams.length);
  return sorted.sort((a, b) => rank(a) - rank(b));
}

// Quién recibe un grupo, por nombre de pila; el completo si hay dos que se llaman igual.
export function receivers(sellers: Seller[], group: SellerGroup) {
  const first = (s: Seller) => s.nombre.trim().split(/\s+/)[0];
  return sellers
    .filter((s) => s[group])
    .map((s) => (sellers.some((o) => o.id !== s.id && first(o) === first(s)) ? s.nombre : first(s)))
    .join(", ");
}
