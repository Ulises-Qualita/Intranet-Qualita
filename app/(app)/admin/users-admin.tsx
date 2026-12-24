"use client";

import { useActionState, useEffect, useOptimistic, useRef, useState, useTransition } from "react";
import { Card, Pill } from "@/components/ui";
import { UserAvatar } from "@/components/user-avatar";
import { ActionButton, ConfirmDialog } from "@/components/actions";
import { AREAS, isQualitaEmail, type AreaKey, type Role, type StaffLogin } from "@/lib/auth-shared";
import type { TeamMember } from "@/lib/data";
import { addMember, deleteMember, setMemberPassword, updateUserAccess } from "./actions";
import { CopyButton, PasswordField, randomPassword } from "./client-accounts";
import { Busy } from "@/components/loader";

type Patch = { id: string; role?: Role; areas?: Record<AreaKey, boolean>; active?: boolean; jobTitle?: string | null };

const fullAreas = (m: TeamMember) =>
  Object.fromEntries(AREAS.map(([k]) => [k, m.areas?.[k] === true])) as Record<AreaKey, boolean>;

const isEmail = (v: string) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v.trim());

// Alta de un miembro. Con un mail @qualita.studio entra con Google, como siempre.
// Con otro mail (externo) se elige cómo ingresa: Google (cualquier cuenta de
// Google con ese mail) o mail y contraseña, que se muestra una vez para pasársela.
function AddMemberForm() {
  const [state, formAction, pending] = useActionState(addMember, null);
  const formRef = useRef<HTMLFormElement>(null);
  const [email, setEmail] = useState("");
  const [login, setLogin] = useState<StaffLogin>("google");
  // Vacía hasta elegir contraseña: generarla al montar daría otra en el server y
  // en el navegador.
  const [password, setPassword] = useState("");
  const external = isEmail(email) && !isQualitaEmail(email);

  useEffect(() => {
    if (!state?.ok) return;
    formRef.current?.reset();
    setEmail("");
    setLogin("google");
    setPassword("");
  }, [state]);

  const chooseLogin = (value: StaffLogin) => {
    setLogin(value);
    if (value === "password" && !password) setPassword(randomPassword());
  };

  return (
    <Card title="Agregar al equipo" hint="Correo @qualita.studio, o de afuera eligiendo cómo ingresa" className="mb-4">
      <form ref={formRef} action={formAction}>
        <div className="invite-row">
          <input
            name="email"
            type="email"
            required
            placeholder="nombre@qualita.studio o cualquier mail"
            autoComplete="off"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <button type="submit" className="connect-btn" disabled={pending}>
            {pending ? <Busy>Agregando</Busy> : "Agregar"}
          </button>
        </div>
        {external && (
          <div className="member-login">
            <input type="hidden" name="login" value={login} />
            <span>No es @qualita.studio. Ingresa con:</span>
            <div className="chips" role="group" aria-label="Cómo ingresa">
              <button type="button" className={`chip${login === "google" ? " on" : ""}`} aria-pressed={login === "google"} onClick={() => chooseLogin("google")}>
                Google
              </button>
              <button type="button" className={`chip${login === "password" ? " on" : ""}`} aria-pressed={login === "password"} onClick={() => chooseLogin("password")}>
                Mail y contraseña
              </button>
            </div>
            <small>
              {login === "google"
                ? "Entra con el botón de Google, con una cuenta de Google de ese mail."
                : "Entra con mail y contraseña desde la pantalla de ingreso. Pasale la contraseña por un canal privado."}
            </small>
            {login === "password" && <PasswordField value={password} onChange={setPassword} disabled={pending} />}
          </div>
        )}
      </form>
      {state?.error && <p className="form-error form-msg">{state.error}</p>}
      {state?.ok && !state.password && (
        <p className="form-ok form-msg">Agregado. Ya podés darle acceso a sus áreas; entra con su cuenta de Google.</p>
      )}
      {state?.ok && state.password && (
        <div className="form-msg member-cred">
          <p className="form-ok">Agregado. Pasale estos datos para ingresar (la contraseña no se vuelve a mostrar):</p>
          <code>{state.email}</code>
          <code>{state.password}</code>
          <CopyButton text={`Mail: ${state.email}\nContraseña: ${state.password}`} label="Copiar datos" />
        </div>
      )}
    </Card>
  );
}

