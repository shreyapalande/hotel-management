import { useId, type ComponentProps } from "react";

type TextFieldProps = ComponentProps<"input"> & {
  label: string;
  error?: string;
};

/**
 * A labelled input with its error message. Spread React Hook Form's
 * register("name") into it: in React 19 `ref` is an ordinary prop.
 */
export function TextField({ label, error, id, className, ...inputProps }: TextFieldProps) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const errorId = `${inputId}-error`;

  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={inputId} className="text-sm font-medium text-gray-900">
        {label}
      </label>
      <input
        id={inputId}
        // Screen readers announce the field as invalid and read the message with it.
        aria-invalid={error !== undefined ? true : undefined}
        aria-describedby={error !== undefined ? errorId : undefined}
        className={`rounded-md border px-3 py-2 ${
          error !== undefined ? "border-red-600" : "border-gray-300"
        } ${className ?? ""}`}
        {...inputProps}
      />
      {error !== undefined && (
        <p id={errorId} className="text-sm text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}
