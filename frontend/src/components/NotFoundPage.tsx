import { Link } from "react-router";

import { EmptyState } from "./EmptyState";

export function NotFoundPage() {
  return (
    <main className="mx-auto max-w-5xl p-8">
      <EmptyState title="Page not found">
        <Link to="/" className="text-blue-700 underline">
          Go to the home page
        </Link>
      </EmptyState>
    </main>
  );
}
