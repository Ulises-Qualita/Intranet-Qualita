"use client";

import {
  type BrainStage,
  IMPORTANCE,
  IMPORTANCE_LABEL,
  type Importance,
} from "@/lib/brain-meetings-shared";

// Alta / Media / Baja de un criterio (pedido 2026-12-14: ordenar los criterios
// por importancia). Lo usan la revisión de una fuente y la card de criterios.
export function ImportancePicker({
  value,
  onChange,
  disabled,
  label = "Importancia",
}: {
  value: Importance;
  onChange: (next: Importance) => void;
  disabled?: boolean;
  label?: string;
}) {
  return (
    <div className="brain-imp" role="radiogroup" aria-label={label}>
      <span className="brain-imp-label" aria-hidden>
        Importancia
      </span>
      {IMPORTANCE.map((key) => (
        <button
          key={key}
          type="button"
          role="radio"
          aria-checked={value === key}
          className={`brain-imp-opt ${key}${value === key ? " on" : ""}`}
          disabled={disabled}
          onClick={() => value !== key && onChange(key)}
        >
          {IMPORTANCE_LABEL[key]}
        </button>
      ))}
    </div>
  );
}

// Marca chica con la importancia, en cada criterio de la lista.
export function ImportanceTag({ value }: { value: Importance }) {
  return (
    <span
      className={`brain-imp-tag ${value}`}
      title={`Importancia ${IMPORTANCE_LABEL[value].toLowerCase()}`}
    >
      {IMPORTANCE_LABEL[value]}
    </span>
  );
}

// Etapa del proceso de un criterio (pedido 2026-12-14: en Branding, por etapas y
// entregables). Solo en las áreas con etapas cargadas.
export function StageSelect({
  stages,
  value,
  onChange,
  disabled,
  label = "Etapa",
}: {
  stages: BrainStage[];
  value: string | null;
  onChange: (next: string | null) => void;
  disabled?: boolean;
  label?: string;
}) {
  if (!stages.length) return null;
  const known = value && stages.some((s) => s.id === value) ? value : "";
  return (
    <label className="brain-stage-pick">
      <span aria-hidden>Etapa</span>
      <select
        className="brain-stage-select"
        value={known}
        aria-label={label}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value || null)}
      >
        <option value="">Sin etapa</option>
        {stages.map((s, i) => (
          <option key={s.id} value={s.id}>
            {i + 1}. {s.name}
            {s.deliverable ? " (entregable)" : ""}
          </option>
        ))}
      </select>
    </label>
  );
}
