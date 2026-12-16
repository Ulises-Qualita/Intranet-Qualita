// Para preseleccionar la propiedad o el contenedor del cliente: compara textos sin
// tildes, mayúsculas ni símbolos, y el dominio sin www.
export const norm = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");

export function hostOf(url: string | null | undefined) {
  if (!url) return null;
  try {
    return new URL(url.startsWith("http") ? url : `https://${url}`).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return null;
  }
}

// Lo primero que coincida: el dominio de la web del cliente, si no su nombre.
export function suggest<T>(
  items: T[],
  client: { name: string; website: string | null },
  texts: (item: T) => string[],
  domains: (item: T) => string[] = () => [],
): T | null {
  const host = hostOf(client.website);
  if (host) {
    const byHost = items.find((i) => domains(i).some((d) => hostOf(d) === host));
    if (byHost) return byHost;
  }
  const name = norm(client.name);
  const label = host ? norm(host.split(".")[0]) : null;
  if (!name && !label) return null;
  return items.find((i) => texts(i).some((t) => (name && norm(t).includes(name)) || (label && norm(t).includes(label)))) ?? null;
}
