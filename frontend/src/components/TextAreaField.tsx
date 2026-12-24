import { useId, type ComponentProps } from "react";

type TextAreaFieldProps = ComponentProps<"textarea"> & {
  label: string;
  error?: string;
};

/** TextField's multi-line twin: a labelled textarea with its error message. */
export function TextAreaField({
  label,
  error,
  id,
  className,
  ...textareaProps
}: TextAreaFieldProps) {
  const generatedId = useId();
  const textareaId = id ?? generatedId;
  const errorId = `${textareaId}-error`;

  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={textareaId} className="text-sm font-medium text-gray-900">
        {label}
      </label>
      <textarea
        id={textareaId}
        aria-invalid={error !== undefined ? true : undefined}
        aria-describedby={error !== undefined ? errorId : undefined}
        className={`rounded-md border px-3 py-2 ${
          error !== undefined ? "border-red-600" : "border-gray-300"
        } ${className ?? ""}`}
        {...textareaProps}
      />
      {error !== undefined && (
        <p id={errorId} className="text-sm text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}
