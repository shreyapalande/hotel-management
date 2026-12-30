import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { useNavigate } from "react-router";

import { useCreateGuest, useUpdateGuest } from "../../api/guests";
import { ApiError } from "../../api/client";
import type { Guest, GuestCreate, GuestUpdate } from "../../api/types";
import { buttonClass, primaryButtonClass } from "../../components/buttonStyles";
import { showSubmitError } from "../../components/formErrors";
import { DialogActions, Modal } from "../../components/Modal";
import { TextAreaField } from "../../components/TextAreaField";
import { TextField } from "../../components/TextField";
import { DemoGone } from "../demo/DemoGone";
import { usePropertyAccess } from "../properties/propertyContext";
import { guestFormSchema, type GuestFormValues } from "./schemas";

const FIELDS = ["full_name", "email", "phone", "nationality", "notes"] as const;
const OPTIONAL = ["email", "phone", "nationality", "notes"] as const;

type GuestFormDialogProps = {
  /** The guest to edit, or null to create one. */
  guest: Guest | null;
  onClose: () => void;
  /** After creating: called instead of opening the new guest's page. */
  onCreated?: (guest: Guest) => void;
};

/**
 * Create or edit a guest in a modal. Give it key={guest id}, so it always
 * starts from that guest's own values. After creating, it opens the new
 * guest's page (on the list the new row may be on a page you can't see),
 * unless onCreated is given, as on the New booking page.
 */
export function GuestFormDialog({ guest, onClose, onCreated }: GuestFormDialogProps) {
  const { propertyId } = usePropertyAccess();
  const navigate = useNavigate();
  const create = useCreateGuest(propertyId);
  const update = useUpdateGuest(propertyId);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting, dirtyFields },
  } = useForm({
    resolver: zodResolver(guestFormSchema),
    defaultValues: {
      full_name: guest?.full_name ?? "",
      email: guest?.email ?? "",
      phone: guest?.phone ?? "",
      nationality: guest?.nationality ?? "",
      notes: guest?.notes ?? "",
    },
  });

  const submit = (close: () => void) =>
    handleSubmit(async (values) => {
      try {
        if (guest === null) {
          const created = await create.mutateAsync(toCreate(values));
          close();
          if (onCreated !== undefined) {
            onCreated(created);
          } else {
            void navigate(`/p/${propertyId}/guests/${created.id}`);
          }
          return;
        }
        const changes = toUpdate(values, dirtyFields);
        // Nothing changed: no request at all.
        if (Object.keys(changes).length > 0) {
          await update.mutateAsync({ guestId: guest.id, changes });
        }
        close();
      } catch (error) {
        showSubmitError(
          error,
          setError,
          FIELDS,
          { GUEST_EMAIL_TAKEN: "email" },
          { focusField: true },
        );
      }
    });

  const formError = errors.root?.server?.message;

  return (
    <Modal title={guest === null ? "New guest" : `Edit ${guest.full_name}`} onClose={onClose}>
      {(close) => (
        <form onSubmit={submit(close)} noValidate className="flex flex-col gap-4">
          <TextField
            label="Full name"
            autoComplete="off"
            error={errors.full_name?.message}
            {...register("full_name")}
          />
          <TextField
            label="Email"
            type="email"
            autoComplete="off"
            error={errors.email?.message}
            {...register("email")}
          />
          <TextField
            label="Phone"
            type="tel"
            autoComplete="off"
            error={errors.phone?.message}
            {...register("phone")}
          />
          <TextField
            label="Nationality"
            autoComplete="off"
            error={errors.nationality?.message}
            {...register("nationality")}
          />
          <TextAreaField
            label="Notes"
            rows={3}
            error={errors.notes?.message}
            {...register("notes")}
          />
          <DialogActions
            error={
              formError !== undefined && (
                <>
                  {formError}
                  {update.error instanceof ApiError && update.error.status === 404 && (
                    <>
                      . <DemoGone what="guest" />
                    </>
                  )}
                </>
              )
            }
          >
            <button type="button" onClick={close} className={buttonClass}>
              Cancel
            </button>
            <button type="submit" disabled={isSubmitting} className={primaryButtonClass}>
              {isSubmitting ? "Saving…" : guest === null ? "Create guest" : "Save"}
            </button>
          </DialogActions>
        </form>
      )}
    </Modal>
  );
}

/** Blank optional fields are left out: the guest starts without them. */
function toCreate(values: GuestFormValues): GuestCreate {
  const input: GuestCreate = { full_name: values.full_name };
  for (const field of OPTIONAL) {
    if (values[field] !== "") {
      input[field] = values[field];
    }
  }
  return input;
}

/**
 * Only the fields the user changed. A cleared optional field is sent as null,
 * so clearing a phone number really removes it. The name can't be blank (the
 * schema stops that), so it is never null.
 */
function toUpdate(
  values: GuestFormValues,
  dirty: Partial<Record<keyof GuestFormValues, boolean>>,
): GuestUpdate {
  const changes: GuestUpdate = {};
  if (dirty.full_name) changes.full_name = values.full_name;
  for (const field of OPTIONAL) {
    if (dirty[field]) {
      changes[field] = values[field] === "" ? null : values[field];
    }
  }
  return changes;
}
