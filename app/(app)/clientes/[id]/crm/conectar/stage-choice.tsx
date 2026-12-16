"use client";

import { useState, useTransition } from "react";
import { setCrmStageList } from "../../../actions";
import { Busy } from "@/components/loader";

// Etapas del CRM tildables que se guardan como una lista en los secrets del CRM,
// sin releer el CRM: las que cuentan como perdida (lost_stages) y las que atiende
// un bot (bot_stages), que usa el Ciclo de venta, y las que son un avance
// (advanced_stages), que usa la tabla de leads por anuncio de la solapa META.
export function StageChoice({
  clientId,
  list,
  legend,
  stages,
  selected,
}: {
  clientId: string;
  list: "lost_stages" | "bot_stages" | "advanced_stages";
  legend: string;
  stages: string[];
  selected: string[];
}) {
  const [checked, setChecked] = useState<string[]>(selected);
  const [state, setState] = useState<{ ok: boolean; error: string | null }>({ ok: false, error: null });
  const [pending, startTransition] = useTransition();

  const toggle = (stage: string) =>
    setChecked((current) => (current.includes(stage) ? current.filter((s) => s !== stage) : [...current, stage]));

  return (
    <div>
      <fieldset className="stage-picker" disabled={pending}>
        <legend>{legend}</legend>
        {stages.map((stage) => (
          <label key={stage} className={`stage-opt${checked.includes(stage) ? " on" : ""}`}>
            <input type="checkbox" checked={checked.includes(stage)} onChange={() => toggle(stage)} />
            {stage}
          </label>
        ))}
      </fieldset>

      <div className="form-actions mt-4">
        <button
          type="button"
          className="connect-btn"
          disabled={pending}
          onClick={() =>
            startTransition(async () => {
              setState({ ok: false, error: null });
              setState(await setCrmStageList(clientId, list, checked));
            })
          }
        >
          {pending ? <Busy>Guardando</Busy> : "Guardar etapas"}
        </button>
        {state.error && <span className="form-error">{state.error}</span>}
        {state.ok && !pending && <span className="form-ok">Guardado.</span>}
      </div>
    </div>
  );
}
