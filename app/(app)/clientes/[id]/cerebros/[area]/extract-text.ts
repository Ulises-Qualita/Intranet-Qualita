// Texto de un archivo de reunión o documento, sacado en el navegador (así al
// server solo viaja el texto, sin subir el archivo). Markdown, texto y CSV tal
// cual; .vtt / .srt sin las marcas de tiempo; Word con mammoth; PDF con pdf.js;
// PowerPoint (.pptx) leyendo el texto de cada diapositiva del zip.

const ext = (name: string) => name.toLowerCase().split(".").pop() ?? "";

// "00:01:02.000 --> 00:01:05.000", números de cue y el encabezado WEBVTT afuera.
function stripCaptions(text: string) {
  return text
    .split(/\r?\n/)
    .filter(
      (line) =>
        !/^WEBVTT/.test(line) &&
        !/-->/.test(line) &&
        !/^\d+$/.test(line.trim()) &&
        !/^NOTE\b/.test(line),
    )
    .map((line) => line.replace(/<\/?v[^>]*>/g, "").trim())
    .filter(Boolean)
    .join("\n");
}

async function pdfText(file: File) {
  const lib = await import("pdfjs-dist");
  lib.GlobalWorkerOptions.workerPort ??= new Worker(
    new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url),
    { type: "module" },
  );
  const task = lib.getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
  });
  const doc = await task.promise;
  const pages: string[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const content = await (await doc.getPage(i)).getTextContent();
    pages.push(
      content.items
        .map((it) => ("str" in it ? it.str + (it.hasEOL ? "\n" : " ") : ""))
        .join(""),
    );
  }
  await task.destroy();
  return pages.join("\n\n");
}

// Un .pptx es un zip: cada diapositiva es ppt/slides/slideN.xml y el texto va en
// los <a:t>. Lector mínimo del directorio central (sin librerías); las entradas
// comprimidas se abren con DecompressionStream.
async function pptxText(file: File) {
  const buf = new Uint8Array(await file.arrayBuffer());
  const view = new DataView(buf.buffer);
  const bad = () =>
    new Error(
      "El PowerPoint no se pudo leer. Exportalo como PDF y probá de nuevo.",
    );
  let end = -1;
  for (
    let i = buf.length - 22;
    i >= Math.max(0, buf.length - 22 - 65_535);
    i--
  ) {
    if (view.getUint32(i, true) === 0x06054b50) {
      end = i;
      break;
    }
  }
  if (end < 0) throw bad();
  const slides: { n: number; method: number; size: number; offset: number }[] =
    [];
  let at = view.getUint32(end + 16, true);
  for (let i = view.getUint16(end + 10, true); i > 0; i--) {
    if (view.getUint32(at, true) !== 0x02014b50) throw bad();
    const nameLength = view.getUint16(at + 28, true);
    const name = new TextDecoder().decode(
      buf.subarray(at + 46, at + 46 + nameLength),
    );
    const m = name.match(/^ppt\/slides\/slide(\d+)\.xml$/);
    if (m)
      slides.push({
        n: Number(m[1]),
        method: view.getUint16(at + 10, true),
        size: view.getUint32(at + 20, true),
        offset: view.getUint32(at + 42, true),
      });
    at +=
      46 +
      nameLength +
      view.getUint16(at + 30, true) +
      view.getUint16(at + 32, true);
  }
  if (!slides.length) throw bad();
  const texts: string[] = [];
  for (const slide of slides.sort((a, b) => a.n - b.n)) {
    const start =
      slide.offset +
      30 +
      view.getUint16(slide.offset + 26, true) +
      view.getUint16(slide.offset + 28, true);
    const data = buf.subarray(start, start + slide.size);
    let xml: string;
    if (slide.method === 0) xml = new TextDecoder().decode(data);
    else if (slide.method === 8)
      xml = await new Response(
        new Blob([data])
          .stream()
          .pipeThrough(new DecompressionStream("deflate-raw")),
      ).text();
    else throw bad();
    // Un párrafo por <a:p>, con el texto de sus <a:t>.
    const paragraphs = xml
      .split(/<\/a:p>/)
      .map((p) =>
        [...p.matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((t) => t[1]).join(""),
      )
      .map((p) =>
        p
          .replace(/&lt;/g, "<")
          .replace(/&gt;/g, ">")
          .replace(/&quot;/g, '"')
          .replace(/&apos;/g, "'")
          .replace(/&amp;/g, "&")
          .trim(),
      )
      .filter(Boolean);
    if (paragraphs.length)
      texts.push(`Diapositiva ${slide.n}\n${paragraphs.join("\n")}`);
  }
  return texts.join("\n\n");
}

export async function meetingFileText(file: File): Promise<string> {
  const kind = ext(file.name);
  if (kind === "md" || kind === "txt" || kind === "csv") return file.text();
  if (kind === "pptx") return pptxText(file);
  if (kind === "vtt" || kind === "srt") return stripCaptions(await file.text());
  if (kind === "docx") {
    const mammoth = await import("mammoth");
    return (
      await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() })
    ).value;
  }
  if (kind === "pdf") return pdfText(file);
  throw new Error(
    "Ese tipo de archivo no se puede leer. Usá .md, .txt, .docx, .pdf, .csv o .pptx.",
  );
}
