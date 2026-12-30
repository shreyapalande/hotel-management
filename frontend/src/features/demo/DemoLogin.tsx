import { useDemoStatus } from "../../api/auth";
import type { Role } from "../../api/types";
import { buttonClass } from "../../components/buttonStyles";
import { errorMessage } from "../../components/errorMessage";
import { textLinkClass } from "../../components/linkStyles";
import { errorBoxClass } from "../../components/messageStyles";
import { roleLabel } from "../properties/roles";

/** The role a visitor most likely wants to try first. */
const DEMO_ROLES: { role: Role; does: string }[] = [
  { role: "front_desk", does: "Check guests in and out, and make bookings" },
  { role: "manager", does: "Also cancel bookings, and change cabins, settings and the team" },
  { role: "owner", does: "Everything a Manager does, and manage the Managers" },
  { role: "viewer", does: "Look at everything, change nothing" },
];

type DemoLoginProps = {
  /** The role whose demo is being opened, or null. */
  opening: Role | null;
  /** The normal login is running. */
  disabled: boolean;
  /** Why the last try failed. */
  error: unknown;
  onChoose: (role: Role) => void;
};

/** "Try as Front desk" and the others. Not there at all when the demo is off. */
export function DemoLogin({ opening, disabled, error, onChoose }: DemoLoginProps) {
  const status = useDemoStatus();

  if (status.data === undefined && status.isError) {
    // Small and without role="alert": the normal login doesn't need the demo.
    return (
      <p className="mt-8 border-t border-line pt-6 text-sm text-muted">
        Couldn&apos;t check whether the demo is available.{" "}
        <button
          type="button"
          onClick={() => void status.refetch()}
          disabled={status.isFetching}
          className={textLinkClass}
        >
          Try again
        </button>
      </p>
    );
  }
  if (status.data?.enabled === false) {
    return null;
  }

  const waking = status.data === undefined;
  return (
    <section aria-labelledby="demo-title" className="mt-8 border-t border-line pt-6">
      <h2 id="demo-title">Or try the demo, no account needed</h2>
      {/* Always there, so screen readers announce it when its text changes. */}
      <p role="status" className="mt-1 text-sm text-muted">
        {waking && "Waking up the server…"}
        {opening !== null && "Preparing the demo hotel. This can take a few seconds…"}
      </p>
      {error !== null && opening === null && (
        <p role="alert" className={`mt-2 ${errorBoxClass}`}>
          {errorMessage(error)}
        </p>
      )}
      <div className="mt-3 flex flex-col gap-2">
        {DEMO_ROLES.map(({ role, does }) => (
          <button
            key={role}
            type="button"
            onClick={() => onChoose(role)}
            disabled={waking || disabled || opening !== null}
            className={buttonClass}
          >
            <span className="w-full text-left">
              <span className="block font-medium">
                {opening === role ? "Opening the demo…" : `Try as ${roleLabel[role]}`}
              </span>{" "}
              <span className="block text-muted">{does}</span>
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}
