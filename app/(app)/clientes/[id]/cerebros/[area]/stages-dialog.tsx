"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/icons";
import { Busy } from "@/components/loader";
import { type BrainStage, MAX_STAGES } from "@/lib/brain-meetings-shared";
import { saveBrainStages } from "../actions";

// Etapas del proceso de un área (pedido 2026-12-14: en Branding son 4 y las tres
// últimas son entregables; "las cargo yo en cada cerebro"). Nombre, si es un
// entregable y el orden. Borrar una etapa deja sus criterios en "Sin etapa".

const newId = () => Math.random().toString(36).slice(2, 10);

export function StagesDialog({
  area,
  areaName,
  stages,
  onClose,
}: {
  area: string;
  areaName: string;
  stages: BrainStage[];
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const router = useRouter();
  const [list, setList] = useState<BrainStage[]>(() =>
    stages.length ? stages : [{ id: newId(), name: "", deliverable: false }],
  );
  const [added, setAdded] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    ref.current?.showModal();
  }, []);

  const edit = (id: string, change: Partial<BrainStage>) =>
    setList((l) => l.map((s) => (s.id === id ? { ...s, ...change } : s)));
  const move = (i: number, by: -1 | 1) =>
    setList((l) => {
      const next = [...l];
      [next[i], next[i + by]] = [next[i + by], next[i]];
      return next;
    });
  const add = () => {
    const id = newId();
    setList((l) => [...l, { id, name: "", deliverable: false }]);
    setAdded(id);
  };

  const save = () =>
    startTransition(async () => {
      setError(null);
      const clean = list.map((s) => ({ ...s, name: s.name.trim() }));
      if (clean.some((s) => !s.name))
        return setError("Cada etapa necesita un nombre.");
      const r = await saveBrainStages(area, clean);
      if (!r.ok) return setError(r.error);
      router.refresh();
      ref.current?.close();
    });

  return (
    <dialog
      ref={ref}
      className="modal"
      aria-labelledby="brain-stages-title"
      onClose={onClose}
      onCancel={(e) => {
        if (pending) e.preventDefault();
      }}
    >
      <div className="modal-card metrics-modal brain-review brain-stages">
        <h2 id="brain-stages-title">Etapas de {areaName}</h2>
        <p>
          Las etapas del proceso, en orden. Los criterios se asignan a una etapa
          y se ordenan a mano dentro de ella.
        </p>

        <ol className="brain-stages-list">
          {list.map((s, i) => (
            <li key={s.id}>
              <span className="brain-stages-n">{i + 1}</span>
              <input
                className="input"
                value={s.name}
                maxLength={60}
                placeholder="Nombre de la etapa"
                aria-label={`Nombre de la etapa ${i + 1}`}
                autoFocus={s.id === added}
                onChange={(e) => edit(s.id, { name: e.target.value })}
              />
              <label className="brain-stages-check">
                <input
                  type="checkbox"
                  checked={s.deliverable}
                  onChange={(e) =>
                    edit(s.id, { deliverable: e.target.checked })
                  }
                />
                Entregable
              </label>
              <span className="brain-stages-move">
                <button
                  type="button"
                  aria-label={`Subir la etapa ${i + 1}`}
                  title="Subir"
                  disabled={i === 0}
                  onClick={() => move(i, -1)}
                >
                  <Icon name="chevron" size={14} strokeWidth={2.2} />
                </button>
                <button
                  type="button"
                  className="down"
                  aria-label={`Bajar la etapa ${i + 1}`}
                  title="Bajar"
                  disabled={i === list.length - 1}
                  onClick={() => move(i, 1)}
                >
                  <Icon name="chevron" size={14} strokeWidth={2.2} />
                </button>
              </span>
              <button
                type="button"
                className="brain-pending-x"
                aria-label={`Sacar la etapa ${i + 1}`}
                onClick={() => setList((l) => l.filter((x) => x.id !== s.id))}
              >
                <Icon name="close" size={13} />
              </button>
            </li>
          ))}
        </ol>
        {list.length < MAX_STAGES && (
          <button type="button" className="act-btn" onClick={add}>
            <Icon name="plus" size={14} strokeWidth={2} />
            <span>Agregar etapa</span>
          </button>
        )}
        {stages.length > list.length && (
          <p className="brain-stages-note">
            Los criterios de las etapas que saques quedan en &quot;Sin
            etapa&quot;.
          </p>
        )}

        {error && <p className="form-error">{error}</p>}
        <div className="modal-actions">
          <button
            type="button"
            className="btn-secondary"
            onClick={() => ref.current?.close()}
            disabled={pending}
          >
            Cancelar
          </button>
          <button
            type="button"
            className="btn-secondary btn-primary"
            onClick={save}
            disabled={pending}
          >
            {pending ? <Busy>Guardando</Busy> : "Guardar etapas"}
          </button>
        </div>
      </div>
    </dialog>
  );
}
