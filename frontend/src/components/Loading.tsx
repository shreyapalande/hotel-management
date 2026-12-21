import { useEffect, useState } from "react";

export const SLOW_AFTER_MS = 3000;

type LoadingProps = {
  /** What is loading, for screen readers and as the visible text. */
  label?: string;
  /** Shown after SLOW_AFTER_MS, e.g. while the server wakes from a cold start. */
  slowMessage?: string;
};

export function Loading({ label = "Loading…", slowMessage }: LoadingProps) {
  const [isSlow, setIsSlow] = useState(false);

  // A timer, not a fetch: effects are fine for this.
  useEffect(() => {
    if (slowMessage === undefined) {
      return;
    }
    const timer = setTimeout(() => setIsSlow(true), SLOW_AFTER_MS);
    return () => clearTimeout(timer);
  }, [slowMessage]);

  return (
    // role="status" makes screen readers announce the text, also when it changes.
    <div role="status" className="flex flex-col items-center gap-3 p-8 text-gray-600">
      <span
        aria-hidden="true"
        className="size-6 animate-spin rounded-full border-2 border-gray-300 border-t-gray-700"
      />
      <p>{label}</p>
      {isSlow && <p className="text-sm">{slowMessage}</p>}
    </div>
  );
}
