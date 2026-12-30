import type { ReactNode } from "react";

import { sectionTitleClass } from "./headingStyles";

type EmptyStateProps = {
  title: string;
  /** Optional explanation or action, e.g. a link to create the first item. */
  children?: ReactNode;
};

export function EmptyState({ title, children }: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center gap-3 p-8 text-center text-muted wrap-anywhere">
      <h2 className={`text-ink ${sectionTitleClass}`}>{title}</h2>
      {children}
    </div>
  );
}
