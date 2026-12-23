import type { Metadata, Viewport } from "next";
import { DM_Sans, Lexend } from "next/font/google";
import "./globals.css";

const lexend = Lexend({
  variable: "--font-lexend",
  subsets: ["latin"],
});

const dmSans = DM_Sans({
  variable: "--font-dm-sans",
  subsets: ["latin"],
  axes: ["opsz"],
});

export const metadata: Metadata = {
  title: "Qualita · Intranet",
  description: "Intranet del equipo de Qualita Studio",
  icons: { icon: "/favicon.png" },
};

// cover: la página llega a los bordes y globals.css deja libres el notch y la barra
// de inicio con env(safe-area-inset-*). resizes-content: con el teclado abierto (Android)
// se achica el alto disponible, así los modales y el chat quedan arriba del teclado.
export const viewport: Viewport = { viewportFit: "cover", interactiveWidget: "resizes-content" };

// Aplica el tema guardado antes del primer paint (evita el flash claro→oscuro),
// y los clientes ocultos de la sidebar (el ojito de "Clientes"), así no se ven ni un instante.
const themeScript = `try{var c=document.documentElement.classList;if(localStorage.getItem("theme")==="dark")c.add("dark");if(localStorage.getItem("hide-clients")==="1")c.add("hide-clients")}catch(e){}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="es"
      className={`${lexend.variable} ${dmSans.variable}`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      {/* Extensiones del navegador (p. ej. ColorZilla) agregan atributos al body antes de hidratar. */}
      <body suppressHydrationWarning>{children}</body>
    </html>
  );
}
