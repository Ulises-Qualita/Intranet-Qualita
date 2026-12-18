// Las conexiones de los esbirros son URLs que carga el equipo y que el server
// después llama. Para que no sirvan para llegar a la red interna del server:
// solo https, sin usuario en la URL, sin IPs privadas ni nombres locales.
// (No cubre un DNS que resuelva a una IP privada: es una herramienta interna y
// la carga alguien del equipo.)

const PRIVATE_V4 = [/^10\./, /^127\./, /^0\./, /^169\.254\./, /^192\.168\./, /^172\.(1[6-9]|2\d|3[01])\./, /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./];

export function safeUrl(raw: string): URL | string {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return "La dirección no es válida.";
  }
  if (url.protocol !== "https:") return "La dirección tiene que empezar con https://.";
  if (url.username || url.password) return "La dirección no puede llevar usuario ni contraseña.";
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal") || !host.includes(".")) {
    return "La dirección tiene que ser pública.";
  }
  if (host.includes(":")) return "Usá el nombre del sitio, no una IP.";
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host) && PRIVATE_V4.some((r) => r.test(host))) return "La dirección tiene que ser pública.";
  url.hash = "";
  return url;
}

// fetch con tope de tiempo y sin seguir redirecciones a otro lado sin mirar.
export async function guardedFetch(url: URL, init: RequestInit & { timeoutMs?: number } = {}) {
  const { timeoutMs = 20_000, ...rest } = init;
  const res = await fetch(url, { ...rest, redirect: "manual", signal: AbortSignal.timeout(timeoutMs), cache: "no-store" });
  if (res.status >= 300 && res.status < 400) {
    const to = res.headers.get("location");
    const next = to ? safeUrl(new URL(to, url).toString()) : "sin destino";
    if (typeof next === "string" || next.host !== url.host) throw new Error("El sitio redirige a otra dirección.");
    return fetch(next, { ...rest, redirect: "manual", signal: AbortSignal.timeout(timeoutMs), cache: "no-store" });
  }
  return res;
}
