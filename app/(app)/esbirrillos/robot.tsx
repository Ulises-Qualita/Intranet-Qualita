// El robot de cada esbirro, en SVG: cabeza de su color con pantalla, ojos que
// parpadean y boca que se mueve al hablar (`talk`). Cada uno lleva cosas de su
// área (pedido 2026-12-15: "cosas más representativas"): antena, algo en la mano
// o al costado, un detalle en la pantalla y un emblema en el pecho. Las
// animaciones están en globals.css (.esb-bot).
import type { ReactNode } from "react";
import type { Esbirro } from "./esbirros";

function shade(hex: string, amt: number) {
  const n = parseInt(hex.slice(1), 16);
  const c = (v: number) => Math.max(0, Math.min(255, v + amt));
  return `rgb(${c(n >> 16)}, ${c((n >> 8) & 255)}, ${c(n & 255)})`;
}

export function tint(hex: string, alpha: number) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${n >> 16}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

const CREAM = "#FFF4EC";
const GOLD = "#FFC94D";

function Antenna({ color, to = 18 }: { color: string; to?: number }) {
  return <line x1="60" y1="30" x2="60" y2={to} stroke={color} strokeWidth="4" strokeLinecap="round" />;
}

function ChestText({ children, size = 10 }: { children: string; size?: number }) {
  return (
    <text x="60" y={105 + size * 0.36} textAnchor="middle" fontFamily="Lexend, sans-serif" fontWeight="700" fontSize={size} fill="#fff">
      {children}
    </text>
  );
}

// Capas de cada esbirro. behind: detrás de la cabeza; antenna: arriba;
// visor: sobre la pantalla; front: delante de todo; chest: en el cuerpo.
type Parts = { behind?: ReactNode; antenna?: ReactNode; visor?: ReactNode; front?: ReactNode; chest?: ReactNode };