// Contraseña nueva para un miembro externo que ingresa con mail y contraseña.
function NewPasswordAction({ member }: { member: TeamMember }) {
  const [confirming, setConfirming] = useState(false);
  const [generated, setGenerated] = useState<string | null>(null);

  return (
    <>
      <ActionButton icon="key" onClick={() => setConfirming(true)}>
        Nueva contraseña
      </ActionButton>
      {generated && (
        <div className="member-cred">
          <code>{generated}</code>
          <CopyButton text={`Mail: ${member.email}\nContraseña: ${generated}`} label="Copiar datos" />
        </div>
      )}
      {confirming && (
        <ConfirmDialog
          title="¿Generar una contraseña nueva?"
          confirmLabel="Generar"
          pendingLabel="Generando"
          icon="key"
          danger={false}
          onClose={() => setConfirming(false)}
          onConfirm={async () => {
            const next = randomPassword();
            const result = await setMemberPassword(member.id, next);
            if (result.ok) setGenerated(next);
            return result;
          }}
        >
          {member.name} deja de poder entrar con la contraseña actual. La nueva se muestra acá para que se la pases.
        </ConfirmDialog>
      )}
    </>
  );
}

// Borrar a alguien del equipo (pedido 2026-12-14). Lo que pasa depende de cómo
// entra: ver deleteMember en actions.ts (el login es compartido con el otro app).
function DeleteMemberAction({ member }: { member: TeamMember }) {
  const [confirming, setConfirming] = useState(false);
  const internal = isQualitaEmail(member.email);
  return (
    <>
      <ActionButton icon="trash" danger onClick={() => setConfirming(true)}>
        Borrar
      </ActionButton>
      {confirming && (
        <ConfirmDialog
          title={`¿Borrar a ${member.name}?`}
          confirmLabel="Borrar"
          onClose={() => setConfirming(false)}
          onConfirm={() => deleteMember(member.id)}
        >
          Sale de la intranet con sus accesos y sus clientes asignados.{" "}
          {internal
            ? "Su cuenta de Google de Qualita no se toca (la usa el otro app del equipo): si vuelve a entrar, aparece de nuevo como miembro con los accesos por defecto. Para que no pueda entrar, desactivalo en vez de borrarlo."
            : "Su cuenta se borra y ya no puede ingresar. Se puede volver a dar de alta cuando quieras."}
        </ConfirmDialog>
      )}
    </>
  );
}

