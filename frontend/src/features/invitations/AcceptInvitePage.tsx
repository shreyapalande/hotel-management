import type { ReactNode } from "react";
import { Link, useLocation, useNavigate } from "react-router";

import { useLogout } from "../../api/auth";
import { useAcceptInvitation, useInvitationPreview } from "../../api/invitations";
import { largePrimaryButtonClass } from "../../components/buttonStyles";
import { ErrorState } from "../../components/ErrorState";
import { errorMessage } from "../../components/errorMessage";
import { formColumnClass } from "../../components/formColumn";
import { pageTitleClass } from "../../components/headingStyles";
import { textLinkClass } from "../../components/linkStyles";
import { Loading } from "../../components/Loading";
import { errorBoxClass } from "../../components/messageStyles";
import { useCurrentUser } from "../auth/authContext";
import { redirectStateFor } from "../auth/redirect";
import { roleLabel } from "../properties/roles";
import { invitationErrorMessage } from "./messages";

const backToProperties = (
  <Link to="/properties" className={textLinkClass}>
    Go to your properties
  </Link>
);

/** /invite#<token>. The part after "#" is never sent to any server. */
export function AcceptInvitePage() {
  const location = useLocation();
  // Used as is: tokens are URL-safe base64, so there's nothing to decode, and
  // decodeURIComponent would throw on a mangled "%" in a pasted link.
  const token = location.hash.slice(1);

  return (
    <main className={`${formColumnClass} pt-[clamp(2rem,8vh,6rem)]`}>
      {token === "" ? (
        <InviteProblem title="This invite link is incomplete">
          <p>Ask for the link again and open it in full.</p>
          {backToProperties}
        </InviteProblem>
      ) : (
        <Invitation token={token} />
      )}
    </main>
  );
}

/** Why this link can't be used. The h2 EmptyState has, with this page's look. */
function InviteProblem({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-col items-start gap-4 text-muted">
      <h2 className={`${pageTitleClass} text-ink`}>{title}</h2>
      {children}
    </div>
  );
}

function Invitation({ token }: { token: string }) {
  const me = useCurrentUser();
  const preview = useInvitationPreview(token);
  const accept = useAcceptInvitation();
  const logout = useLogout();
  const navigate = useNavigate();
  const location = useLocation();

  if (preview.isPending) {
    return <Loading label="Loading the invitation…" />;
  }
  if (preview.isError) {
    const message = invitationErrorMessage(preview.error);
    if (message !== null) {
      return <InviteProblem title={message}>{backToProperties}</InviteProblem>;
    }
    return <ErrorState error={preview.error} onRetry={() => void preview.refetch()} />;
  }

  const invitation = preview.data;

  if (invitation.email !== me.email) {
    async function onLogout() {
      try {
        await logout.mutateAsync();
      } catch {
        // The session is forgotten locally even when the request fails.
      }
      // Back to this invite (hash included) after logging in as the right account.
      void navigate("/login", { replace: true, state: redirectStateFor(location) });
    }

    return (
      <div className="flex flex-col gap-6">
        <h1 className={pageTitleClass}>This invitation isn't for you</h1>
        <p className="wrap-anywhere">
          It was sent to <strong>{invitation.email}</strong>, but you're logged in as{" "}
          <strong>{me.email}</strong>. Log out, then log in or register with the invited address.
        </p>
        <button
          type="button"
          onClick={() => void onLogout()}
          disabled={logout.isPending}
          className={largePrimaryButtonClass}
        >
          {logout.isPending ? "Logging out…" : "Log out"}
        </button>
      </div>
    );
  }

  async function onAccept() {
    try {
      const membership = await accept.mutateAsync(token);
      // replace: Back shouldn't return to a used link.
      await navigate(`/p/${membership.property_id}`, { replace: true });
    } catch {
      // Shown below from accept.error.
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <h1 className={pageTitleClass}>
        Join {invitation.property_name} as {roleLabel[invitation.role]}
      </h1>
      {accept.error !== null && (
        <p role="alert" className={errorBoxClass}>
          {invitationErrorMessage(accept.error) ?? errorMessage(accept.error)}
        </p>
      )}
      <button
        type="button"
        onClick={() => void onAccept()}
        disabled={accept.isPending}
        className={largePrimaryButtonClass}
      >
        {accept.isPending ? "Joining…" : "Accept"}
      </button>
    </div>
  );
}
