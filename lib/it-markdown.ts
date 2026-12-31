import { TaskItem, TaskList } from "@tiptap/extension-list";
import { Markdown } from "@tiptap/markdown";
import StarterKit from "@tiptap/starter-kit";
import { Marked } from "marked";

// Descripción de un ticket: en pantalla es texto con formato (Tiptap) y en la base,
// Markdown en la misma columna de texto de siempre. Las descripciones viejas, de texto
// plano, se leen igual. Aparte de lib/it-plan.ts para no cargar el editor con la tabla.

// El editor no tiene tablas (al leerlas se perderían) y un texto seguido de "---" no es un
// título: los dos quedan como texto. `breaks`: cada salto de línea se respeta.
const asText = () => undefined;
const marked = new Marked({ gfm: true, breaks: true, tokenizer: { table: asText, lheading: asText } });

export const planExtensions = [
  StarterKit.configure({ heading: { levels: [1, 2, 3] }, link: { defaultProtocol: "https" } }),
  TaskList,
  TaskItem.configure({ nested: true, a11y: { checkboxLabel: (node) => `Hecho: ${node.textContent || "ítem vacío"}` } }),
  Markdown.configure({ marked: marked as never, markedOptions: { gfm: true, breaks: true } }),
];
