import { pageTitleClass } from "../../components/headingStyles";
import { Loading } from "../../components/Loading";

/**
 * The session check. The first request after a quiet spell can hit a Render
 * cold start (about 40 seconds), so the page says what the app is meanwhile.
 */
export function AuthLoading() {
  return (
    <main className="mx-auto flex max-w-md flex-col items-center gap-2 px-4 pt-24 text-center">
      <h1 className={pageTitleClass}>Hotel management system</h1>
      <p className="text-muted">
        A staff dashboard for cabin hotels: bookings, check-in and check-out, and a role for each
        colleague.
      </p>
      <Loading
        label="Checking your session…"
        slowMessage="The free server is waking up. This can take up to a minute."
      />
    </main>
  );
}
