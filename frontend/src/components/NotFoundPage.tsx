import { Link } from "react-router";

import { EmptyState } from "./EmptyState";
import { textLinkClass } from "./linkStyles";

export function NotFoundPage() {
  return (
    <main className="mx-auto max-w-5xl p-8">
      <EmptyState title="Page not found">
        <Link to="/" className={textLinkClass}>
          Go to the home page
        </Link>
      </EmptyState>
    </main>
  );
}
