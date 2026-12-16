import Link from "next/link";
import type { ReactNode } from "react";
import type { Change } from "@/lib/compare";
import type { Client } from "@/lib/data";
import { IntegrationDialog } from "./integration-dialog";
import { Icon, type IconName } from "./icons";

// `change`: comparación contra el período anterior (lib/compare.ts). Si viene,
// reemplaza a `sub`: flecha según hacia dónde se movió y color según si mejoró.
// null o sin pasar = no hay contra qué comparar y queda `sub`.
export function Kpi({
  label,
  icon,
  value,
  sub,
  hero,
  change,
  versus,
  iconSlot,
}: {
  label: string;
  icon: IconName;
  // Reemplaza al ícono decorativo (p. ej. un botón con el mismo aspecto).
  iconSlot?: ReactNode;
  value: string | number;
  sub: string;
  hero?: boolean;
  change?: Change | null;
  // Contra qué se compara, al lado del porcentaje: "vs. 30 días anteriores".
  versus?: string;
}) {
  return (
    <div className={`card kpi${hero ? " hero" : ""}`}>
      <div className="top">
        <span className="label">{label}</span>
        {iconSlot ?? (
          <span className="ico">
            <Icon name={icon} />
          </span>
        )}
      </div>
      <div className="val">{value}</div>
      {change ? (
        <div className={`delta ${change.tone}`} title={change.detail}>
          <span className="arrow" aria-hidden>
            {change.dir === "up" ? "▲" : change.dir === "down" ? "▼" : "="}
          </span>
          <span>
            <span className="sr-only">{change.dir === "up" ? "Subió " : change.dir === "down" ? "Bajó " : "Sin cambios, "}</span>
            {change.label}
          </span>
          {versus && <small>{versus}</small>}
        </div>
      ) : (
        <div className="delta flat" style={{ fontWeight: 500 }}>
          {sub}
        </div>
      )}
    </div>
  );
}

// KPI sin datos todavía: guion + motivo (pendiente o integración sin conectar).
export function KpiLocked({
  label,
  icon,
  note = "Pendiente",
  href,
}: {
  label: string;
  icon: IconName;
  note?: string;
  href?: string;
}) {
  return (
    <div className="card kpi locked">
      <div className="top">
        <span className="label">{label}</span>
        <span className="ico">
          <Icon name={icon} />
        </span>
      </div>
      <div className="val">—</div>
      {href ? (
        <Link className="link-connect" href={href}>
          {note}
        </Link>
      ) : (
        <div className="delta flat" style={{ fontWeight: 500 }}>
          {note}
        </div>
      )}
    </div>
  );
}

type ConnectKind = "meta" | "google_ads" | "crm" | "notion" | "clarity" | "drive" | "search_console" | "ga4" | "gtm";

const CONNECT_COPY: Record<ConnectKind, { icon: IconName; title: string; desc: string; cta: string }> = {
  notion: {
    icon: "check",
    title: "Conectá el proyecto de Notion",
    desc: "Elegí a qué proyecto de Notion corresponde este cliente para ver acá sus tickets, con estado, prioridad, responsable y vencimiento.",
    cta: "Elegir proyecto de Notion",
  },
  meta: {
    icon: "bolt",
    title: "Conectá la cuenta de Meta",
    desc: "Vinculá la cuenta de Meta Business de este cliente para traer las métricas de anuncios: gasto, CPL, leads y rendimiento por anuncio.",
    cta: "Conectar cuenta de Meta",
  },
  google_ads: {
    icon: "target",
    title: "Conectá la cuenta de Google Ads",
    desc: "Elegí la cuenta de anuncios de este cliente entre las que cuelgan de la MCC del estudio para traer las métricas de Google Ads.",
    cta: "Elegir cuenta de Google Ads",
  },
  crm: {
    icon: "funnel",
    title: "Conectá el CRM",
    desc: "Vinculá el CRM de este cliente para ver el pipeline, las etapas, los leads y las conversaciones.",
    cta: "Conectar CRM",
  },
  clarity: {
    icon: "eye",
    title: "Conectá Microsoft Clarity",
    desc: "Vinculá el proyecto de Clarity del sitio de este cliente para ver sesiones, páginas más vistas y las señales de fricción: rage clicks, clics muertos y errores.",
    cta: "Conectar Clarity",
  },
  drive: {
    icon: "folder",
    title: "Elegí la carpeta de Drive",
    desc: "Vinculá la carpeta de este cliente en la unidad compartida. El cliente solo va a ver esa carpeta: puede navegarla, descargar y subir archivos.",
    cta: "Elegir carpeta",
  },
  search_console: {
    icon: "search",
    title: "Conectá Google Search Console",
    desc: "Elegí la propiedad del sitio de este cliente en la cuenta de Search Console del estudio para ver los clics y las impresiones en Google, las búsquedas que lo traen y sus páginas.",
    cta: "Elegir propiedad de Search Console",
  },
  ga4: {
    icon: "globe",
    title: "Conectá Google Analytics 4",
    desc: "Elegí la propiedad de GA4 del sitio de este cliente para ver sesiones, usuarios, canales, páginas de destino y eventos clave.",
    cta: "Elegir propiedad de GA4",
  },
  gtm: {
    icon: "grid",
    title: "Conectá Google Tag Manager",
    desc: "Elegí el contenedor de GTM del sitio de este cliente para ver qué etiquetas están publicadas, con qué se activan y si hay cambios sin publicar.",
    cta: "Elegir contenedor de GTM",
  },
};

