"use client";

// pdf.js, compartido por el recorte del manual (logo-from-pdf.tsx) y los logos en PDF
// (logo-tone.ts). Se carga solo cuando hace falta.
let pdfjs: Promise<typeof import("pdfjs-dist")> | null = null;
export function loadPdfjs() {
  pdfjs ??= import("pdfjs-dist").then((lib) => {
    lib.GlobalWorkerOptions.workerPort = new Worker(new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url), { type: "module" });
    return lib;
  });
  return pdfjs;
}
