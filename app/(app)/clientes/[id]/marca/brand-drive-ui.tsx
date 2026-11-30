"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ActionButton } from "@/components/actions";
import { Icon } from "@/components/icons";
import { BRAND_SLOTS, type BrandDriveSlots, type BrandSlot } from "@/lib/brand-shared";
import { type DriveLevel, brandSlotParent, browseBrandDrive, detectBrandFolders } from "./actions";
import { runExtraction } from "./brand-ui";
import { Busy, Loading, Working } from "@/components/loader";

// Carpetas de Drive del manual: se elige cada parte por separado, o la carpeta
// "Manual de marca" entera y se proponen solas para revisarlas.

type Step = "drive" | "leyendo" | "recortando";
const STEP_LABEL: Record<Step, string> = {
  drive: "Trayendo los archivos de Drive",
  leyendo: "Claude está leyendo el manual",
  recortando: "Sacando del PDF lo que no está en las carpetas",
};

// Trae los archivos y, si el PDF es nuevo o cambió, lo lee.
async function runSync(
  clientSlug: string,
  slots: BrandDriveSlots | undefined,
  onStep: (s: Step) => void,
): Promise<{ error: string | null; saved: boolean }> {
  onStep("drive");
  const res = await fetch("/api/marca/drive", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ client: clientSlug, slots }),
  }).catch(() => null);
  const json = (await res?.json().catch(() => null)) as { ok?: boolean; error?: string; readPdf?: boolean; warning?: string | null } | null;
  if (!json?.ok) return { error: json?.error ?? "No se pudieron traer los archivos de Drive.", saved: false };
  let readError: string | null = null;
  if (json.readPdf) {
    onStep("leyendo");
    readError = await runExtraction(clientSlug, () => onStep("recortando"));
  }
  return { error: [json.warning, readError].filter(Boolean).join(" ") || null, saved: true };
}

export function DriveRefreshButton({ clientSlug }: { clientSlug: string }) {
  const router = useRouter();
  const [step, setStep] = useState<Step | null>(null);
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <ActionButton
        icon="refresh"
        disabled={!!step}
        onClick={async () => {
          setError(null);
          const result = await runSync(clientSlug, undefined, setStep);
          setStep(null);
          setError(result.error);
          router.refresh();
        }}
      >
        {step ? <Busy>{STEP_LABEL[step]}</Busy> : "Actualizar desde Drive"}
      </ActionButton>
      {error && <p className="form-error brand-inline-error">{error}</p>}
    </>
  );
}

type ButtonProps = { clientId: string; clientSlug: string; slots: BrandDriveSlots };

export function DriveFoldersButton({ hero, ...props }: ButtonProps & { hero?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      {hero ? (
        <div className="brand-drop">
          <button type="button" className="brand-drop-btn" onClick={() => setOpen(true)}>
            <span className="brand-drop-ico">
              <Icon name="folder" size={22} />
            </span>
            <b>Elegí las carpetas del manual en Drive</b>
            <span>El PDF, los logos, las tipografías, los recursos y las imágenes, cada uno de su carpeta</span>
          </button>
        </div>
      ) : (
        <ActionButton icon="folder" onClick={() => setOpen(true)}>
          Carpetas de Drive
        </ActionButton>
      )}
      {open && <FoldersDialog {...props} onClose={() => setOpen(false)} />}
    </>
  );
}

