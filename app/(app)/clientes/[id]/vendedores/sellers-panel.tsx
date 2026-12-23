"use client";

import { useEffect, useState } from "react";
import { ActionButton } from "@/components/actions";
import { Loading } from "@/components/loader";
import { Card, EmptyState, Pill } from "@/components/ui";
import { relativeTime } from "@/lib/format";
import { type Seller, type SellerChange, type SellerGroup, type SellersResponse, formatWhatsapp, receivers, sortByTeam } from "@/lib/sellers";

const GROUPS: { key: SellerGroup; title: string; label: string }[] = [
  { key: "particular", title: "Particulares", label: "Recibe particulares" },
  { key: "profesional", title: "Profesionales", label: "Recibe profesionales" },
];

// Sin `change`, la lista; con `change`, guarda y devuelve la lista actualizada.
async function callSellers(change?: SellerChange): Promise<SellersResponse> {
  try {
    const res = await fetch(
      "/api/vendedores",
      change
        ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(change) }
        : { cache: "no-store" },
    );
    // El proxy manda a /login cuando la sesión venció.
    if (res.redirected) return { ok: false, error: "Se cerró tu sesión. Recargá la página para volver a entrar." };
    if (res.status === 403) {
      return { ok: false, error: "Error de configuración: n8n rechazó el token. Hay que revisar N8N_PANEL_TOKEN en el servidor." };
    }
    const body = (await res.json().catch(() => null)) as { ok?: boolean; vendedores?: unknown; error?: unknown } | null;
    if (res.ok && body?.ok && Array.isArray(body.vendedores)) return { ok: true, vendedores: body.vendedores as Seller[] };
    if (typeof body?.error === "string") return { ok: false, error: body.error };
    // 404 sin mensaje propio: lo contesta n8n cuando el flujo está apagado.
    if (res.status === 404) return { ok: false, error: "El panel de vendedores no está activo en n8n." };
    return { ok: false, error: `n8n contestó algo inesperado (${res.status}). Probá de nuevo en un rato.` };
  } catch {
    return { ok: false, error: "No se pudo conectar. Revisá tu conexión y probá de nuevo." };
  }
}

export function SellersPanel() {
  const [sellers, setSellers] = useState<Seller[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState<{ id: number; group: SellerGroup } | null>(null);
  const [saveError, setSaveError] = useState<{ id: number; message: string } | null>(null);

  function showList(result: SellersResponse) {
    if (result.ok) setSellers(result.vendedores);
    else setLoadError(result.error);
  }

  useEffect(() => {
    let alive = true;
    callSellers().then((result) => {
      if (alive) showList(result);
    });
    return () => {
      alive = false;
    };
  }, []);

  function retry() {
    setLoadError(null);
    callSellers().then(showList);
  }

  async function toggle(seller: Seller, group: SellerGroup) {
    setSaveError(null);
    setSaving({ id: seller.id, group });
    const result = await callSellers({ id: seller.id, [group]: !seller[group] });
    // Si falló, la lista no cambió y el interruptor vuelve solo a como estaba.
    if (result.ok) setSellers(result.vendedores);
    else setSaveError({ id: seller.id, message: result.error });
    setSaving(null);
  }

  return (
    <Card title="Vendedores" hint="Quién recibe las consultas de la web y de Meta">
      {loadError ? (
        <div role="alert">
          <p className="form-error">{loadError}</p>
          <ActionButton icon="refresh" onClick={retry}>
            Reintentar
          </ActionButton>
        </div>
      ) : !sellers ? (
        <Loading rows={4}>Buscando los vendedores</Loading>
      ) : !sellers.length ? (
        <EmptyState label="Sin datos">No hay vendedores cargados en n8n.</EmptyState>
      ) : (
        <>
          <p className="sellers-summary" aria-live="polite">
            {GROUPS.map((g) => (
              <span key={g.key}>
                <b>{g.title}:</b> {receivers(sellers, g.key) || "nadie"}
              </span>
            ))}
          </p>
          <ul className="sellers">
            {sortByTeam(sellers).map((s) => (
              <li key={s.id}>
                <div className="sellers-who">
                  <div className="sellers-name">
                    <b>{s.nombre}</b>
                    {s.equipo && <Pill variant="neg">{s.equipo}</Pill>}
                    {!s.particular && !s.profesional && <Pill variant="pendiente">No recibe leads</Pill>}
                  </div>
                  <span>{formatWhatsapp(s.whatsapp)}</span>
                  <small>Actualizado {relativeTime(s.actualizado)}</small>
                </div>
                {GROUPS.map((g) => {
                  const busy = saving?.id === s.id && saving.group === g.key;
                  // Mientras se guarda ya se ve en la posición nueva.
                  const on = busy ? !s[g.key] : s[g.key];
                  return (
                    <div key={g.key} className="sellers-switch">
                      <span aria-hidden>{g.label}</span>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={on}
                        aria-busy={busy || undefined}
                        aria-label={`${s.nombre}: ${g.label.toLowerCase()}`}
                        className={`toggle${on ? " on" : ""}`}
                        // De a un cambio por vez: cada respuesta trae la lista entera y
                        // dos cruzadas podrían dejar en pantalla la más vieja.
                        disabled={saving !== null}
                        onClick={() => toggle(s, g.key)}
                      />
                    </div>
                  );
                })}
                {saveError?.id === s.id && (
                  <p className="form-error" role="alert">
                    {saveError.message}
                  </p>
                )}
              </li>
            ))}
          </ul>
          <p className="sellers-note">
            Los cambios se aplican a la próxima consulta que entre. Las consultas que ya se asignaron no se mueven.
          </p>
        </>
      )}
    </Card>
  );
}
