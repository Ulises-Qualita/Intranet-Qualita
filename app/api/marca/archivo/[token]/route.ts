import { serveBrandFile } from "@/lib/brand-file";

// Un PDF pesado puede tardar en bajar entero.
export const maxDuration = 300;

// Archivo del manual de marca que vive en Drive: el token firmado lo arma BrandView (lib/brand-file.ts).
export async function GET(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return serveBrandFile(request, token);
}
