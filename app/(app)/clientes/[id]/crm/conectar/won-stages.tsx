"use client";

import { useState, useTransition } from "react";
import { setCrmWonStages } from "../../../actions";
import { Busy } from "@/components/loader";

// Qué etapas del CRM significan "venta cerrada". Va aparte de las credenciales
// porque se ajusta seguido: el pipeline de cada cliente sigue después del cierre
// (producción, entrega, post venta) y ahí el CRM ya no marca la venta como ganada.
export function WonStages({
  clientId,
  stages,
  selected,
  amountLabel,
  byAmount: savedByAmount,
}: {
  clientId: string;
  stages: string[];
  selected: string[];
  // Nombre del campo de monto en el CRM ("Presupuesto" en Kommo); sin él no se
  // ofrece contar como venta los leads con monto.
  amountLabel?: string;
  byAmount: boolean;
}) {
  const [checked, setChecked] = useState<string[]>(selected);
  const [byAmount, setByAmount] = useState(savedByAmount);
  const [state, setState] = useState<{ ok: boolean; error: string | null }>({ ok: false, error: null });
  const [pending, startTransition] = useTransition();

  const toggle = (stage: string) =>
    setChecked((current) => (current.includes(stage) ? current.filter((s) => s !== stage) : [...current, stage]));

  return (
    <div>
      <fieldset className="stage-picker" disabled={pending}>
        <legend>Etapas que cuentan como venta ganada</legend>
        {stages.map((stage) => (
          <label key={stage} className={`stage-opt${checked.includes(stage) ? " on" : ""}`}>
            <input type="checkbox" checked={checked.includes(stage)} onChange={() => toggle(stage)} />
            {stage}
          </label>
        ))}
      </fieldset>

      {amountLabel && (
        <fieldset className="stage-picker mt-4" disabled={pending}>
          <legend>Ventas por monto</legend>
          <label className={`stage-opt${byAmount ? " on" : ""}`}>
            <input type="checkbox" checked={byAmount} onChange={() => setByAmount((v) => !v)} />
            También cuenta como venta todo lead con {amountLabel} cargado, esté en la etapa que esté
          </label>
        </fieldset>
      )}

      <div className="form-actions mt-4">
        <button
          type="button"
          className="connect-btn"
          disabled={pending}
          onClick={() =>
            startTransition(async () => {
              setState({ ok: false, error: null });
              setState(await setCrmWonStages(clientId, checked, byAmount));
            })
          }
        >
          {pending ? <Busy>Guardando y releyendo</Busy> : "Guardar etapas"}
        </button>
        {state.error && <span className="form-error">{state.error}</span>}
        {state.ok && !pending && <span className="form-ok">Guardado.</span>}
      </div>
    </div>
  );
}
