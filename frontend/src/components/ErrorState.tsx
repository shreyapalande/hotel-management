import { buttonClass } from "./buttonStyles";
import { errorMessage } from "./errorMessage";
import { errorBoxClass } from "./messageStyles";

type ErrorStateProps = {
  error: unknown;
  /** Shows a Retry button, e.g. a query's refetch. */
  onRetry?: () => void;
};

export function ErrorState({ error, onRetry }: ErrorStateProps) {
  return (
    // role="alert" makes screen readers announce it as soon as it appears.
    <div role="alert" className="flex flex-col items-center gap-3 p-8 text-center">
      <p className={errorBoxClass}>{errorMessage(error)}</p>
      {onRetry && (
        <button type="button" onClick={onRetry} className={buttonClass}>
          Retry
        </button>
      )}
    </div>
  );
}
