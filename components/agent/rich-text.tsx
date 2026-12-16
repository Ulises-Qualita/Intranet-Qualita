// Render del markdown acotado que escribe el agente: párrafos, listas, títulos,
// negrita y código. Sin librería: el prompt le pide justamente ese subconjunto,
// y una dependencia de markdown completo traería tablas y HTML crudo que en una
// burbuja de 380px no entran ni conviene renderizar.
import { Fragment, type ReactNode } from "react";

// Convierte una referencia (p. ej. "C12", una conversación en la solapa
// Conversaciones) en algo clickeable; null deja el texto como está.
type RefRenderer = (id: string, key: string) => ReactNode | null;

// **negrita** y `código`, sin anidar. Se parte por los dos delimitadores a la vez
// para no tener que recorrer el texto dos veces.
function inline(text: string, key: string, refs?: RefRenderer): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).flatMap((part, i): ReactNode[] => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return [<b key={`${key}-${i}`}>{inline(part.slice(2, -2), `${key}-${i}b`, refs)}</b>];
    }
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return [<code key={`${key}-${i}`}>{part.slice(1, -1)}</code>];
    }
    if (refs) {
      return part.split(/\b(C\d{1,4})\b/g).map((piece, j) =>
        j % 2 ? (refs(piece, `${key}-${i}-${j}`) ?? <Fragment key={`${key}-${i}-${j}`}>{piece}</Fragment>) : <Fragment key={`${key}-${i}-${j}`}>{piece}</Fragment>,
      );
    }
    return [<Fragment key={`${key}-${i}`}>{part}</Fragment>];
  });
}

type Block = { type: "p" | "h" | "ul" | "ol" | "hr"; lines: string[] } | { type: "table"; lines: string[]; rows: string[][] };

// Celdas de una fila de tabla de markdown ("| a | b |").
const cells = (line: string) =>
  line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((c) => c.trim());

// Agrupa las líneas en bloques. Las listas se cortan con la primera línea que no
// sea un ítem, así un párrafo pegado abajo no se come dentro de la lista.
function parse(markdown: string): Block[] {
  const blocks: Block[] = [];

  for (const raw of markdown.split("\n")) {
    const line = raw.trimEnd();
    const bullet = line.match(/^\s*[-*•]\s+(.*)$/);
    const numbered = line.match(/^\s*\d+[.)]\s+(.*)$/);
    const heading = line.match(/^#{1,6}\s+(.*)$/);
    const last = blocks.at(-1);

    // El prompt pide no usar tablas, pero si llega una se muestra como lista (una
    // fila por ítem): en crudo eran renglones de "| a | b |" que no entran en el panel.
    if (/^\s*\|.*\|\s*$/.test(line)) {
      if (/^[\s|:-]+$/.test(line)) continue; // la fila separadora |---|---|
      if (last?.type === "table") last.rows.push(cells(line));
      else blocks.push({ type: "table", lines: [line], rows: [cells(line)] });
      continue;
    }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
      blocks.push({ type: "hr", lines: [line] });
      continue;
    }

    if (!line.trim()) {
      // Una línea en blanco cierra el bloque abierto.
      if (last) blocks.push({ type: "p", lines: [] });
      continue;
    }
    if (heading) {
      blocks.push({ type: "h", lines: [heading[1]] });
      continue;
    }
    if (bullet) {
      if (last?.type === "ul") last.lines.push(bullet[1]);
      else blocks.push({ type: "ul", lines: [bullet[1]] });
      continue;
    }
    if (numbered) {
      if (last?.type === "ol") last.lines.push(numbered[1]);
      else blocks.push({ type: "ol", lines: [numbered[1]] });
      continue;
    }
    const text = line.replace(/^\s*>\s?/, "");
    if (last?.type === "p" && last.lines.length) last.lines.push(text);
    else blocks.push({ type: "p", lines: [text] });
  }

  return blocks.filter((b) => b.lines.length);
}

export function RichText({ children, refs }: { children: string; refs?: RefRenderer }) {
  return (
    <>
      {parse(children).map((block, i) => {
        if (block.type === "h") return <h4 key={i}>{inline(block.lines[0], `h${i}`, refs)}</h4>;
        if (block.type === "p") return <p key={i}>{inline(block.lines.join(" "), `p${i}`, refs)}</p>;
        if (block.type === "hr") return <hr key={i} />;
        if (block.type === "table") {
          // La primera fila son los títulos: cada fila sigue como "**primera**: título valor · …".
          const [head, ...rows] = block.rows.length > 1 ? block.rows : [[], ...block.rows];
          return (
            <ul key={i}>
              {rows.map((row, j) => {
                const [first, ...rest] = row;
                const detail = rest
                  .map((cell, k) => (cell && head[k + 1] ? `${head[k + 1]} ${cell}` : cell))
                  .filter(Boolean)
                  .join(" · ");
                return <li key={j}>{inline(detail ? `**${first}**: ${detail}` : first, `t${i}-${j}`, refs)}</li>;
              })}
            </ul>
          );
        }
        const List = block.type === "ul" ? "ul" : "ol";
        return (
          <List key={i}>
            {block.lines.map((line, j) => (
              <li key={j}>{inline(line, `l${i}-${j}`, refs)}</li>
            ))}
          </List>
        );
      })}
    </>
  );
}
