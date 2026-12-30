import { z } from "zod";

import type { Property, PropertySettingsUpdate } from "../../api/types";
import { moneyField } from "../../components/moneyField";
import { formatTime } from "../../components/times";
import { createPropertySchema } from "../properties/schemas";

function wholeNumber(max: number, unit: string) {
  return z
    .string()
    .trim()
    .regex(/^\d+$/, "Enter a whole number")
    .refine((v) => Number(v) >= 1 && Number(v) <= max, `Between 1 and ${max} ${unit}`);
}

const time = z.string().regex(/^\d{2}:\d{2}$/, "Enter a time");

/** Every value stays the text in the input. Quick feedback only; the backend checks again. */
export const settingsSchema = createPropertySchema
  .extend({
    min_nights: wholeNumber(365, "nights"),
    max_nights: wholeNumber(365, "nights"),
    max_guests_per_booking: wholeNumber(50, "guests"),
    breakfast_price: moneyField,
    check_in_time: time,
    check_out_time: time,
  })
  .refine((v) => Number(v.min_nights) <= Number(v.max_nights), {
    path: ["max_nights"],
    message: "Can't be less than the minimum nights",
  })
  // "HH:MM" text sorts like the times it stands for.
  .refine((v) => v.check_out_time <= v.check_in_time, {
    path: ["check_out_time"],
    message: "Check-out can't be later than check-in",
  });

export type SettingsValues = z.infer<typeof settingsSchema>;

export function toFormValues(property: Property): SettingsValues {
  return {
    name: property.name,
    timezone: property.timezone,
    min_nights: String(property.min_nights),
    max_nights: String(property.max_nights),
    max_guests_per_booking: String(property.max_guests_per_booking),
    breakfast_price: property.breakfast_price,
    check_in_time: formatTime(property.check_in_time),
    check_out_time: formatTime(property.check_out_time),
  };
}

/**
 * Only the fields whose value differs from what the form loaded, so two
 * Managers who edit different settings don't undo each other. Not React Hook
 * Form's dirtyFields: that compares text, so "15" for "15.00" would be sent.
 */
export function changedSettings(
  loaded: SettingsValues,
  values: SettingsValues,
): PropertySettingsUpdate {
  const changes: PropertySettingsUpdate = {};
  for (const key of ["name", "timezone", "check_in_time", "check_out_time"] as const) {
    if (values[key] !== loaded[key]) changes[key] = values[key];
  }
  for (const key of ["min_nights", "max_nights", "max_guests_per_booking"] as const) {
    if (Number(values[key]) !== Number(loaded[key])) changes[key] = Number(values[key]);
  }
  // Numbers only to compare; the typed string is what gets sent.
  if (Number(values.breakfast_price) !== Number(loaded.breakfast_price)) {
    changes.breakfast_price = values.breakfast_price;
  }
  return changes;
}
