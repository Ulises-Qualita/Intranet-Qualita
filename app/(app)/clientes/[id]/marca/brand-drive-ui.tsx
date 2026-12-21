"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ActionButton } from "@/components/actions";
import { Icon } from "@/components/icons";
import { BRAND_SLOTS, type BrandDriveSlots, type BrandSlot } from "@/lib/brand-shared";
import type { BrandCounts } from "@/lib/brand-sort";
import { type DriveLevel, brandSlotParent, browseBrandDrive, previewBrandFolder } from "./actions";
import { runExtraction } from "./brand-ui";
import { Busy, Loading, Working } from "@/components/loader";

// Carpeta de Drive del manual: se elige una sola, con todo adentro, y se muestra qué
// se encontró antes de guardar. Elegir cada parte por separado queda como alternativa.

type Step = "drive" | "leyendo" | "recortando";
const STEP_LABEL: Record<Step, string> = {
  drive: "Trayendo los archivos de Drive",
  leyendo: "Claude está leyendo el manual",
  recortando: "Sacando del PDF lo que no está en las carpetas",
};

// Trae los archivos y, si el PDF es nuevo o cambió, lo lee.
async function runSync(
  clientSlug: string,
  chosen: { root: string } | { slots: BrandDriveSlots } | undefined,
  onStep: (s: Step) => void,
): Promise<{ error: string | null; saved: boolean }> {
  onStep("drive");
  const res = await fetch("/api/marca/drive", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ client: clientSlug, ...chosen }),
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

type Folder = { id: string; name: string };
type ButtonProps = { clientId: string; clientSlug: string; root: Folder | null; slots: BrandDriveSlots };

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
            <b>Elegí la carpeta de marca en Drive</b>
            <span>Una sola, con todo adentro: el PDF, los logos, las tipografías, los recursos y las imágenes se reconocen solos</span>
          </button>
        </div>
      ) : (
        <ActionButton icon="folder" onClick={() => setOpen(true)}>
          Carpeta de Drive
        </ActionButton>
      )}
      {open && <FoldersDialog {...props} onClose={() => setOpen(false)} />}
    </>
  );
}

const FOUND: [keyof BrandCounts, string, string][] = [
  ["logos", "Logos", "Todos los formatos"],
  ["fuentes", "Tipografías", "Sin repetidas"],
  ["recursos", "Recursos", "Íconos, tramas, elementos gráficos"],
  ["redes", "Redes sociales", "Posteos, historias y sus editables"],
  ["imagenes", "Imágenes", "Claude separa mockups, fotos y lo que no va"],
  ["plantillas", "Editables", "Papelería, banners y otras piezas"],
];
type Found = { manual: string | null; counts: BrandCounts };

function FoldersDialog({ clientId, clientSlug, root: savedRoot, slots: initial, onClose }: ButtonProps & { onClose: () => void }) {
  const router = useRouter();
  const ref = useRef<HTMLDialogElement>(null);
  const [slots, setSlots] = useState<BrandDriveSlots>(initial);
  const [root, setRoot] = useState<Folder | null>(savedRoot);
  // Lo que se encontró en la carpeta recién elegida.
  const [found, setFound] = useState<Found | null>(null);
  // Cada parte por separado, en lugar de una sola carpeta.
  const [byPart, setByPart] = useState(false);
  // Qué se está eligiendo: una parte, o la carpeta entera ("auto").
  const [picking, setPicking] = useState<{ what: BrandSlot | "auto"; at: string } | null>(null);
  const [step, setStep] = useState<Step | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [had] = useState(!!savedRoot || Object.keys(initial).length > 0);

  useEffect(() => {
    ref.current?.showModal();
  }, []);
  const close = () => {
    if (!step) ref.current?.close();
  };
  const any = byPart ? Object.keys(slots).length > 0 : !!root;

  async function pick(what: BrandSlot | "auto") {
    setError(null);
    const current = what === "auto" ? root : slots[what];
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
    const result = await previewBrandFolder(clientId, item.id).catch(() => null);
    if (!result?.ok) return setError(result?.error ?? "No se pudo leer Drive.");
    if (!result.manual && !Object.values(result.counts).some(Boolean)) return setError("No hay archivos de marca en esa carpeta.");
    setPicking(null);
    setRoot(result.root);
    setFound({ manual: result.manual, counts: result.counts });
  }

  async function save() {
    setError(null);
    const result = await runSync(clientSlug, !byPart && root ? { root: root.id } : { slots: byPart ? slots : {} }, setStep);
    setStep(null);
    router.refresh();
    if (result.error) return setError(result.saved ? `Quedó guardado. ${result.error}` : result.error);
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
            {!picking ? "Carpeta de Drive" : picking.what === "auto" ? "Carpeta de marca" : BRAND_SLOTS.find((s) => s.id === picking.what)!.label}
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
            {byPart ? (
              <p className="bd-note">Cada parte del manual, de su carpeta.</p>
            ) : (
              <>
                <p className="bd-note">
                  Elegí la carpeta que tiene <b>todo lo de la marca</b>. La intranet recorre sus subcarpetas y reconoce qué es cada archivo.
                </p>
                <ul className="bd-slots">
                  <li>
                    <div>
                      <b>Carpeta de marca</b>
                      {root ? (
                        <span className="set" title={root.name}>
                          {root.name}
                        </span>
                      ) : (
                        <span>{had ? "Hoy está elegida cada parte por separado" : "Sin elegir"}</span>
                      )}
                    </div>
                    <ActionButton icon="folder" disabled={!!step} onClick={() => void pick("auto")}>
                      {root ? "Cambiar" : "Elegir"}
                    </ActionButton>
                    {root && (
                      <ActionButton
                        icon="close"
                        disabled={!!step}
                        onClick={() => {
                          setRoot(null);
                          setFound(null);
                        }}
                      >
                        Quitar
                      </ActionButton>
                    )}
                  </li>
                </ul>
                {root && found && (
                  <ul className="bd-slots" aria-label="Lo que se encontró">
                    <li>
                      <div>
                        <b>Manual</b>
                        <span>{found.manual ?? "No se encontró el PDF: de ahí salen los colores, el tono y las reglas"}</span>
                      </div>
                    </li>
                    {FOUND.filter(([key]) => found.counts[key]).map(([key, label, hint]) => (
                      <li key={key}>
                        <div>
                          <b>{label}</b>
                          <span>{hint}</span>
                        </div>
                        <b>{found.counts[key]}</b>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
            {byPart && (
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
            )}
            <div className="bd-mode">
              <ActionButton
                icon={byPart ? "folder" : "list"}
                disabled={!!step}
                onClick={() => {
                  setError(null);
                  setByPart((v) => !v);
                }}
              >
                {byPart ? "Usar una sola carpeta" : "Elegir cada parte por separado"}
              </ActionButton>
            </div>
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
  // Se elige la carpeta única, con todo adentro.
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
