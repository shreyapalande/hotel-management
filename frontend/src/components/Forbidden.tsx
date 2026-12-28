import { EmptyState } from "./EmptyState";

/** For a typed address the role may not open. The API is the guard; this only explains. */
export function Forbidden() {
  return (
    <EmptyState title="Forbidden">
      <p>Your role at this property can&apos;t open this page.</p>
    </EmptyState>
  );
}