function FoldersDialog({ clientId, clientSlug, slots: initial, onClose }: ButtonProps & { onClose: () => void }) {
  const router = useRouter();
  const ref = useRef<HTMLDialogElement>(null);
  const [slots, setSlots] = useState<BrandDriveSlots>(initial);
  // Qué se está eligiendo: una parte, o la carpeta entera ("auto").
  const [picking, setPicking] = useState<{ what: BrandSlot | "auto"; at: string } | null>(null);
  const [step, setStep] = useState<Step | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [had] = useState(Object.keys(initial).length > 0);

  useEffect(() => {
    ref.current?.showModal();
  }, []);
  const close = () => {
    if (!step) ref.current?.close();
  };
  const any = Object.keys(slots).length > 0;

  async function pick(what: BrandSlot) {
    setError(null);
    const current = slots[what];
    const at = current ? await brandSlotParent(clientId, current.id).catch(() => null) : null;
    setPicking({ what, at: at ?? "inicio" });
  }

  async function choose(item: { id: string; name: string }) {
    if (!picking) return;
    setError(null);
    const { what } = picking;
    if (what !== "auto") {
      setSlots((s) => ({ ...s, [what]: { id: item.id, name: item.name } }));
      setPicking(null);
      return;
    }
    const result = await detectBrandFolders(clientId, item.id).catch(() => null);
    if (!result?.ok) return setError(result?.error ?? "No se pudo leer Drive.");
    setPicking(null);
    if (!Object.keys(result.slots).length) return setError("No se reconoció ninguna carpeta ahí adentro. Elegilas una por una.");
    setSlots((s) => ({ ...s, ...result.slots }));
  }

  async function save() {
    setError(null);
    const result = await runSync(clientSlug, slots, setStep);
    setStep(null);
    router.refresh();
    if (result.error) return setError(result.saved ? `Las carpetas quedaron guardadas. ${result.error}` : result.error);
    ref.current?.close();
  }

  return (
    <dialog
      ref={ref}
      className="modal"
      aria-labelledby="bd-title"
      onClose={onClose}
      onCancel={(e) => {
        if (step) e.preventDefault();
      }}
    >
      <div className="modal-card modal-form bd">
        <div className="modal-head">
          <h2 id="bd-title">
            {!picking ? "Carpetas de Drive" : picking.what === "auto" ? "Carpeta del manual" : BRAND_SLOTS.find((s) => s.id === picking.what)!.label}
          </h2>
          <button type="button" className="modal-close" onClick={close} aria-label="Cerrar">
            ×
          </button>
        </div>

        {picking ? (
          <Browser
            key={`${picking.what}-${picking.at}`}
            clientId={clientId}
            start={picking.at}
            pdf={picking.what === "manual"}
            auto={picking.what === "auto"}
            onPick={choose}
            onBack={() => {
              setError(null);
              setPicking(null);
            }}
          />
        ) : (
          <>
            <ActionButton icon="sparkles" disabled={!!step} onClick={() => setPicking({ what: "auto", at: "inicio" })}>
              Detectar desde la carpeta del manual
            </ActionButton>
            <ul className="bd-slots">
              {BRAND_SLOTS.map((s) => {
                const value = slots[s.id];
                return (
                  <li key={s.id}>
                    <div>
                      <b>{s.label}</b>
                      {value ? (
                        <span className="set" title={value.name}>
                          {value.name}
                        </span>
                      ) : (
                        <span>{s.hint}</span>
                      )}
                    </div>
                    <ActionButton icon="folder" disabled={!!step} onClick={() => void pick(s.id)}>
                      {value ? "Cambiar" : "Elegir"}
                    </ActionButton>
                    {value && (
                      <ActionButton
                        icon="close"
                        disabled={!!step}
                        onClick={() => setSlots((prev) => Object.fromEntries(Object.entries(prev).filter(([k]) => k !== s.id)))}
                      >
                        Quitar
                      </ActionButton>
                    )}
                  </li>
                );
              })}
            </ul>
            {step && <Working title={STEP_LABEL[step]}>Puede tardar unos minutos: no cierres esta pestaña.</Working>}
          </>
        )}
        {error && <p className="form-error">{error}</p>}
        {!picking && (
          <div className="modal-actions">
            <button type="button" className="btn-secondary" onClick={close} disabled={!!step}>
              Cancelar
            </button>
            <button type="button" className="connect-btn" onClick={() => void save()} disabled={!!step || (!any && !had)}>
              {step ? <Busy>Cargando</Busy> : any || !had ? "Guardar y cargar" : "Desvincular"}
            </button>
          </div>
        )}
      </div>
    </dialog>
  );
}

