import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { useForm } from "react-hook-form";

import { useProperty, useUpdatePropertySettings } from "../../api/properties";
import type { Property } from "../../api/types";
import { primaryButtonClass } from "../../components/buttonStyles";
import { ErrorState } from "../../components/ErrorState";
import { Forbidden } from "../../components/Forbidden";
import { showSubmitError } from "../../components/formErrors";
import { pageTitleClass } from "../../components/headingStyles";
import { Loading } from "../../components/Loading";
import { errorBoxClass } from "../../components/messageStyles";
import { TextField } from "../../components/TextField";
import { usePermission, usePropertyAccess } from "../properties/propertyContext";
import { TimezoneField } from "../properties/TimezoneField";
import { changedSettings, settingsSchema, toFormValues } from "./settingsForm";

const FIELDS = [
  "name",
  "timezone",
  "min_nights",
  "max_nights",
  "max_guests_per_booking",
  "breakfast_price",
  "check_in_time",
  "check_out_time",
] as const;

/** /p/:pid/settings, for members with property.settings. */
export function SettingsPage() {
  if (!usePermission("property.settings")) {
    return <Forbidden />;
  }
  return <LoadedSettings />;
}

function LoadedSettings() {
  const { propertyId } = usePropertyAccess();
  const property = useProperty(propertyId);

  // Wait for this visit's answer: the form copies the values once, so a cached
  // property would leave old ones in it. Data is checked before isError, so a
  // later background refetch that fails doesn't take away what is being typed.
  if (property.data !== undefined && property.isFetchedAfterMount) {
    return <SettingsForm property={property.data} />;
  }
  if (property.isError) {
    return <ErrorState error={property.error} onRetry={() => void property.refetch()} />;
  }
  return <Loading label="Loading settings…" />;
}

function SettingsForm({ property }: { property: Property }) {
  const update = useUpdatePropertySettings(property.id);
  // What the form was filled with: changes are measured against this, not
  // against a newer answer from a background refetch.
  const [loaded, setLoaded] = useState(() => toFormValues(property));
  const [notice, setNotice] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    reset,
    formState: { errors, isSubmitting, isDirty },
  } = useForm({ resolver: zodResolver(settingsSchema), defaultValues: loaded });

  const onSubmit = handleSubmit(async (values) => {
    setNotice(null);
    const changes = changedSettings(loaded, values);
    // Nothing changed: no request at all.
    if (Object.keys(changes).length === 0) {
      reset(loaded);
      setNotice("Nothing to save");
      return;
    }
    try {
      // The answer also has what another Manager saved in the meantime.
      const saved = toFormValues(await update.mutateAsync(changes));
      setLoaded(saved);
      reset(saved);
      setNotice("Saved");
    } catch (error) {
      showSubmitError(error, setError, FIELDS, {
        INVALID_NIGHTS_RANGE: "max_nights",
        INVALID_CHECK_TIMES: "check_out_time",
      });
    }
  });

  const formError = errors.root?.server?.message;

  return (
    <section aria-labelledby="settings-title">
      <h2 id="settings-title" className={`mb-4 ${pageTitleClass}`}>
        Settings
      </h2>
      <form onSubmit={onSubmit} noValidate className="flex max-w-sm flex-col gap-4">
        {formError !== undefined && (
          <p role="alert" className={errorBoxClass}>
            {formError}
          </p>
        )}
        <TextField label="Name" error={errors.name?.message} {...register("name")} />
        <TimezoneField error={errors.timezone?.message} {...register("timezone")} />
        <TextField
          label="Minimum nights"
          inputMode="numeric"
          error={errors.min_nights?.message}
          {...register("min_nights")}
        />
        <TextField
          label="Maximum nights"
          inputMode="numeric"
          error={errors.max_nights?.message}
          {...register("max_nights")}
        />
        <TextField
          label="Most guests per booking"
          inputMode="numeric"
          error={errors.max_guests_per_booking?.message}
          {...register("max_guests_per_booking")}
        />
        <TextField
          label="Breakfast price per guest per night"
          inputMode="decimal"
          error={errors.breakfast_price?.message}
          {...register("breakfast_price")}
        />
        <TextField
          label="Check-in from"
          type="time"
          error={errors.check_in_time?.message}
          {...register("check_in_time")}
        />
        <TextField
          label="Check-out by"
          type="time"
          error={errors.check_out_time?.message}
          {...register("check_out_time")}
        />
        <p className="text-sm text-muted">
          Existing bookings keep their dates, guests and prices. New limits and prices apply to new
          bookings, and to breakfast added at check-in.
        </p>
        <div className="flex items-center gap-3">
          <button type="submit" disabled={isSubmitting} className={primaryButtonClass}>
            {isSubmitting ? "Saving…" : "Save"}
          </button>
          {/* Always there, so screen readers announce the text when it appears. */}
          <p role="status" className="text-sm text-ink">
            {!isDirty && notice}
          </p>
        </div>
      </form>
    </section>
  );
}
