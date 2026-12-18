// Lo que recuerda un esbirro de un cliente: para verlo y borrarlo desde el chat
// (nada de la memoria queda oculto para el equipo).
import { NextResponse, type NextRequest } from "next/server";
import { esbirroScope } from "@/lib/esbirros/access";
import { deleteMemoryFile, listMemory } from "@/lib/esbirros/memory";
import { memoryPath } from "@/lib/esbirros/memory-fs";

export const dynamic = "force-dynamic";

async function scopeOf(request: NextRequest) {
  const p = request.nextUrl.searchParams;
  return esbirroScope(p.get("esbirro"), p.get("cliente"));
}

export async function GET(request: NextRequest) {
  const scope = await scopeOf(request);
  if (!scope) return NextResponse.json({ error: "No tenés acceso a ese cliente." }, { status: 403 });
  const files = await listMemory(scope.esbirro, scope.client.id);
  return NextResponse.json({ files: files ?? [], missing: files === null });
}

export async function DELETE(request: NextRequest) {
  const scope = await scopeOf(request);
  if (!scope) return NextResponse.json({ error: "No tenés acceso a ese cliente." }, { status: 403 });
  let path: string;
  try {
    path = memoryPath(request.nextUrl.searchParams.get("ruta"));
  } catch {
    return NextResponse.json({ error: "Ruta no válida." }, { status: 400 });
  }
  await deleteMemoryFile(scope.esbirro, scope.client.id, path);
  return NextResponse.json({ ok: true });
}
