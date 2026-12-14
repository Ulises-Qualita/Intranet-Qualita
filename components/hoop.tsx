"use client";

// Aro de básquet de las zonas para soltar archivos (pedido del usuario,
// 2026-12-10, con un video de referencia: "Drop files here / or take the shot").
// La zona de arrastre es el tablero (clase hoop-zone, con el cuadrado naranja) y
// el aro con la red cuelgan de su borde inferior.
// - Mientras se arrastra un archivo por la pantalla, una curva punteada va del
//   cursor al aro que lo va a recibir (el de la zona que está debajo; si no, el de
//   un modal abierto; si no, el más cercano) y ese aro se enciende.
// - Se puede tirar desde cualquier parte: soltado fuera de la zona, el archivo
//   va al aro elegido (useHoop(onFiles)). Soltado en la zona, lo maneja su onDrop,
//   que llama a hoop.shoot(e, archivo) para la animación.
// - Desde afuera se puede errar (pedido: "se tiene que poder errar y que no se
//   cargue el archivo"; "que no siempre apunte al centro del aro"): la punta de
//   la curva oscila alrededor del aro, más cuanto más lejos (aimOffset). Se tira
//   adonde apunta al soltar: si cae dentro de la boca entra; si no, pega en el
//   borde o pasa de largo y el archivo no se carga. Sin porcentajes a la vista.
//   Soltado en el tablero es una volcada: entra siempre. Encestar suma "+2".
// - Al soltar, el archivo vuela por la curva, entra por el aro (el borde de
//   adelante y la red quedan encima) y la red se sacude.
// Sin curva ni vuelo con prefers-reduced-motion.
import { type RefObject, useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";

type Point = { x: number; y: number };
type Shot = { id: number; from: Point; label: string; kind: string; offset: number; miss: boolean; side: number | null };
type Entry = {
  rimRef: RefObject<HTMLSpanElement | null>;
  // Lo soltado: los archivos y, para quien necesita más (carpetas, en Drive), el
  // DataTransfer, que solo se puede leer durante el evento de soltar.
  files: RefObject<((files: FileList, data?: DataTransfer) => void) | undefined>;
  shoot: (at: { clientX: number; clientY: number }, file?: File | null, aim?: { offset: number; miss: boolean; side: number | null }) => void;
};

export type HoopHandle = Entry & {
  shot: Shot | null;
  done: () => void;
};

// La etiqueta del archivo que vuela ("PDF", "MD"…) y su color.
function labelOf(file?: File | null) {
  const ext = file?.name.match(/\.([a-z0-9]{1,5})$/i)?.[1].toLowerCase() ?? "";
  const kind =
    ext === "pdf"
      ? "pdf"
      : ["md", "txt", "vtt", "srt", "doc", "docx", "html"].includes(ext)
        ? "text"
        : ["zip", "skill"].includes(ext)
          ? "zip"
          : ["png", "jpg", "jpeg", "webp", "gif", "svg"].includes(ext)
            ? "image"
            : "other";
  return { label: ext ? ext.toUpperCase() : "FILE", kind };
}

export function useHoop(onFiles?: (files: FileList, data?: DataTransfer) => void): HoopHandle {
  const rimRef = useRef<HTMLSpanElement>(null);
  const files = useRef(onFiles);
  useEffect(() => {
    files.current = onFiles;
  });
  const [shot, setShot] = useState<Shot | null>(null);
  const [shoot] = useState(
    () =>
      (at: { clientX: number; clientY: number }, file?: File | null, aim: { offset: number; miss: boolean; side: number | null } = { offset: 0, miss: false, side: null }) =>
        setShot({ id: Date.now(), from: { x: at.clientX, y: at.clientY }, ...aim, ...labelOf(file) }),
  );
  return { rimRef, files, shoot, shot, done: () => setShot(null) };
}

// ---------- Geometría ----------

const reducedMotion = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

// Centro de la boca del aro en la pantalla; null si no se ve.
function rimTarget(rim: HTMLElement | null): Point | null {
  const r = rim?.getBoundingClientRect();
  if (!r || !r.width) return null;
  return { x: r.left + r.width / 2, y: r.top + r.height * (9 / 84) };
}

type Path = { at: (t: number) => Point; d: string };

function cubic(p0: Point, c1: Point, c2: Point, p3: Point): Path {
  return {
    at: (t) => {
      const u = 1 - t;
      return {
        x: u ** 3 * p0.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t ** 3 * p3.x,
        y: u ** 3 * p0.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t ** 3 * p3.y,
      };
    },
    d: `M${p0.x} ${p0.y} C${c1.x} ${c1.y} ${c2.x} ${c2.y} ${p3.x} ${p3.y}`,
  };
}

const clamp01 = (n: number) => Math.max(0, Math.min(1, n));

// El tiro: una sola curva que sube desde el cursor y cae vertical en el punto
// apuntado (rim = centro del aro; offset = cuánto se corre la punta). Desde abajo
// del aro (pedido: "cuando tiro desde muy abajo se bugea el aro") se abre hacia
// el costado `side` para no atravesar la red: el desvío crece de a poco con lo
// abajo y cerca que esté el cursor, así la curva nunca salta de forma (antes
// eran dos curvas y cambiaba de una a otra: "la línea se rompe").
function curve(from: Point, rim: Point, offset: number, rimWidth: number, side: number): Path {
  const to = { x: rim.x + offset, y: rim.y };
  const dist = Math.hypot(to.x - from.x, to.y - from.y);
  const apex = Math.min(from.y, to.y) - Math.min(240, Math.max(80, dist * 0.42));
  const below = clamp01((from.y - (rim.y - 40)) / 120);
  const near = clamp01(1 - (Math.abs(from.x - rim.x) - rimWidth * 0.5) / (rimWidth * 1.6));
  const k = below * near;
  const c1 = { x: from.x + (to.x - from.x) * 0.3 * (1 - k) + side * k * rimWidth * 2.2, y: apex };
  return cubic(from, c1, { x: to.x, y: apex }, to);
}

// Para qué lado se abre un tiro desde abajo: el del cursor, pero sin cambiar
// mientras esté justo debajo del aro. El cambio se suaviza en tick (side va de
// -1 a 1 pasando por los valores del medio).
const sideFor = (from: Point, rim: Point, rimWidth: number, prev: number | null) =>
  prev !== null && Math.abs(from.x - rim.x) < rimWidth * 0.8 ? prev : from.x <= rim.x ? -1 : 1;

// Hacia dónde apunta el tiro, en píxeles respecto del centro del aro: oscila con
// el tiempo y más cuanto más lejos (de cerca casi no se mueve).
function aimOffset(from: Point, to: Point, rimWidth: number, now: number) {
  const d = Math.hypot(to.x - from.x, to.y - from.y);
  const amp = Math.max(0, Math.min(rimWidth * 0.95, (d - 160) * 0.2));
  return amp * (0.7 * Math.sin(now / 380) + 0.3 * Math.sin(now / 150 + 1.7));
}
// Entra si la punta queda dentro de la boca (descontado el ancho del archivo).
const scores = (offset: number, rimWidth: number) => Math.abs(offset) <= rimWidth * 0.3;

// ---------- Arrastre en toda la pantalla (uno para todos los aros) ----------

type Aim = { entry: Entry; from: Point; to: Point; offset: number; width: number; side: number };
const hoops = new Set<Entry>();
let aim: Aim | null = null;
let dragging = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((f) => f());

const zoneOf = (h: Entry) => h.rimRef.current?.closest(".hoop-zone") ?? null;

// Qué aro recibe un archivo soltado en este punto.
function receiver(target: EventTarget | null, p: Point): { entry: Entry; to: Point; width: number } | null {
  const el = target instanceof Node ? target : null;
  const seen = [...hoops].flatMap((entry) => {
    const to = rimTarget(entry.rimRef.current);
    return to ? [{ entry, to, width: entry.rimRef.current!.getBoundingClientRect().width }] : [];
  });
  const inZone = seen.find((h) => el && zoneOf(h.entry)?.contains(el));
  if (inZone) return inZone;
  const modal = seen.filter((h) => h.entry.rimRef.current?.closest("dialog[open]"));
  const pool = modal.length ? modal : seen;
  let best: (typeof pool)[number] | null = null;
  for (const h of pool) if (!best || Math.hypot(h.to.x - p.x, h.to.y - p.y) < Math.hypot(best.to.x - p.x, best.to.y - p.y)) best = h;
  return best;
}

// Soltado fuera de la zona: lo toma el aro elegido si sabe recibir archivos.
const handlesOutside = (entry: Entry, target: EventTarget | null) =>
  !!entry.files.current && !(target instanceof Node && zoneOf(entry)?.contains(target));

let installed = false;
function install() {
  if (installed || typeof window === "undefined") return;
  installed = true;
  let depth = 0;
  let frame = 0;
  // Último punto y elemento del arrastre: la curva se redibuja en cada cuadro
  // (la punta oscila aunque el cursor esté quieto).
  let last: { p: Point; target: EventTarget | null } | null = null;
  const tick = () => {
    if (!last) return;
    const got = receiver(last.target, last.p);
    const outside = !!got && handlesOutside(got.entry, last.target);
    if (got) {
      // El costado pasa de un lado al otro en unos cuadros, nunca de golpe.
      const prev = aim?.entry === got.entry ? aim : null;
      const target = sideFor(last.p, got.to, got.width, prev ? Math.sign(prev.side) || -1 : null);
      const side = prev ? prev.side + (target - prev.side) * 0.09 : target;
      aim = { entry: got.entry, from: last.p, to: got.to, width: got.width, side, offset: outside ? aimOffset(last.p, got.to, got.width, performance.now()) : 0 };
    } else aim = null;
    emit();
    frame = requestAnimationFrame(tick);
  };
  const files = (e: DragEvent) => !!e.dataTransfer?.types.includes("Files");
  const clear = () => {
    depth = 0;
    cancelAnimationFrame(frame);
    last = null;
    aim = null;
    dragging = false;
    emit();
  };
  window.addEventListener("dragenter", (e) => {
    if (!files(e)) return;
    depth++;
    if (!dragging) {
      dragging = true;
      emit();
    }
  });
  window.addEventListener("dragleave", (e) => {
    if (!files(e)) return;
    depth = Math.max(0, depth - 1);
    if (!depth) clear();
  });
  window.addEventListener("dragover", (e) => {
    if (!files(e)) return;
    const p = { x: e.clientX, y: e.clientY };
    const got = receiver(e.target, p);
    const outside = !!got && handlesOutside(got.entry, e.target);
    if (outside) {
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
    }
    if (reducedMotion()) return;
    if (!last) frame = requestAnimationFrame(tick);
    last = { p, target: e.target };
  });
  window.addEventListener("drop", (e) => {
    const side = aim?.side ?? null;
    clear();
    // La zona ya lo manejó.
    if (!files(e) || e.defaultPrevented || !e.dataTransfer?.files.length) return;
    const p = { x: e.clientX, y: e.clientY };
    const got = receiver(e.target, p);
    if (!got || !handlesOutside(got.entry, e.target)) return;
    e.preventDefault();
    // Se tira adonde apuntaba: afuera de la boca, no se carga.
    const offset = reducedMotion() ? 0 : aimOffset(p, got.to, got.width, performance.now());
    const miss = !scores(offset, got.width);
    got.entry.shoot(e, e.dataTransfer.files[0], { offset, miss, side });
    if (!miss) got.entry.files.current?.(e.dataTransfer.files, e.dataTransfer);
  });
  window.addEventListener("dragend", clear);
}

const subscribe = (f: () => void) => {
  install();
  listeners.add(f);
  return () => {
    listeners.delete(f);
  };
};

// Hay un archivo arrastrándose por la pantalla (para mostrar un cartel con el aro).
export function useFilesDragging() {
  return useSyncExternalStore(
    subscribe,
    () => dragging,
    () => false,
  );
}

// ---------- Dibujo ----------

// Red de rombos: niveles que se van angostando, unidos en diagonal.
const NET = (() => {
  const levels = [
    { y: 10, half: 54 },
    { y: 28, half: 45 },
    { y: 46, half: 38 },
    { y: 63, half: 33 },
    { y: 79, half: 30 },
  ];
  const n = 8;
  const pt = (l: number, k: number) => `${(60 - levels[l].half + (2 * levels[l].half * k) / n).toFixed(1)} ${levels[l].y}`;
  let d = "";
  for (let l = 0; l < levels.length - 1; l++)
    for (let k = 0; k <= n; k++) {
      if (k < n) d += `M${pt(l, k)} L${pt(l + 1, k + 1)} `;
      if (k > 0) d += `M${pt(l, k)} L${pt(l + 1, k - 1)} `;
    }
  return d.trim();
})();

const BACK_RING = "M4 9 A56 7 0 0 1 116 9";
const FRONT_RING = "M4 9 A56 7 0 0 0 116 9";

function RimFront() {
  return (
    <>
      <path className="hoop-net" d={NET} />
      <path className="hoop-ring" d={FRONT_RING} />
      <path className="hoop-ring-shine" d="M16 12.8 Q34 15.8 50 16.3" />
    </>
  );
}

export function HoopRim({ hoop, over = false }: { hoop: HoopHandle; over?: boolean }) {
  const { shot, rimRef, files, shoot, done } = hoop;
  const gradient = useId().replace(/:/g, "");
  const flyer = useRef<HTMLDivElement>(null);
  const front = useRef<SVGSVGElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  // Dónde se dibujan la curva y el tiro: en el modal si el aro está en uno (un
  // <dialog> abierto con showModal queda encima de todo lo de body), si no en body.
  const [host, setHost] = useState<HTMLElement | null>(null);
  const current = useSyncExternalStore(
    subscribe,
    () => aim,
    () => null,
  );
  const mine = current && current.entry.rimRef === rimRef ? current : null;

  useEffect(() => setHost(rimRef.current?.closest("dialog") ?? document.body), [rimRef]);

  // Registrarse para recibir lo que se suelte fuera de la zona.
  useEffect(() => {
    const entry: Entry = { rimRef, files, shoot };
    hoops.add(entry);
    install();
    return () => {
      hoops.delete(entry);
    };
  }, [rimRef, files, shoot]);

  // La zona se enciende cuando el tiro apunta a ella.
  useEffect(() => {
    rimRef.current?.closest(".hoop-zone")?.classList.toggle("aimed", !!mine);
  }, [mine, rimRef]);

  // El tiro: el archivo sigue la curva, entra por el aro y cae por la red. Todo
  // va dentro de un escenario que sigue al aro en cada cuadro (pedido: "si
  // después de que tiro scrolleo se bugea el aro y se duplica"): con scroll, el
  // archivo y la copia del frente del aro se mueven junto con el aro real.
  useEffect(() => {
    if (!shot) return;
    const rim = rimRef.current;
    const to = rimTarget(rim);
    const el = flyer.current;
    const box = stage.current;
    if (!to || !el || !rim || !box || reducedMotion()) {
      done();
      return;
    }
    const r = rim.getBoundingClientRect();
    // Coordenadas relativas a la esquina del aro al momento de soltar.
    const rel = (p: Point) => ({ x: p.x - r.left, y: p.y - r.top });
    const center = rel(to);
    const from = rel(shot.from);
    const rimHit = shot.miss && Math.abs(shot.offset) < r.width * 0.62;
    if (front.current) {
      Object.assign(front.current.style, { width: `${r.width}px`, height: `${r.height}px` });
      front.current.classList.toggle("clank", rimHit);
    }
    let follow = 0;
    const track = () => {
      const now = rim.getBoundingClientRect();
      if (now.width) box.style.transform = `translate(${now.left}px, ${now.top}px)`;
      follow = requestAnimationFrame(track);
    };
    track();

    const STEPS = 24;
    const frames: Keyframe[] = [];
    const place = (p: Point, turn: number, scale: number, opacity: number, offset: number) =>
      frames.push({ transform: `translate(${p.x}px, ${p.y}px) translate(-50%, -50%) rotate(${turn}deg) scale(${scale})`, opacity, offset });
    const side = shot.side ?? (from.x <= center.x ? -1 : 1);
    const { at } = curve(from, center, shot.offset, r.width, side);
    const flight = shot.miss && !rimHit ? 0.7 : shot.miss ? 0.6 : 0.7;
    for (let i = 0; i <= STEPS; i++) place(at(i / STEPS), i * 15, 1 - i * 0.008, 1, (i / STEPS) * flight);
    const end = at(1);
    const out = shot.offset < 0 ? -1 : 1;
    if (!shot.miss) {
      place({ x: center.x, y: center.y + r.height * 0.55 }, 380, 0.66, 1, 0.88);
      place({ x: center.x, y: center.y + r.height * 0.95 }, 400, 0.6, 0, 1);
    } else if (rimHit) {
      // Pega en el borde del aro, rebota hacia afuera y cae.
      place({ x: end.x + out * 46, y: end.y - 46 }, 300, 0.8, 1, 0.72);
      place({ x: end.x + out * 80, y: end.y - 30 }, 250, 0.8, 1, 0.8);
      place({ x: end.x + out * 120, y: end.y + 170 }, 160, 0.75, 0, 1);
    } else {
      // Pasa de largo, al costado del aro.
      place({ x: end.x + out * 14, y: end.y + 190 }, 420, 0.75, 0, 1);
    }
    const anim = el.animate(frames, { duration: 1000, easing: "cubic-bezier(.35, 0, .65, 1)", fill: "forwards" });
    const finish = window.setTimeout(done, 1600);
    return () => {
      anim.cancel();
      cancelAnimationFrame(follow);
      window.clearTimeout(finish);
    };
    // done cambia en cada render; el tiro es lo único que importa.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shot]);

  const path = mine ? curve(mine.from, mine.to, mine.offset, mine.width, mine.side) : null;

  return (
    <>
      <span className="hoop-square" aria-hidden />
      <span ref={rimRef} className={`hoop-rim${over || mine ? " over" : ""}${shot ? " shooting" : ""}`} aria-hidden>
        <svg viewBox="0 0 120 84">
          <rect className="hoop-bracket" x="48" y="0" width="24" height="6" rx="2" />
          <path className="hoop-ring back" d={BACK_RING} />
          <RimFront />
        </svg>
      </span>
      {host &&
        createPortal(
          <>
            {path && mine && (
              <svg className="hoop-aim" aria-hidden>
                <defs>
                  <linearGradient id={gradient} gradientUnits="userSpaceOnUse" x1={mine.from.x} y1={mine.from.y} x2={mine.to.x} y2={mine.to.y}>
                    <stop offset="0" stopColor="#b50cc5" />
                    <stop offset="1" stopColor="#fe6f61" />
                  </linearGradient>
                </defs>
                <path className="hoop-aim-dots" d={path.d} stroke={`url(#${gradient})`} />
              </svg>
            )}
            {shot && (
              <div ref={stage} className="hoop-stage" aria-hidden>
                <div ref={flyer} className="hoop-flyer" data-kind={shot.kind} aria-hidden>
                  <i />
                  <span>{shot.label}</span>
                </div>
                <svg ref={front} className="hoop-front" viewBox="0 0 120 84" aria-hidden>
                  <g className="hoop-swish">
                    <RimFront />
                  </g>
                  <text className={`hoop-pop${shot.miss ? " miss" : ""}`} x="60" y="-6" textAnchor="middle">
                    {shot.miss ? "Afuera" : "+2"}
                  </text>
                </svg>
              </div>
            )}
          </>,
          host,
        )}
    </>
  );
}
