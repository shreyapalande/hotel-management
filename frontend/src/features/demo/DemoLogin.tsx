import { useDemoStatus } from "../../api/auth";
import type { Role } from "../../api/types";
import { listRowButtonClass } from "../../components/buttonStyles";
import { errorMessage } from "../../components/errorMessage";
import { sectionTitleClass } from "../../components/headingStyles";
import { ForwardIcon } from "../../components/icons";
import { textLinkClass } from "../../components/linkStyles";
import { SlowMessage } from "../../components/Loading";
import { errorBoxClass } from "../../components/messageStyles";
import { Spinner } from "../../components/Spinner";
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
      <h2 id="demo-title" className={sectionTitleClass}>
        Or try the demo, no account needed
      </h2>
      {/* Always there, so screen readers announce it when its text changes. One line
          is kept free for it: the rows mustn't move just when they can be clicked. */}
      <div role="status" className="mt-1 min-h-5 text-sm">
        {waking && (
          <>
            <div className="flex items-center gap-2">
              <Spinner size="size-4" />
              <p>Waking up the server…</p>
            </div>
            <SlowMessage>This can take up to a minute the first time.</SlowMessage>
          </>
        )}
        {opening !== null && <p>Preparing the demo hotel. This can take a few seconds…</p>}
      </div>
      {error !== null && opening === null && (
        <p role="alert" className={`mt-2 ${errorBoxClass}`}>
          {errorMessage(error)}
        </p>
      )}
      <ul className="mt-2 divide-y divide-line border-y border-line">
        {DEMO_ROLES.map(({ role, does }) => (
          <li key={role}>
            <button
              type="button"
              onClick={() => onChoose(role)}
              disabled={waking || disabled || opening !== null}
              // The one being opened doesn't fade with the others.
              className={`${listRowButtonClass} ${opening === role ? "" : "disabled:opacity-50"}`}
            >
              <span className="flex-1">
                <span className="block font-bold group-enabled:group-hover:underline">
                  {opening === role ? "Opening the demo…" : `Try as ${roleLabel[role]}`}
                </span>{" "}
                <span className="block text-muted">{does}</span>
              </span>
              <span className="flex text-ember">
                {opening === role ? <Spinner size="size-5" /> : <ForwardIcon />}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
