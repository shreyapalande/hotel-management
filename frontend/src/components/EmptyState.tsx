import type { ReactNode } from "react";

type EmptyStateProps = {
  title: string;
  /** Optional explanation or action, e.g. a link to create the first item. */
  children?: ReactNode;
};

export function EmptyState({ title, children }: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center gap-2 p-8 text-center text-muted">
      <h2 className="text-lg">{title}</h2>
      {children}
    </div>
  );
}
