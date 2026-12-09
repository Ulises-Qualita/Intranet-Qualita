import Link from "next/link";
import { Icon } from "@/components/icons";

// 404 de la intranet (cliente inexistente, link viejo, URL mal escrita). Antes
// quedaba el de Next, en inglés ("This page could not be found."). Con streaming
// Next lo sirve con status 200 (ver not-found.md de la doc de Next 16).
export default function NotFound() {
  return (
    <section className="view">
      <div className="card connect-state">
        <div className="cs-ico">
          <Icon name="compass" />
        </div>
        <h3>No encontramos esta página</h3>
        <p>Puede que el link sea viejo o que el cliente ya no exista.</p>
        <Link href="/" className="btn-secondary btn-primary" style={{ marginTop: 16 }}>
          Volver al inicio
        </Link>
      </div>
    </section>
  );
}
