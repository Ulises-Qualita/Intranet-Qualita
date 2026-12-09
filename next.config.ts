import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    // Todas las pantallas son dinámicas (leen la sesión), y por defecto el
    // navegador no guarda ninguna: volver a una solapa recién vista repetía el
    // viaje al server. Con `dynamic`, lo visto en los últimos 30 s se muestra al
    // instante. Las Server Actions (revalidatePath) y router.refresh() siguen
    // descartando lo guardado, así que después de guardar algo se ve el dato nuevo.
    //
    // `static` es lo que dura una pantalla precargada (components/nav-link.tsx):
    // por defecto 5 min, demasiado para datos en vivo. 30 es el mínimo que acepta Next.
    staleTimes: { dynamic: 30, static: 30 },
  },
  // No mandar "X-Powered-By: Next.js" (le dice a un atacante qué probar).
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          // Nadie de afuera puede mostrar la intranet dentro de un iframe
          // (clickjacking). Las vistas previas de Meta son iframes de Meta hacia
          // afuera: no les afecta. Sin Content-Security-Policy global: algunas rutas
          // ponen la suya (reportes en sandbox, SVG del manual) y no hay que pisarla.
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          // Los links a otros sitios no llevan la URL interna (slugs de clientes, ids).
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
        ],
      },
    ];
  },
};

export default nextConfig;
