import type { Check } from "@/lib/measurement";
import { Icon, type IconName } from "./icons";

const TONE: Record<Check["tone"], { icon: IconName; label: string }> = {
  bad: { icon: "close", label: "Problema" },
  warn: { icon: "eye", label: "Para revisar" },
  ok: { icon: "check", label: "Bien" },
};

// Revisión de una medición (solapas GA4 y GTM, lib/measurement.ts): qué está bien
// y qué hay que corregir. El estado va con ícono y texto, no solo con color.
export function Checks({ checks }: { checks: Check[] }) {
  return (
    <ul className="checks">
      {checks.map((c) => (
        <li key={c.title} className={c.tone}>
          <span className="checks-ico" title={TONE[c.tone].label}>
            <Icon name={TONE[c.tone].icon} size={14} strokeWidth={2.4} />
            <span className="sr-only">{TONE[c.tone].label}: </span>
          </span>
          <div>
            <b>{c.title}</b>
            <p>{c.detail}</p>
          </div>
        </li>
      ))}
    </ul>
  );
}
