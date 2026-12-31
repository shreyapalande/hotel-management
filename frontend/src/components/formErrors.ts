import type { FieldValues, Path, UseFormSetError } from "react-hook-form";

import { ApiError } from "../api/client";
import { errorMessage } from "./errorMessage";

/** Where a form shows errors that belong to no single field. */
export const FORM_ERROR = "root.server";

/**
 * Show a failed submit in the form.
 *
 * - 422: each message from `fields` goes under its input, if the form has it.
 * - `fieldCodes`: errors that belong to one field, e.g. {EMAIL_TAKEN: "email"}.
 * - Anything else (wrong password, 5xx, offline) goes above the form.
 *
 * `focusField` moves to the first field with an error, as React Hook Form does for
 * the schema's own errors: for a form that scrolls, where it may be out of sight.
 *
 * React Hook Form clears root errors on the next submit, and a field's error
 * when that field is validated again.
 */
export function showSubmitError<T extends FieldValues>(
  error: unknown,
  setError: UseFormSetError<T>,
  fieldNames: readonly Path<T>[],
  fieldCodes: Readonly<Record<string, Path<T>>> = {},
  { focusField = false } = {},
): void {
  if (error instanceof ApiError) {
    const field = fieldCodes[error.code];
    if (field !== undefined) {
      setError(field, { type: "server", message: error.message }, { shouldFocus: focusField });
      return;
    }

    let shownUnderAField = false;
    for (const name of fieldNames) {
      const message = error.fields[name];
      if (message !== undefined) {
        setError(
          name,
          { type: "server", message },
          { shouldFocus: focusField && !shownUnderAField },
        );
        shownUnderAField = true;
      }
    }
    if (shownUnderAField) {
      return;
    }
  }
  setError(FORM_ERROR, { type: "server", message: errorMessage(error) });
}
