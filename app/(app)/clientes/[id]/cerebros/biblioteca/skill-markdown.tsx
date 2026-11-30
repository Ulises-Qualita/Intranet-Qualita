import { Fragment, type ReactNode } from "react";

// Markdown de un SKILL.md como texto leído: títulos, listas (con casillas y
// sangría), código, tablas, citas y links. Todo sale como texto de React (nunca
// HTML crudo) y los links, solo http(s).

function inline(text: string): ReactNode[] {
  return text.split(/(`[^`]+`|\*\*[^*]+\*\*|\[[^\]]+\]\([^)\s]+\))/g).map((part, i) => {
    if (/^`[^`]+`$/.test(part)) return <code key={i}>{part.slice(1, -1)}</code>;
    if (/^\*\*[^*]+\*\*$/.test(part)) return <b key={i}>{inline(part.slice(2, -2))}</b>;
    const link = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(part);
    if (link) {
      return /^https?:\/\//i.test(link[2]) ? (
        <a key={i} href={link[2]} target="_blank" rel="noopener noreferrer">
          {link[1]}
        </a>
      ) : (
        <code key={i}>{link[1]}</code>
      );
    }
    return <Fragment key={i}>{part}</Fragment>;
  });
}

const ITEM = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;
const FENCE = /^\s*(```+|~~~+)/;
const DIVIDER = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;
const cells = (line: string) =>
  line
    .trim()
    .replace(/^\||\|$/g, "")
    .split("|")
    .map((c) => c.trim());

export function SkillMarkdown({ text }: { text: string }) {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const out: ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const key = i;
    const fence = FENCE.exec(line);
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);

    if (fence) {
      const code: string[] = [];
      for (i++; i < lines.length && !lines[i].trim().startsWith(fence[1]); i++) code.push(lines[i]);
      i++;
      out.push(<pre key={key}>{code.join("\n")}</pre>);
    } else if (heading) {
      const level = Math.min(heading[1].length, 4);
      const Tag = (["h3", "h4", "h5", "h6"] as const)[level - 1];
      out.push(
        <Tag key={key} className={`sk-h${level}`}>
          {inline(heading[2])}
        </Tag>,
      );
      i++;
    } else if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
      out.push(<hr key={key} />);
      i++;
    } else if (line.includes("|") && DIVIDER.test(lines[i + 1] ?? "")) {
      const head = cells(line);
      const rows: string[][] = [];
      for (i += 2; i < lines.length && lines[i].includes("|"); i++) rows.push(cells(lines[i]));
      out.push(
        <div key={key} className="sk-md-table">
          <table>
            <thead>
              <tr>
                {head.map((c, n) => (
                  <th key={n}>{inline(c)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, n) => (
                <tr key={n}>
                  {r.map((c, m) => (
                    <td key={m}>{inline(c)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
    } else if (ITEM.test(line)) {
      const items: { depth: number; mark: string; text: string }[] = [];
      for (; i < lines.length; i++) {
        const m = ITEM.exec(lines[i]);
        if (m) items.push({ depth: Math.min(Math.floor(m[1].replace(/\t/g, "  ").length / 2), 4), mark: m[2], text: m[3] });
        // Una línea con sangría sigue el ítem anterior.
        else if (/^\s+\S/.test(lines[i]) && !FENCE.test(lines[i])) items[items.length - 1].text += ` ${lines[i].trim()}`;
        else break;
      }
      out.push(
        <ul key={key}>
          {items.map((it, n) => {
            const box = /^\[([ xX])\]\s+(.*)$/.exec(it.text);
            const mark = box ? (box[1] === " " ? "☐" : "☑") : /\d/.test(it.mark) ? it.mark : "•";
            return (
              <li key={n} style={{ marginLeft: it.depth * 18 }}>
                <i aria-hidden>{mark}</i>
                <span>{inline(box ? box[2] : it.text)}</span>
              </li>
            );
          })}
        </ul>,
      );
    } else if (/^\s*>/.test(line)) {
      const quote: string[] = [];
      for (; i < lines.length && /^\s*>/.test(lines[i]); i++) quote.push(lines[i].replace(/^\s*>\s?/, ""));
      out.push(<blockquote key={key}>{inline(quote.join(" "))}</blockquote>);
    } else if (!line.trim()) {
      i++;
    } else {
      const paragraph = [line.trim()];
      for (i++; i < lines.length && lines[i].trim() && !/^(#{1,6}\s|\s*>)/.test(lines[i]) && !FENCE.test(lines[i]) && !ITEM.test(lines[i]); i++) {
        paragraph.push(lines[i].trim());
      }
      out.push(<p key={key}>{inline(paragraph.join(" "))}</p>);
    }
  }
  return <div className="sk-md">{out}</div>;
}
