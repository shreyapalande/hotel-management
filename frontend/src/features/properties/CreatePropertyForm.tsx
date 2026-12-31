import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { useNavigate } from "react-router";

import { useCreateProperty } from "../../api/properties";
import { primaryButtonClass } from "../../components/buttonStyles";
import { showSubmitError } from "../../components/formErrors";
import { errorBoxClass } from "../../components/messageStyles";
import { TextField } from "../../components/TextField";
import { browserTimezone, createPropertySchema } from "./schemas";
import { TimezoneField } from "./TimezoneField";

export function CreatePropertyForm() {
  const create = useCreateProperty();
  const navigate = useNavigate();
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(createPropertySchema),
    defaultValues: { name: "", timezone: browserTimezone() },
  });

  const onSubmit = handleSubmit(async (values) => {
    try {
      const property = await create.mutateAsync(values);
      await navigate(`/p/${property.id}`);
    } catch (error) {
      showSubmitError(error, setError, ["name", "timezone"]);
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
      <TextField label="Name" error={errors.name?.message} {...register("name")} />
      <TimezoneField error={errors.timezone?.message} {...register("timezone")} />
      <button type="submit" disabled={isSubmitting} className={primaryButtonClass}>
        {isSubmitting ? "Creating…" : "Create property"}
      </button>
    </form>
  );
}
