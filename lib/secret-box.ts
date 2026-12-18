// Cifrado simétrico para secretos que la intranet tiene que volver a leer (token
// de un MCP, contraseña de aplicación de WordPress). Solo server.
//
// AES-256-GCM con una clave derivada de ESBIRROS_SECRETS_KEY o, si no está, de la
// service_role (el secreto más fuerte del server), separada por propósito. Si la
// clave cambia, lo guardado deja de leerse y hay que volver a cargarlo.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

function key(purpose: string) {
  const secret = process.env.ESBIRROS_SECRETS_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret) throw new Error("Falta la clave para cifrar secretos.");
  return createHash("sha256").update(`intranet-${purpose}:${secret}`).digest();
}

export function seal(purpose: string, text: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(purpose), iv);
  const data = Buffer.concat([cipher.update(text, "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), data].map((b) => b.toString("base64")).join(".");
}

// null si no se puede leer (otra clave, valor roto).
export function unseal(purpose: string, value: string): string | null {
  try {
    const [iv, tag, data] = value.split(".").map((p) => Buffer.from(p, "base64"));
    const decipher = createDecipheriv("aes-256-gcm", key(purpose), iv!);
    decipher.setAuthTag(tag!);
    return Buffer.concat([decipher.update(data!), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}