export function UsersAdmin({
  members,
  currentUserId,
  canEdit,
}: {
  members: TeamMember[];
  currentUserId: string;
  canEdit: boolean;
}) {
  const [error, setError] = useState<string | null>(null);
  const [, startTransition] = useTransition();
  const [optimistic, applyOptimistic] = useOptimistic(members, (state, { id, role, areas, active, jobTitle }: Patch) =>
    state.map((m) =>
      m.id === id
        ? { ...m, role: role ?? m.role, areas: areas ?? m.areas, active: active ?? m.active, jobTitle: jobTitle === undefined ? m.jobTitle : jobTitle }
        : m,
    ),
  );

  function save(patch: Patch) {
    setError(null);
    startTransition(async () => {
      applyOptimistic(patch);
      const { id, ...changes } = patch;
      const result = await updateUserAccess(id, changes);
      if (!result.ok) setError(result.error);
    });
  }

  return (
    <>
      {canEdit && <AddMemberForm />}

      <Card
        title="Usuarios y accesos"
        hint={canEdit ? "Definí el puesto de cada uno y activá o desactivá el acceso a cada área. El rol Admin ve todo." :"Solo un usuario con rol Admin puede editar."}
      >
        {error && <p className="form-error">{error}</p>}
        <div className="table-wrap">
          <table className="ctable stacked roomy">
            <thead>
              <tr>
                <th>Usuario</th>
                <th>Puesto</th>
                <th>Rol</th>
                <th>Estado</th>
                <th>Acceso a áreas</th>
                {canEdit && <th aria-label="Acciones" />}
              </tr>
            </thead>
            <tbody>
              {optimistic.map((m) => {
                const isSelf = m.id === currentUserId;
                const isAdmin = m.role === "admin";
                const areas = fullAreas(m);
                return (
                  <tr key={m.id}>
                    <td>
                      <div className="cl-cell">
                        <UserAvatar className="av user-av" name={m.name} avatarUrl={m.avatarUrl} />
                        <div>
                          <b>{m.name}</b>
                          <span>{m.email}</span>
                          {m.externalLogin && (
                            <span className="member-ext">
                              Externo · {m.externalLogin === "google" ? "ingresa con Google" : "ingresa con contraseña"}
                            </span>
                          )}
                        </div>
                      </div>
                      {canEdit && m.externalLogin === "password" && <NewPasswordAction member={m} />}
                    </td>
                    <td data-label="Puesto">
                      {/* key: si el guardado falla y el optimista vuelve atrás, el input se resetea. */}
                      <input
                        key={m.jobTitle ?? ""}
                        className="role-sel job-input"
                        defaultValue={m.jobTitle ?? ""}
                        placeholder={canEdit ? "Sin puesto" : "—"}
                        maxLength={60}
                        aria-label={`Puesto de ${m.name}`}
                        disabled={!canEdit}
                        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                        onBlur={(e) => {
                          const value = e.currentTarget.value.trim().replace(/\s+/g, " ");
                          if (value !== (m.jobTitle ?? "")) save({ id: m.id, jobTitle: value || null });
                        }}
                      />
                    </td>
                    <td data-label="Rol">
                      <select
                        className="role-sel"
                        value={m.role}
                        aria-label={`Rol de ${m.name}`}
                        disabled={!canEdit || isSelf}
                        title={isSelf ? "No podés cambiar tu propio rol" : undefined}
                        onChange={(e) => save({ id: m.id, role: e.target.value as Role })}
                      >
                        <option value="member">Miembro</option>
                        <option value="admin">Admin</option>
                      </select>
                    </td>
                    <td data-label="Estado">
                      <div className="status-cell">
                        {!m.active ? (
                          <Pill variant="pausado">Inactivo</Pill>
                        ) : m.invited ? (
                          <Pill variant="onboarding">Sin ingresar</Pill>
                        ) : (
                          <Pill variant="al-dia">Activo</Pill>
                        )}
                        {canEdit && !isSelf && (
                          <button type="button" className="link-connect" onClick={() => save({ id: m.id, active: !m.active })}>
                            {m.active ? "Desactivar" : "Activar"}
                          </button>
                        )}
                      </div>
                    </td>
                    <td data-label="Acceso a áreas" className="wide">
                      <div className="chips">
                        {AREAS.map(([key, label]) => (
                          <button
                            key={key}
                            type="button"
                            className={`chip${isAdmin || areas[key] ? " on" : ""}`}
                            disabled={!canEdit || isAdmin}
                            title={isAdmin ? "El rol Admin ve todas las áreas" : undefined}
                            aria-pressed={isAdmin || areas[key]}
                            onClick={() => save({ id: m.id, areas: { ...areas, [key]: !areas[key] } })}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </td>
                    {canEdit && (
                      <td>
                        <div className="row-actions">{!isSelf && <DeleteMemberAction member={m} />}</div>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>
    </>
  );
}
