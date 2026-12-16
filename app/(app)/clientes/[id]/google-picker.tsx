"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Icon } from "@/components/icons";
import { Busy } from "@/components/loader";
import { connectGa4Property, connectGtmContainer, refreshGa4, refreshGtm, setIntegration } from "../actions";

// Lo compartido entre las solapas GA4 y GTM: elegir la propiedad o el contenedor
// del cliente, desvincularlo y volver a leer lo guardado.
type Kind = "ga4" | "gtm";
const CONNECT = { ga4: connectGa4Property, gtm: connectGtmContainer };
const REFRESH = { ga4: refreshGa4, gtm: refreshGtm };
const COPY = {
  ga4: { legend: "Propiedad", search: "Nombre de la propiedad o cuenta", save: "Vincular esta propiedad", unlink: "Desvincular propiedad" },
  gtm: { legend: "Contenedor", search: "Nombre, dominio o GTM-…", save: "Vincular este contenedor", unlink: "Desvincular contenedor" },
};

export type PickerOption = { value: string; label: string; detail: string; search: string };

export function GooglePicker({
  kind,
  clientId,
  clientSlug,
  options,
  current,
  suggested,
}: {
  kind: Kind;
  clientId: string;
  clientSlug: string;
  options: PickerOption[];
  current: string | null;
  suggested: string | null;
}) {
  const router = useRouter();
  const [value, setValue] = useState(current ?? suggested ?? "");
  const [query, setQuery] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const copy = COPY[kind];

  const term = query.trim().toLowerCase();
  const ordered = suggested ? [...options].sort((a, b) => Number(b.value === suggested) - Number(a.value === suggested)) : options;
  const shown = term ? ordered.filter((o) => o.search.toLowerCase().includes(term)) : ordered;

  function save() {
    setError(null);
    startTransition(async () => {
      const result = await CONNECT[kind](clientId, value);
      if (result.ok) router.push(`/clientes/${clientSlug}/${kind}`);
      else setError(result.error);
    });
  }

  return (
    <form
      className="stack-form"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      {options.length > 8 && (
        <label>
          <span>Buscar</span>
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={copy.search}
            autoComplete="off"
            disabled={pending}
          />
        </label>
      )}

      <fieldset className="account-list" disabled={pending}>
        <legend>{copy.legend}</legend>
        {shown.length === 0 ? (
          <p className="muted">Nada coincide con la búsqueda.</p>
        ) : (
          shown.map((o) => (
            <label key={o.value} className={`account-opt${value === o.value ? " on" : ""}`}>
              <input type="radio" name="resource" value={o.value} checked={value === o.value} onChange={() => setValue(o.value)} />
              <span className="account-txt">
                <b>{o.label}</b>
                <span>{[o.detail, o.value === suggested ? "coincide con el cliente" : null].filter(Boolean).join(" · ")}</span>
              </span>
            </label>
          ))
        )}
      </fieldset>

      {error && <p className="form-error">{error}</p>}

      <div className="form-actions">
        <button type="submit" className="connect-btn" disabled={pending || !value}>
          {pending ? <Busy>Vinculando</Busy> : copy.save}
        </button>
      </div>
    </form>
  );
}

export function GoogleUnlink({ kind, clientId }: { kind: Kind; clientId: string }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  return (
    <>
      <button
        type="button"
        className="link-danger"
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            const result = await setIntegration(clientId, kind, { connected: false });
            if (!result.ok) setError(result.error);
          })
        }
      >
        {pending ? <Busy>Desvinculando</Busy> : COPY[kind].unlink}
      </button>
      {error && <p className="form-error">{error}</p>}
    </>
  );
}

// Lo de GA4 y GTM se guarda un rato: esto lo vuelve a leer ahora.
export function GoogleRefresh({ kind }: { kind: Kind }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const router = useRouter();
  return (
    <>
      {error && <span className="form-error">{error}</span>}
      <button
        type="button"
        className="btn-secondary"
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            setError(null);
            const result = await REFRESH[kind]();
            if (result.ok) router.refresh();
            else setError(result.error);
          })
        }
      >
        <Icon name="refresh" size={15} strokeWidth={2} />
        {pending ? <Busy>Actualizando</Busy> : "Actualizar"}
      </button>
    </>
  );
}
