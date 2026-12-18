// Memoria de un esbirro en un cliente (intranet_esbirro_memories). Solo server,
// service_role: llamar después de esbirroScope (lib/esbirros/access.ts).
//
// La comparte todo el equipo que ve ese cliente: lo que Webo aprendió del sitio
// de un cliente con una persona lo sabe también con la siguiente.
import type { MemoryFile } from "../esbirros-shared";
import { createAdminClient, isMissingTable } from "../supabase/server";
import { MemoryError, MemoryFs } from "./memory-fs";

const TABLE = "intranet_esbirro_memories";

type Row = { path: string; content: string; updated_at: string };

// null = falta la tabla.
export async function listMemory(esbirro: string, clientId: string): Promise<MemoryFile[] | null> {
  const { data, error } = await createAdminClient()
    .from(TABLE)
    .select("path, content, updated_at")
    .eq("esbirro", esbirro)
    .eq("client_id", clientId)
    .order("path")
    .returns<Row[]>();
  if (error) {
    if (isMissingTable(error)) return null;
    throw error;
  }
  return (data ?? []).map((r) => ({ path: r.path, content: r.content, updatedAt: r.updated_at }));
}

export async function deleteMemoryFile(esbirro: string, clientId: string, path: string) {
  const { error } = await createAdminClient().from(TABLE).delete().eq("esbirro", esbirro).eq("client_id", clientId).eq("path", path);
  if (error && !isMissingTable(error)) throw error;
}

// Un manejador por request: carga la memoria una vez y guarda cada cambio.
export async function memoryHandler(esbirro: string, clientId: string, userId: string) {
  const files = await listMemory(esbirro, clientId).catch(() => null);
  const available = files !== null;
  const fs = new MemoryFs(new Map((files ?? []).map((f) => [f.path, f.content])));
  const db = createAdminClient();

  return {
    available,
    async run(input: Record<string, unknown>): Promise<string> {
      if (!available) return "Error: la memoria todavía no está habilitada en la intranet.";
      const before = fs.changes.length;
      let result: string;
      try {
        result = fs.run(input);
      } catch (e) {
        return `Error: ${e instanceof MemoryError ? e.message : "no se pudo usar la memoria."}`;
      }
      for (const change of fs.changes.slice(before)) {
        const { error } =
          change.type === "put"
            ? await db.from(TABLE).upsert(
                { esbirro, client_id: clientId, path: change.path, content: change.content, updated_by: userId, updated_at: new Date().toISOString() },
                { onConflict: "esbirro,client_id,path" },
              )
            : await db.from(TABLE).delete().eq("esbirro", esbirro).eq("client_id", clientId).eq("path", change.path);
        if (error) {
          console.error("[esbirros] memoria", error);
          return "Error: no se pudo guardar en la memoria.";
        }
      }
      return result;
    },
  };
}