function parts(key: string, c: string): Parts {
  const d = shade(c, -50);
  switch (key) {
    // SEO: lupa, "#1" en el pecho y un gráfico de ranking que sube.
    case "seo":
      return {
        antenna: (
          <>
            <Antenna color={d} to={16} />
            <circle cx="60" cy="11" r="7" fill="#fff" stroke={d} strokeWidth="3.5" />
            <line x1="65" y1="16" x2="71" y2="22" stroke={d} strokeWidth="4" strokeLinecap="round" />
          </>
        ),
        front: (
          <g>
            <rect x="2" y="12" width="26" height="22" rx="6" fill="#fff" stroke={d} strokeWidth="2" />
            <rect x="7" y="24" width="4" height="6" rx="1" fill={shade(c, 40)} />
            <rect x="13" y="20" width="4" height="10" rx="1" fill={shade(c, 10)} />
            <rect x="19" y="16" width="4" height="14" rx="1" fill={c} />
          </g>
        ),
        chest: <ChestText>#1</ChestText>,
      };
    // WEB: etiqueta </>, barra de navegador en la pantalla y un cursor.
    case "web":
      return {
        antenna: (
          <>
            <Antenna color={d} />
            <rect x="45" y="2" width="30" height="17" rx="6" fill={d} />
            <text x="60" y="15" textAnchor="middle" fontFamily="monospace" fontWeight="700" fontSize="11" fill="#fff">
              {"</>"}
            </text>
          </>
        ),
        visor: (
          <>
            <circle cx="40" cy="50" r="1.9" fill="#FF6B6B" />
            <circle cx="45.5" cy="50" r="1.9" fill={GOLD} />
            <circle cx="51" cy="50" r="1.9" fill="#4ADE80" />
          </>
        ),
        chest: <path d="M56 98.5v12l3.2-3 2.6 5.4 2.2-1-2.6-5.4h4.4z" fill="#fff" />,
      };
    // Pauta: mira, un megáfono y "$" en el pecho.
    case "pauta":
      return {
        antenna: (
          <>
            <Antenna color={d} />
            <circle cx="60" cy="11" r="9" fill="#fff" stroke={d} strokeWidth="3" />
            <circle cx="60" cy="11" r="4.5" fill={c} />
          </>
        ),
        front: (
          <g strokeLinejoin="round">
            <rect x="100" y="58" width="8" height="10" rx="2" fill={d} />
            <path d="M106 58 L118 49 L118 77 L106 68 Z" fill="#fff" stroke={d} strokeWidth="3" />
          </g>
        ),
        chest: <ChestText size={12}>$</ChestText>,
      };
    // Redes: corazón, un globo de notificación con un "me gusta" y "@" en el pecho.
    case "redes":
      return {
        antenna: (
          <>
            <Antenna color={d} />
            <path d="M60 21 C 48 13, 50 2, 60 8 C 70 2, 72 13, 60 21 Z" fill={shade(c, -20)} />
          </>
        ),
        front: (
          <g>
            <path d="M4 14h22a5 5 0 0 1 5 5v8a5 5 0 0 1-5 5h-12l-5 5v-5H4a5 5 0 0 1-5-5v-8a5 5 0 0 1 5-5z" fill="#fff" stroke={d} strokeWidth="2" />
            <path d="M15 29 C 8 24.5, 9.5 17.5, 15 20.5 C 20.5 17.5, 22 24.5, 15 29 Z" fill={c} />
          </g>
        ),
        chest: <ChestText size={11}>@</ChestText>,
      };
    // Branding: boina, un pincel y los colores de una paleta en el pecho.
    case "branding":
      return {
        front: (
          <>
            <ellipse cx="54" cy="31" rx="30" ry="9" fill={shade(c, -55)} transform="rotate(-8 54 31)" />
            <circle cx="52" cy="21" r="3.5" fill={shade(c, -55)} />
            <g transform="rotate(28 110 62)">
              <rect x="107" y="50" width="6" height="26" rx="3" fill="#9A6B3F" />
              <rect x="106.5" y="45" width="7" height="6" rx="1" fill="#C9C9D6" />
              <path d="M106.5 45 Q 110 32 113.5 45 Z" fill="#FE6F61" />
            </g>
          </>
        ),
        chest: (
          <>
            <circle cx="52" cy="105" r="3.2" fill="#FE6F61" />
            <circle cx="60" cy="105" r="3.2" fill={GOLD} />
            <circle cx="68" cy="105" r="3.2" fill="#fff" />
          </>
        ),
      };
    // Estrategia: lamparita (la idea), anteojos y corbata.
    case "estrategia":
      return {
        antenna: (
          <>
            <Antenna color={d} to={20} />
            <circle cx="60" cy="10" r="8" fill={GOLD} />
            <rect x="56" y="16" width="8" height="5" rx="1.5" fill={d} />
            <path d="M47 4l3 2M73 4l-3 2M60 -3v3" stroke={GOLD} strokeWidth="2.5" strokeLinecap="round" />
          </>
        ),
        visor: (
          <g fill="none" stroke={CREAM} strokeWidth="2.5">
            <circle cx="47" cy="61" r="10" />
            <circle cx="73" cy="61" r="10" />
            <line x1="57" y1="61" x2="63" y2="61" />
          </g>
        ),
        chest: <path d="M56.5 92h7l-1.5 3.5 2.8 10-4.8 5-4.8-5 2.8-10z" fill={GOLD} />,
      };
    // Tracking: radar, auriculares con micrófono y un pulso en el pecho.
    case "tracking":
      return {
        behind: <path d="M17 58 C 17 12, 103 12, 103 58" stroke={d} strokeWidth="4.5" fill="none" />,
        antenna: (
          <>
            <Antenna color={d} to={16} />
            <path d="M46 14 a14 14 0 0 1 28 0 z" fill="#fff" stroke={d} strokeWidth="3" />
            <path d="M78 6 a8 8 0 0 1 4 6 M82 1 a14 14 0 0 1 6 11" stroke={c} strokeWidth="2.5" fill="none" strokeLinecap="round" />
          </>
        ),
        front: (
          <>
            <rect x="9" y="50" width="14" height="26" rx="7" fill={d} />
            <rect x="97" y="50" width="14" height="26" rx="7" fill={d} />
            <path d="M15 74 Q 17 88 34 86" stroke={d} strokeWidth="3" fill="none" strokeLinecap="round" />
            <circle cx="36" cy="86" r="3.6" fill={d} />
          </>
        ),
        chest: <path d="M45 105h6l3-6 4 12 3-6h14" stroke="#fff" strokeWidth="2.2" fill="none" strokeLinecap="round" strokeLinejoin="round" />,
      };
  }
  return { antenna: <Antenna color={d} /> };
}

export function Robot({ esbirro: e, talk = false }: { esbirro: Esbirro; talk?: boolean }) {
  const c = e.color;
  const dark = shade(c, -45);
  const p = parts(e.key, c);
  return (
    <svg className={`esb-bot${talk ? " talk" : ""}`} viewBox="0 0 120 120" aria-hidden="true">
      <rect x="40" y="94" width="40" height="22" rx="10" fill={dark} />
      <rect x="49" y="88" width="22" height="10" rx="4" fill={shade(c, -25)} />
      <rect x="12" y="52" width="10" height="22" rx="5" fill={dark} />
      <rect x="98" y="52" width="10" height="22" rx="5" fill={dark} />
      {p.behind}
      {p.antenna}
      <rect x="20" y="28" width="80" height="64" rx="26" fill={c} />
      <path d="M34 34 h30 a10 10 0 0 1 0 6 h-30 a6 6 0 0 1 0-6z" fill={shade(c, 60)} opacity=".45" />
      <rect x="30" y="44" width="60" height="38" rx="16" fill="#1D1F45" />
      <ellipse className="eye" cx="47" cy="61" rx="5.5" ry="6.5" fill={CREAM} />
      <ellipse className="eye" cx="73" cy="61" rx="5.5" ry="6.5" fill={CREAM} />
      {p.visor}
      <path className="mouth" d="M53 72 q7 5 14 0" stroke={CREAM} strokeWidth="3" fill="none" strokeLinecap="round" />
      {p.chest}
      {p.front}
    </svg>
  );
}
