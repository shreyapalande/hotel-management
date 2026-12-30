import { Link } from "react-router";

import { Brand } from "./Brand";
import { EmptyState } from "./EmptyState";
import { textLinkClass } from "./linkStyles";

export function NotFoundPage() {
  return (
    <main className="px-4 pt-[clamp(2rem,8vh,6rem)] text-center">
      <p className="text-forest">
        <Brand />
      </p>
      <EmptyState title="Page not found">
        <Link to="/" className={textLinkClass}>
          Go to the home page
        </Link>
      </EmptyState>
    </main>
  );
}
