// Archivos del manual de marca que viven en Drive, con link firmado. Solo server.
// Los sirven /api/marca/archivo/[token] (equipo) y /mi-empresa/marca/archivo/[token]
// (cuenta del cliente: proxy.ts no la deja salir de /mi-empresa). El link lo arma
// el server al dibujar el manual, después de validar el acceso.
import { DriveError, fetchMedia, fetchMediaRange, fetchThumbnail } from "./drive";
import { brandToken, verifyBrandToken } from "./drive-thumb";

// Imágenes más pesadas que esto se muestran con la vista previa de Drive a 2000 px
// (nítida y liviana); la descarga baja siempre el original.
const HEAVY = 600 * 1024;
const PREVIEW = 2000;

export function brandFileUrls(id: string, fileName: string, mimeType: string | null, size: number | null, internal: boolean) {
  const file = `${internal ? "/api/marca/archivo" : "/mi-empresa/marca/archivo"}/${brandToken(id)}`;
  const raster = /^image\/(?!svg)/.test(mimeType ?? "") || /\.(png|jpe?g|webp|hei[cf]|tiff?)$/i.test(fileName);
  const preview = raster && ((size ?? 0) > HEAVY || /hei[cf]|tiff?$/i.test(`${mimeType ?? ""} ${fileName}`));
  return { file, view: preview ? `${file}?v=1` : file };
}

const SAFE = /^(image\/(png|jpeg|webp|gif|svg\+xml)|application\/pdf|font\/[\w-]+)$/;

export async function serveBrandFile(request: Request, token: string) {
  const id = verifyBrandToken(token);
  if (!id) return new Response("Link vencido o inválido", { status: 403 });
  const url = new URL(request.url);
  const name = url.searchParams.get("download");
  const headers = new Headers({ "Cache-Control": "private, max-age=3600", "X-Content-Type-Options": "nosniff" });
  try {
    if (url.searchParams.has("v") && !name) {
      const thumb = await fetchThumbnail(id, PREVIEW);
      if (thumb) {
        headers.set("Content-Type", thumb.headers.get("content-type") ?? "image/jpeg");
        return new Response(thumb.body, { headers });
      }
    }
    // pdf.js pide el PDF por tramos; el resto baja entero.
    const range = request.headers.get("range");
    const res = range && !name ? await fetchMediaRange(id, range) : await fetchMedia(id);
    if (res.status === 416) {
      return new Response(null, { status: 416, headers: { "Content-Range": res.headers.get("content-range") ?? "bytes */*" } });
    }
    if (!res.ok) return new Response("No se pudo leer el archivo de Drive", { status: res.status === 404 ? 404 : 502 });
    const type = (res.headers.get("content-type") ?? "").split(";")[0];
    headers.set("Content-Type", SAFE.test(type) ? type : "application/octet-stream");
    headers.set("Accept-Ranges", "bytes");
    // Un SVG puede traer scripts: abierto suelto, no corre nada.
    if (type === "image/svg+xml") headers.set("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox");
    if (name) {
      const clean = name.slice(0, 200);
      headers.set("Content-Disposition", `attachment; filename="${clean.replace(/[^\x20-\x7e]|"/g, "_")}"; filename*=UTF-8''${encodeURIComponent(clean)}`);
    }
    for (const h of ["content-range", "content-length"]) {
      const value = res.headers.get(h);
      if (value && !res.headers.get("content-encoding")) headers.set(h, value);
    }
    return new Response(res.body, { status: res.status, headers });
  } catch (e) {
    console.error("[marca] archivo de Drive", id, e);
    return new Response("No se pudo leer el archivo de Drive", { status: e instanceof DriveError && e.status === 404 ? 404 : 502 });
  }
}
