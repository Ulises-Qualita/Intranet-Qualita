// Lee un SSE de `data: {...}` y llama a onEvent con cada uno. Devuelve si llegó
// un evento de cierre (los endpoints cierran siempre con uno). Para el navegador.
export async function readEvents<E extends { type: string }>(res: Response, onEvent: (e: E) => void, closing: E["type"][]) {
  if (!res.ok || !res.body) throw new Error((await res.text().catch(() => "")) || "No se pudo conectar.");
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let closed = false;
  const handle = (chunk: string) => {
    const line = chunk.split("\n").find((l) => l.startsWith("data: "));
    if (!line) return;
    try {
      const event = JSON.parse(line.slice(6)) as E;
      if (closing.includes(event.type)) closed = true;
      onEvent(event);
    } catch {
      // Un evento ilegible se descarta.
    }
  };
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, "\n");
    const chunks = buffer.split("\n\n");
    buffer = chunks.pop() ?? "";
    chunks.forEach(handle);
  }
  buffer += decoder.decode();
  if (buffer.trim()) handle(buffer);
  return closed;
}
