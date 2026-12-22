import { ApiError } from "../../api/client";

/** One clear message per invitation error code; null for anything else. */
export function invitationErrorMessage(error: unknown): string | null {
  if (!(error instanceof ApiError)) {
    return null;
  }
  switch (error.code) {
    case "INVITATION_NOT_FOUND":
      return "This link isn't valid, or the invitation was withdrawn.";
    case "INVITATION_EXPIRED":
      return "This invitation has expired. Ask for a new one.";
    case "INVITATION_USED":
      return "This invitation was already used.";
    case "INVITATION_EMAIL_MISMATCH":
      return "This invitation was sent to a different email address.";
    case "ALREADY_MEMBER":
      return "You're already a member of this property.";
    default:
      return null;
  }
}
