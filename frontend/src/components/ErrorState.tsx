import { errorMessage } from "./errorMessage";

type ErrorStateProps = {
  error: unknown;
  /** Shows a Retry button, e.g. a query's refetch. */
  onRetry?: () => void;
};

export function ErrorState({ error, onRetry }: ErrorStateProps) {
  return (
    // role="alert" makes screen readers announce it as soon as it appears.
    <div role="alert" className="flex flex-col items-center gap-3 p-8 text-center">
      <p className="text-red-700">{errorMessage(error)}</p>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="rounded-md border border-gray-300 px-3 py-1.5 text-sm hover:bg-gray-50"
        >
          Retry
        </button>
      )}
    </div>
  );
}
