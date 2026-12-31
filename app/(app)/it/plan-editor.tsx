"use client";

import { Placeholder } from "@tiptap/extensions";
import { type Editor, EditorContent, useEditor, useEditorState } from "@tiptap/react";
import { useState } from "react";
import { planExtensions } from "@/lib/it-markdown";
import { PLAN_MAX } from "@/lib/it-plan";

const LEVELS = [1, 2, 3] as const;
type Level = (typeof LEVELS)[number];

type Tool = {
  label: string;
  keys?: string;
  icon: React.ReactNode;
  on: (e: Editor) => boolean;
  run: (e: Editor) => void;
};

const line = (d: string) => (
  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d={d} />
  </svg>
);

const TOOLS: Tool[][] = [
  [
    { label: "Negrita", keys: "Ctrl+B", icon: <b>B</b>, on: (e) => e.isActive("bold"), run: (e) => e.chain().focus().toggleBold().run() },
    { label: "Cursiva", keys: "Ctrl+I", icon: <i>I</i>, on: (e) => e.isActive("italic"), run: (e) => e.chain().focus().toggleItalic().run() },
    { label: "Subrayado", keys: "Ctrl+U", icon: <u>U</u>, on: (e) => e.isActive("underline"), run: (e) => e.chain().focus().toggleUnderline().run() },
    { label: "Tachado", icon: <s>S</s>, on: (e) => e.isActive("strike"), run: (e) => e.chain().focus().toggleStrike().run() },
  ],
  [
    {
      label: "Lista con casillas",
      icon: line("M10 6h11M10 17h11M3 6l1.6 1.6L7.5 4.5M3.5 14.5h4v4h-4z"),
      on: (e) => e.isActive("taskList"),
      run: (e) => e.chain().focus().toggleTaskList().run(),
    },
    {
      label: "Lista con viñetas",
      icon: line("M9 6h12M9 12h12M9 18h12M4 6h.01M4 12h.01M4 18h.01"),
      on: (e) => e.isActive("bulletList"),
      run: (e) => e.chain().focus().toggleBulletList().run(),
    },
    {
      label: "Lista numerada",
      icon: line("M10 6h11M10 12h11M10 18h11M4 4l1.2-.6V9M3.5 15.2c.6-1.3 2.6-1 2.6.4 0 1.2-2.6 2-2.6 3.4h2.8"),
      on: (e) => e.isActive("orderedList"),
      run: (e) => e.chain().focus().toggleOrderedList().run(),
    },
    { label: "Cita", icon: line("M5 5v14M10 8h10M10 12h10M10 16h6"), on: (e) => e.isActive("blockquote"), run: (e) => e.chain().focus().toggleBlockquote().run() },
  ],
];

function Toolbar({ editor }: { editor: Editor }) {
  const { level, active } = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      level: LEVELS.find((l) => e.isActive("heading", { level: l })) ?? 0,
      active: TOOLS.flat().filter((t) => t.on(e)).map((t) => t.label),
    }),
  });

  return (
    <div className="it-tools" role="group" aria-label="Formato de la descripción">
      <select
        aria-label="Tamaño del texto"
        value={level}
        onChange={(e) => {
          const next = Number(e.target.value);
          const chain = editor.chain().focus();
          (next ? chain.setHeading({ level: next as Level }) : chain.setParagraph()).run();
        }}
      >
        <option value={0}>Texto</option>
        <option value={1}>Título grande</option>
        <option value={2}>Título mediano</option>
        <option value={3}>Título chico</option>
      </select>
      {TOOLS.map((group, i) => (
        <span key={i}>
          {group.map((t) => (
            <button
              key={t.label}
              type="button"
              aria-label={t.label}
              aria-pressed={active.includes(t.label)}
              title={t.keys ? `${t.label} (${t.keys})` : t.label}
              // Sin esto el botón se lleva el foco y se pierde lo seleccionado.
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => t.run(editor)}
            >
              {t.icon}
            </button>
          ))}
        </span>
      ))}
    </div>
  );
}

// Descripción con formato. Entra y sale en Markdown; si se deshace todo, devuelve el texto
// tal como estaba, para que el ticket no figure con cambios.
export default function PlanEditor({ initial, onChange }: { initial: string | null; onChange: (markdown: string | null) => void }) {
  const [length, setLength] = useState(initial?.length ?? 0);
  // El documento como se abrió, contra el que se compara.
  const [start, setStart] = useState<Editor["state"]["doc"] | null>(null);
  const editor = useEditor({
    extensions: [...planExtensions, Placeholder.configure({ placeholder: "Qué hay que hacer y por qué" })],
    content: initial ?? "",
    contentType: "markdown",
    immediatelyRender: false,
    editorProps: { attributes: { class: "it-doc", role: "textbox", "aria-multiline": "true", "aria-label": "Descripción" } },
    onCreate: ({ editor: e }) => setStart(e.state.doc),
    onUpdate: ({ editor: e }) => {
      const text = start?.eq(e.state.doc) ? initial : e.isEmpty ? null : e.getMarkdown().trim() || null;
      setLength(text?.length ?? 0);
      onChange(text);
    },
  });

  if (!editor) return null;
  return (
    <>
      <Toolbar editor={editor} />
      <EditorContent editor={editor} />
      {length > PLAN_MAX.description && (
        <p className="form-error" role="status">
          La descripción es muy larga: {length} de {PLAN_MAX.description} caracteres, contando el formato.
        </p>
      )}
    </>
  );
}
