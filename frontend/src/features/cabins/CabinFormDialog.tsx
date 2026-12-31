import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";

import { useCreateCabin, useUpdateCabin } from "../../api/cabins";
import { ApiError } from "../../api/client";
import type { Cabin, CabinCreate, CabinUpdate } from "../../api/types";
import { buttonClass, primaryButtonClass } from "../../components/buttonStyles";
import { showSubmitError } from "../../components/formErrors";
import { DialogActions, Modal } from "../../components/Modal";
import { TextField } from "../../components/TextField";
import { DemoGone } from "../demo/DemoGone";
import { usePropertyAccess } from "../properties/propertyContext";
import { cabinFormSchema, type CabinFormValues } from "./schemas";

const FIELDS = ["name", "max_capacity", "regular_price", "discount", "image_url"] as const;

type CabinFormDialogProps = {
  /** The cabin to edit, or null to create one. */
  cabin: Cabin | null;
  onClose: () => void;
};

/**
 * Create or edit a cabin in a modal. Give it key={cabin id}, so editing one
 * cabin after another always starts from that cabin's own values.
 */
export function CabinFormDialog({ cabin, onClose }: CabinFormDialogProps) {
  const { propertyId } = usePropertyAccess();
  const create = useCreateCabin(propertyId);
  const update = useUpdateCabin(propertyId);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting, dirtyFields },
  } = useForm({
    resolver: zodResolver(cabinFormSchema),
    defaultValues: {
      name: cabin?.name ?? "",
      max_capacity: cabin === null ? "2" : String(cabin.max_capacity),
      regular_price: cabin?.regular_price ?? "",
      discount: cabin?.discount ?? "0",
      image_url: cabin?.image_url ?? "",
    },
  });

  const submit = (close: () => void) =>
    handleSubmit(async (values) => {
      try {
        if (cabin === null) {
          await create.mutateAsync(toCreate(values));
        } else {
          const changes = toUpdate(values, dirtyFields);
          // Nothing changed: no request at all.
          if (Object.keys(changes).length > 0) {
            await update.mutateAsync({ cabinId: cabin.id, changes });
          }
        }
        close();
      } catch (error) {
        showSubmitError(
          error,
          setError,
          FIELDS,
          { CABIN_NAME_TAKEN: "name", DISCOUNT_EXCEEDS_PRICE: "discount" },
          { focusField: true },
        );
      }
    });

  const formError = errors.root?.server?.message;

  return (
    <Modal title={cabin === null ? "New cabin" : `Edit ${cabin.name}`} onClose={onClose}>
      {(close) => (
        <form onSubmit={submit(close)} noValidate className="flex flex-col gap-4">
          <TextField label="Name" error={errors.name?.message} {...register("name")} />
          <TextField
            label="Capacity"
            inputMode="numeric"
            error={errors.max_capacity?.message}
            {...register("max_capacity")}
          />
          <TextField
            label="Price"
            inputMode="decimal"
            error={errors.regular_price?.message}
            {...register("regular_price")}
          />
          <TextField
            label="Discount"
            inputMode="decimal"
            error={errors.discount?.message}
            {...register("discount")}
          />
          <TextField
            label="Photo URL"
            type="url"
            placeholder="https://"
            error={errors.image_url?.message}
            {...register("image_url")}
          />
          <DialogActions
            error={
              formError !== undefined && (
                <>
                  {formError}
                  {update.error instanceof ApiError && update.error.status === 404 && (
                    <>
                      . <DemoGone what="cabin" />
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
              {isSubmitting ? "Saving…" : cabin === null ? "Create cabin" : "Save"}
            </button>
          </DialogActions>
        </form>
      )}
    </Modal>
  );
}

function toCreate(values: CabinFormValues): CabinCreate {
  return {
    name: values.name,
    max_capacity: Number(values.max_capacity),
    regular_price: values.regular_price, // the typed string, e.g. "120.50"
    discount: values.discount,
    ...(values.image_url !== "" && { image_url: values.image_url }),
  };
}

/** Only the fields the user changed. A cleared photo is null: "remove the photo". */
function toUpdate(
  values: CabinFormValues,
  dirty: Partial<Record<keyof CabinFormValues, boolean>>,
): CabinUpdate {
  const changes: CabinUpdate = {};
  if (dirty.name) changes.name = values.name;
  if (dirty.max_capacity) changes.max_capacity = Number(values.max_capacity);
  if (dirty.regular_price) changes.regular_price = values.regular_price;
  if (dirty.discount) changes.discount = values.discount;
  if (dirty.image_url) changes.image_url = values.image_url === "" ? null : values.image_url;
  return changes;
}