export function ConnectState({ kind, client }: { kind: ConnectKind; client: Pick<Client, "id" | "slug" | "name" | "integrations"> }) {
  const c = CONNECT_COPY[kind];
  return (
    <div className="card connect-state">
      <div className="cs-ico">
        <Icon name={c.icon} />
      </div>
      <h3>{c.title}</h3>
      <p>{c.desc}</p>
      <IntegrationDialog
        clientId={client.id}
        clientSlug={client.slug}
        clientName={client.name}
        provider={kind}
        state={client.integrations[kind]}
        trigger="button"
        triggerLabel={c.cta}
      />
    </div>
  );
}

// Lo mismo que ConnectState pero para la cuenta de un cliente: sin botón, porque
// conectar es tarea del equipo de Qualita.
const NOT_CONNECTED: Record<ConnectKind, string> = {
  notion: "El portal todavía no está disponible.",
  meta: "Las métricas de Meta todavía no están conectadas.",
  google_ads: "Las métricas de Google Ads todavía no están conectadas.",
  crm: "El CRM todavía no está conectado.",
  clarity: "La analítica del sitio todavía no está conectada.",
  drive: "La carpeta de archivos todavía no está disponible.",
  search_console: "El seguimiento SEO todavía no está conectado.",
  ga4: "Google Analytics todavía no está conectado.",
  gtm: "Tag Manager todavía no está conectado.",
};

export function NotConnected({ kind }: { kind: ConnectKind }) {
  return (
    <div className="card connect-state">
      <div className="cs-ico">
        <Icon name={CONNECT_COPY[kind].icon} />
      </div>
      <h3>{NOT_CONNECTED[kind]}</h3>
      <p>Tu equipo de Qualita lo configura. Cuando esté listo, los datos aparecen acá.</p>
    </div>
  );
}

// ConnectState para el equipo, NotConnected para la cuenta de un cliente.
export function MissingIntegration({
  kind,
  client,
  internal,
}: {
  kind: ConnectKind;
  client: Pick<Client, "id" | "slug" | "name" | "integrations">;
  internal: boolean;
}) {
  return internal ? <ConnectState kind={kind} client={client} /> : <NotConnected kind={kind} />;
}

export function Card({
  title,
  hint,
  action,
  className = "",
  children,
}: {
  title: string;
  hint?: string;
  action?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={`card pad-lg ${className}`}>
      <div className="card-h">
        <h3>{title}</h3>
        {action ?? (hint && <span className="hint">{hint}</span>)}
      </div>
      {children}
    </div>
  );
}

export function Pill({ variant, children }: { variant: string; children: React.ReactNode }) {
  return <span className={`pill ${variant}`}>{children}</span>;
}

export function EmptyState({ label = "Pendiente", children }: { label?: string; children: React.ReactNode }) {
  return (
    <div className="empty-state">
      <Pill variant="pendiente">{label}</Pill>
      <span>{children}</span>
    </div>
  );
}

export function NoAccess() {
  return (
    <section className="view">
      <div className="card connect-state">
        <div className="cs-ico">
          <Icon name="shield" />
        </div>
        <h3>Sin acceso a esta sección</h3>
        <p>Pedile a un administrador que te habilite el área desde Administración.</p>
      </div>
    </section>
  );
}