function Browser({
  clientId,
  start,
  pdf,
  auto,
  onPick,
  onBack,
}: {
  clientId: string;
  start: string;
  pdf: boolean;
  // Se elige la carpeta del manual para detectar las demás.
  auto: boolean;
  onPick: (item: { id: string; name: string }) => Promise<void>;
  onBack: () => void;
}) {
  const [query, setQuery] = useState({ at: start, term: "" });
  const [term, setTerm] = useState("");
  const [state, setState] = useState<{ level: DriveLevel } | { error: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    browseBrandDrive(clientId, query.at, query.term)
      .then((r) => {
        if (alive) setState(r.ok ? { level: r.level } : { error: r.error });
      })
      .catch(() => {
        if (alive) setState({ error: "No se pudo leer Drive." });
      });
    return () => {
      alive = false;
    };
  }, [clientId, query]);

  const go = (at: string, search = "") => {
    setState(null);
    if (!search) setTerm("");
    setQuery({ at, term: search });
  };
  const choose = (item: { id: string; name: string }) => {
    setBusy(true);
    void onPick(item).finally(() => setBusy(false));
  };
  const level = state && "level" in state ? state.level : null;
  const here = level?.crumbs.at(-1);

  return (
    <>
      <form
        className="drive-search"
        onSubmit={(e) => {
          e.preventDefault();
          go("todo", term.trim());
        }}
      >
        <Icon name="search" size={16} />
        <input
          value={term}
          onChange={(e) => setTerm(e.target.value)}
          placeholder="Buscar carpeta en todo Drive"
          aria-label="Buscar carpeta en todo Drive"
          autoComplete="off"
        />
        <button type="submit" className="btn-secondary">
          Buscar
        </button>
      </form>
      <nav className="drive-crumbs" aria-label="Ubicación">
        <button type="button" onClick={() => go("todo")}>
          Drive
        </button>
        {level?.crumbs.map((c) => (
          <span key={c.id}>
            <span className="sep" aria-hidden>
              /
            </span>
            <button type="button" onClick={() => go(c.id)}>
              {c.name}
            </button>
          </span>
        ))}
      </nav>
      {!pdf && !auto && (
        <p className="bd-note">
          Se toma <b>todo lo que tiene adentro</b>, también sus subcarpetas. No hace falta elegirlas una por una.
        </p>
      )}
      {!state && <Loading rows={4}>Leyendo Drive</Loading>}
      {state && "error" in state && <p className="form-error">{state.error}</p>}
      {level &&
        (level.folders.length || (pdf && level.pdfs.length) ? (
          <ul className="drive-folders">
            {pdf &&
              level.pdfs.map((f) => (
                <li key={f.id}>
                  <button type="button" disabled={busy} onClick={() => choose(f)}>
                    <Icon name="file-text" size={17} />
                    <span>{f.name}</span>
                    <b>Elegir</b>
                  </button>
                </li>
              ))}
            {level.folders.map((f) => (
              <li key={f.id}>
                <button type="button" disabled={busy} onClick={() => go(f.id)}>
                  <Icon name="folder" size={17} />
                  <span>{f.name}</span>
                  <Icon name="chevron" size={15} strokeWidth={2} className="chev" />
                </button>
                {!pdf && (
                  <ActionButton icon="check" disabled={busy} onClick={() => choose(f)}>
                    {auto ? "Elegir" : "Elegir entera"}
                  </ActionButton>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">{pdf ? "No hay carpetas ni PDF acá." : "No hay subcarpetas acá."}</p>
        ))}
      <div className="modal-actions">
        <button type="button" className="btn-secondary" onClick={onBack} disabled={busy}>
          Volver
        </button>
        {!pdf && (
          <button type="button" className="connect-btn" disabled={busy || !here} onClick={() => here && choose(here)}>
            {busy ? <Busy>Buscando</Busy> : here ? `Elegir «${here.name}»` : "Entrá a una carpeta"}
          </button>
        )}
      </div>
    </>
  );
}
