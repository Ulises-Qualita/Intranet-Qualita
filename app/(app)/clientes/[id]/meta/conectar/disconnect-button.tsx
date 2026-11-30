"use client";

import { useState, useTransition } from "react";
import { setIntegration } from "../../../actions";
import { Busy } from "@/components/loader";

export function DisconnectMetaButton({ clientId }: { clientId: string }) {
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
            const result = await setIntegration(clientId, "meta", { connected: false });
            if (!result.ok) setError(result.error);
          })
        }
      >
        {pending ? <Busy>Desconectando</Busy> : "Desconectar Meta"}
      </button>
      {error && <p className="form-error">{error}</p>}
    </>
  );
}
