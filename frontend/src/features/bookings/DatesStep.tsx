import { zodResolver } from "@hookform/resolvers/zod";
import { useForm, useWatch } from "react-hook-form";
import { z } from "zod";

import { primaryButtonClass } from "../../components/buttonStyles";
import { TextField } from "../../components/TextField";
import type { DatesPrefill } from "./historyState";

/**
 * Quick feedback only. "Not in the past" isn't checked here: the browser
 * doesn't know the property's "today" (its timezone), so the server checks it
 * and the cabin step shows its answer.
 */
const datesFormSchema = z
  .object({
    check_in: z.iso.date({ message: "Pick a check-in date" }),
    check_out: z.iso.date({ message: "Pick a check-out date" }),
    num_guests: z
      .string()
      .trim()
      .regex(/^\d+$/, "Enter a whole number")
      .refine((v) => Number(v) >= 1 && Number(v) <= 50, "Between 1 and 50 guests"),
    has_breakfast: z.boolean(),
  })
  // "YYYY-MM-DD" strings compare correctly as text.
  .refine((v) => v.check_out > v.check_in, {
    path: ["check_out"],
    message: "Check-out must be after check-in",
  });

export type DatesValues = {
  check_in: string;
  check_out: string;
  num_guests: number;
  has_breakfast: boolean;
};

type DatesStepProps = {
  /** From history state (Back, Change dates) or the URL. */
  initial: DatesPrefill;
  onSubmit: (values: DatesValues) => void;
};

export function DatesStep({ initial, onSubmit }: DatesStepProps) {
  const {
    register,
    handleSubmit,
    control,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(datesFormSchema),
    defaultValues: {
      check_in: initial.check_in ?? "",
      check_out: initial.check_out ?? "",
      num_guests: String(initial.num_guests),
      has_breakfast: initial.has_breakfast,
    },
  });
  // useWatch, not watch(): the React Compiler can't memoize watch() safely.
  const checkIn = useWatch({ control, name: "check_in" });

  return (
    <form
      onSubmit={handleSubmit((values) =>
        onSubmit({ ...values, num_guests: Number(values.num_guests) }),
      )}
      noValidate
      className="flex max-w-md flex-col gap-5"
    >
      {/* One column on small phones: the browser's calendar icon would cover the year. */}
      <div className="grid gap-x-4 gap-y-5 min-[25rem]:grid-cols-2">
        <TextField
          label="Check-in"
          type="date"
          error={errors.check_in?.message}
          {...register("check_in")}
        />
        <TextField
          label="Check-out"
          type="date"
          // The browser's picker starts after check-in; the schema still checks.
          min={checkIn || undefined}
          error={errors.check_out?.message}
          {...register("check_out")}
        />
      </div>
      <TextField
        label="Guests"
        type="number"
        inputMode="numeric"
        min={1}
        error={errors.num_guests?.message}
        {...register("num_guests")}
      />
      <label className="flex items-center gap-2 text-sm text-ink">
        <input type="checkbox" {...register("has_breakfast")} />
        Breakfast
      </label>
      <div>
        <button type="submit" className={primaryButtonClass}>
          Find cabins
        </button>
      </div>
    </form>
  );
}
