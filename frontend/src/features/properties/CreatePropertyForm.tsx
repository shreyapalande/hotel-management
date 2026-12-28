import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { useNavigate } from "react-router";

import { useCreateProperty } from "../../api/properties";
import { showSubmitError } from "../../components/formErrors";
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
        <p role="alert" className="rounded-md bg-red-50 p-3 text-sm text-red-800">
          {formError}
        </p>
      )}
      <TextField label="Name" error={errors.name?.message} {...register("name")} />
      <TimezoneField error={errors.timezone?.message} {...register("timezone")} />
      <button
        type="submit"
        disabled={isSubmitting}
        className="rounded-md bg-gray-900 px-3 py-2 font-medium text-white hover:bg-gray-700 disabled:opacity-50"
      >
        {isSubmitting ? "Creating…" : "Create property"}
      </button>
    </form>
  );
}
