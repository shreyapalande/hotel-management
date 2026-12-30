import type { ReactNode } from "react";

/** Labels on the left, values on the right: a booking, a guest, a summary. */
export function DetailList({ children }: { children: ReactNode }) {
  return (
    <dl className="grid max-w-xl grid-cols-[6.5rem_minmax(0,1fr)] gap-x-4 gap-y-2.5 text-sm sm:grid-cols-[8rem_minmax(0,1fr)]">
      {children}
    </dl>
  );
}

type DetailProps = {
  label: string;
  /** For the line that matters most, e.g. Total. */
  strong?: boolean;
  children: ReactNode;
};

export function Detail({ label, strong = false, children }: DetailProps) {
  return (
    <>
      <dt className={strong ? "font-semibold text-ink" : "text-muted"}>{label}</dt>
      <dd className={`wrap-anywhere text-ink ${strong ? "font-semibold" : ""}`}>{children}</dd>
    </>
  );
}
