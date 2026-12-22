import { zodResolver } from "@hookform/resolvers/zod";
import { useId, useState } from "react";
import { useForm } from "react-hook-form";

import { useCreateInvitation, useInvitations, useRevokeInvitation } from "../../api/invitations";
import { EmptyState } from "../../components/EmptyState";
import { ErrorState } from "../../components/ErrorState";
import { errorMessage } from "../../components/errorMessage";
import { showSubmitError } from "../../components/formErrors";
import { Loading } from "../../components/Loading";
import { TextField } from "../../components/TextField";
import { RoleBadge } from "../properties/RoleBadge";
import { usePropertyAccess } from "../properties/propertyContext";
import { roleLabel } from "../properties/roles";
import { inviteSchema } from "./schemas";

const buttonClass =
  "rounded-md border border-gray-300 px-3 py-1.5 text-sm hover:bg-gray-50 disabled:opacity-50";

/** Rendered only for members with member.invite. */
export function InviteSection() {
  // The link to the invitation just created. Shown once: the token can't be
  // fetched again, only a new invitation made.
  const [created, setCreated] = useState<{ email: string; link: string } | null>(null);

  return (
    <section className="flex flex-col gap-6">
      <h2 className="text-lg font-medium text-gray-900">Invite someone</h2>
      <InviteForm onCreated={setCreated} />
      {created !== null && <InviteLink key={created.link} {...created} />}
      <OpenInvitations />
    </section>
  );
}

function InviteForm({ onCreated }: { onCreated: (c: { email: string; link: string }) => void }) {
  const { propertyId, assignable_roles } = usePropertyAccess();
  const createInvitation = useCreateInvitation(propertyId);
  const roleId = useId();
  const {
    register,
    handleSubmit,
    setError,
    reset,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(inviteSchema),
    // Lowest role by default: assignable_roles is highest first.
    defaultValues: { email: "", role: assignable_roles.at(-1) ?? "viewer" },
  });

  const onSubmit = handleSubmit(async (values) => {
    try {
      const invitation = await createInvitation.mutateAsync(values);
      // Built here, from this site's own address: the backend doesn't need to
      // know the site's URL. After "#", so the token never reaches a server.
      onCreated({
        email: invitation.email,
        link: `${window.location.origin}/invite#${invitation.token}`,
      });
      reset({ email: "", role: values.role });
    } catch (error) {
      showSubmitError(error, setError, ["email", "role"], { ALREADY_MEMBER: "email" });
    }
  });

  const formError = errors.root?.server?.message;

  return (
    <form onSubmit={onSubmit} noValidate className="flex max-w-sm flex-col gap-4">
      {formError !== undefined && (
        <p role="alert" className="rounded-md bg-red-50 p-3 text-sm text-red-800">
          {formError}
        </p>
      )}
      <TextField
        label="Email"
        type="email"
        autoComplete="off"
        error={errors.email?.message}
        {...register("email")}
      />
      <div className="flex flex-col gap-1">
        <label htmlFor={roleId} className="text-sm font-medium text-gray-900">
          Role
        </label>
        <select
          id={roleId}
          className="rounded-md border border-gray-300 px-3 py-2"
          {...register("role")}
        >
          {assignable_roles.map((role) => (
            <option key={role} value={role}>
              {roleLabel[role]}
            </option>
          ))}
        </select>
      </div>
      <button
        type="submit"
        disabled={isSubmitting}
        className="rounded-md bg-gray-900 px-3 py-2 font-medium text-white hover:bg-gray-700 disabled:opacity-50"
      >
        {isSubmitting ? "Inviting…" : "Create invite link"}
      </button>
    </form>
  );
}

function InviteLink({ email, link }: { email: string; link: string }) {
  const [copy, setCopy] = useState<"idle" | "copied" | "failed">("idle");
  const linkId = useId();

  async function onCopy() {
    try {
      await navigator.clipboard.writeText(link);
      setCopy("copied");
    } catch {
      setCopy("failed");
    }
  }

  return (
    <div className="flex max-w-xl flex-col gap-2 rounded-md border border-green-200 bg-green-50 p-4 text-sm">
      <label htmlFor={linkId} className="text-gray-900">
        Send this link to <strong>{email}</strong>. It's shown only this once.
      </label>
      <div className="flex gap-2">
        <input
          id={linkId}
          readOnly
          value={link}
          onFocus={(event) => event.target.select()}
          className="flex-1 rounded-md border border-gray-300 bg-white px-2 py-1"
        />
        <button type="button" onClick={() => void onCopy()} className={buttonClass}>
          {copy === "copied" ? "Copied" : "Copy"}
        </button>
      </div>
      {copy === "failed" && (
        <p role="alert" className="text-red-700">
          Couldn't copy. Select the link and copy it yourself.
        </p>
      )}
    </div>
  );
}

function OpenInvitations() {
  const { propertyId } = usePropertyAccess();
  const invitations = useInvitations(propertyId);
  const revoke = useRevokeInvitation(propertyId);

  if (invitations.isPending) {
    return <Loading label="Loading invitations…" />;
  }
  if (invitations.isError) {
    return <ErrorState error={invitations.error} onRetry={() => void invitations.refetch()} />;
  }

  return (
    <div>
      <h3 className="mb-2 font-medium text-gray-900">Open invitations</h3>
      {revoke.error !== null && (
        <p role="alert" className="mb-2 rounded-md bg-red-50 p-3 text-sm text-red-800">
          {errorMessage(revoke.error)}
        </p>
      )}
      {invitations.data.length === 0 ? (
        <EmptyState title="No open invitations" />
      ) : (
        <ul className="divide-y divide-gray-100 text-sm">
          {invitations.data.map((invitation) => {
            const revoking = revoke.isPending && revoke.variables === invitation.id;
            return (
              <li key={invitation.id} className="flex items-center justify-between gap-4 py-2">
                <span className="flex items-center gap-2">
                  {invitation.email} <RoleBadge role={invitation.role} />
                </span>
                <span className="flex items-center gap-3 text-gray-600">
                  Expires {new Date(invitation.expires_at).toLocaleDateString()}
                  <button
                    type="button"
                    disabled={revoking}
                    onClick={() => revoke.mutate(invitation.id)}
                    className={buttonClass}
                  >
                    {revoking ? "Revoking… " : "Revoke "}
                    <span className="sr-only">invitation for {invitation.email}</span>
                  </button>
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
