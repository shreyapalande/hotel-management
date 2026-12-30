import { useEffect, useState, type ReactNode } from "react";

import { Spinner } from "./Spinner";

export const SLOW_AFTER_MS = 3000;

type LoadingProps = {
  /** What is loading, for screen readers and as the visible text. */
  label?: string;
  /** Shown after SLOW_AFTER_MS, e.g. while the server wakes from a cold start. */
  slowMessage?: string;
};

export function Loading({ label = "Loading…", slowMessage }: LoadingProps) {
  return (
    // role="status" makes screen readers announce the text, also when it changes.
    <div role="status" className="flex flex-col items-center gap-3 p-8 text-muted">
      <Spinner />
      <p>{label}</p>
      {slowMessage !== undefined && <SlowMessage>{slowMessage}</SlowMessage>}
    </div>
  );
}

/** Appears SLOW_AFTER_MS after it is rendered. Put it inside a role="status". */
export function SlowMessage({ children }: { children: ReactNode }) {
  const [isSlow, setIsSlow] = useState(false);

  // A timer, not a fetch: effects are fine for this.
  useEffect(() => {
    const timer = setTimeout(() => setIsSlow(true), SLOW_AFTER_MS);
    return () => clearTimeout(timer);
  }, []);

  return isSlow ? <p className="text-sm">{children}</p> : null;
}
