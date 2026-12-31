import { zodResolver } from "@hookform/resolvers/zod";
import { useId, useState } from "react";
import { useForm } from "react-hook-form";

import { useCreateInvitation, useInvitations, useRevokeInvitation } from "../../api/invitations";
import { buttonClass, primaryButtonClass, rowButtonClass } from "../../components/buttonStyles";
import { EmptyState } from "../../components/EmptyState";
import { ErrorState } from "../../components/ErrorState";
import { filterControlClass } from "../../components/fieldStyles";
import { errorMessage } from "../../components/errorMessage";
import { showSubmitError } from "../../components/formErrors";
import { sectionTitleClass } from "../../components/headingStyles";
import { Loading } from "../../components/Loading";
import { errorBoxClass } from "../../components/messageStyles";
import { TextField } from "../../components/TextField";
import { RoleBadge } from "../properties/RoleBadge";
import { usePropertyAccess } from "../properties/propertyContext";
import { roleLabel } from "../properties/roles";
import { inviteSchema } from "./schemas";

/** Rendered only for members with member.invite. */
export function InviteSection() {
  // The link to the invitation just created. Shown once: the token can't be
  // fetched again, only a new invitation made.
  const [created, setCreated] = useState<{ email: string; link: string } | null>(null);

  return (
    <section className="flex flex-col gap-6">
      <h2 className={sectionTitleClass}>Invite someone</h2>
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
        <p role="alert" className={errorBoxClass}>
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
        <label htmlFor={roleId} className="text-sm font-medium text-ink">
          Role
        </label>
        <select id={roleId} className={filterControlClass} {...register("role")}>
          {assignable_roles.map((role) => (
            <option key={role} value={role}>
              {roleLabel[role]}
            </option>
          ))}
        </select>
      </div>
      <button type="submit" disabled={isSubmitting} className={primaryButtonClass}>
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
    <div className="flex max-w-xl flex-col gap-2 rounded-md border border-checked-in bg-arrivals p-4 text-sm">
      <label htmlFor={linkId} className="text-ink">
        Send this link to <strong>{email}</strong>. It's shown only this once.
      </label>
      <div className="flex gap-2">
        <input
          id={linkId}
          readOnly
          value={link}
          onFocus={(event) => event.target.select()}
          className="min-w-0 flex-1 rounded-md border border-field bg-white px-3 py-2"
        />
        <button type="button" onClick={() => void onCopy()} className={buttonClass}>
          {copy === "copied" ? "Copied" : "Copy"}
        </button>
      </div>
      {copy === "failed" && (
        <p role="alert" className={errorBoxClass}>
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
      <h3 className="mb-2 text-lg">Open invitations</h3>
      {revoke.error !== null && (
        <p role="alert" className={`mb-2 ${errorBoxClass}`}>
          {errorMessage(revoke.error)}
        </p>
      )}
      {invitations.data.length === 0 ? (
        <EmptyState title="No open invitations" />
      ) : (
        <ul className="divide-y divide-line text-sm">
          {invitations.data.map((invitation) => {
            const revoking = revoke.isPending && revoke.variables === invitation.id;
            return (
              <li
                key={invitation.id}
                className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-2"
              >
                <span className="flex min-w-0 flex-wrap items-center gap-x-2 wrap-anywhere">
                  {invitation.email} <RoleBadge role={invitation.role} />
                </span>
                <span className="flex items-center gap-3 text-muted">
                  Expires {new Date(invitation.expires_at).toLocaleDateString()}
                  <button
                    type="button"
                    disabled={revoking}
                    onClick={() => revoke.mutate(invitation.id)}
                    className={rowButtonClass}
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
