import type { ReactNode } from "react";

// Drawn by hand on a 24 x 24 grid, in the colour of the text around them.
// Always next to a text label, so screen readers skip them.

function Icon({ size = "size-5", children }: { size?: string; children: ReactNode }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`${size} shrink-0`}
    >
      {children}
    </svg>
  );
}

/** The app's own mark: an A-frame cabin. */
export function CabinMarkIcon() {
  return (
    <Icon>
      <path d="M12 3 3 20h18L12 3Z" />
      <path d="M9.5 20v-5h5v5" />
    </Icon>
  );
}

export function TodayIcon() {
  return (
    <Icon>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4" />
    </Icon>
  );
}

export function BookingsIcon() {
  return (
    <Icon>
      <rect x="4" y="5" width="16" height="15" rx="2" />
      <path d="M4 10h16M8 3v4M16 3v4" />
    </Icon>
  );
}

export function CabinsIcon() {
  return (
    <Icon>
      <path d="m3 11 9-7 9 7" />
      <path d="M5.5 9.5V20h13V9.5M10 20v-6h4v6" />
    </Icon>
  );
}

export function GuestsIcon() {
  return (
    <Icon>
      <circle cx="12" cy="8" r="4" />
      <path d="M4.5 20a7.5 7.5 0 0 1 15 0" />
    </Icon>
  );
}

export function TeamIcon() {
  return (
    <Icon>
      <circle cx="9" cy="8.5" r="3.5" />
      <path d="M2.5 19.5a6.5 6.5 0 0 1 13 0M16 5.3a3.5 3.5 0 0 1 0 6.4M18.5 14.5a6.5 6.5 0 0 1 3 5" />
    </Icon>
  );
}

export function SettingsIcon() {
  return (
    <Icon>
      <path d="M4 8h8M18 8h2M4 16h2M12 16h8" />
      <circle cx="15" cy="8" r="3" />
      <circle cx="9" cy="16" r="3" />
    </Icon>
  );
}

/** An arrow going in through a door. */
export function ArrivalsIcon() {
  return (
    <Icon>
      <path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4M4 12h11M11 8l4 4-4 4" />
    </Icon>
  );
}

/** An arrow going out through a door. */
export function DeparturesIcon() {
  return (
    <Icon>
      <path d="M10 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4M9 12h11M16 8l4 4-4 4" />
    </Icon>
  );
}

/** A moon: guests who stay another night. */
export function StayingIcon() {
  return (
    <Icon>
      <path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5Z" />
    </Icon>
  );
}

/** Smaller: it goes inside a button, before its text. */
export function PlusIcon() {
  return (
    <Icon size="size-4">
      <path d="M12 5v14M5 12h14" />
    </Icon>
  );
}

/** A small red cross, as big as the dots of the other booking statuses. */
export function CancelledIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 10 10"
      fill="none"
      strokeWidth="2"
      strokeLinecap="round"
      className="size-2.5 shrink-0 stroke-red-600"
    >
      <path d="m1.5 1.5 7 7M8.5 1.5l-7 7" />
    </svg>
  );
}

/** Before the name of the page or step it goes back to. */
export function BackIcon() {
  return (
    <Icon size="size-4">
      <path d="M19 12H5M11 6l-6 6 6 6" />
    </Icon>
  );
}

/** At the end of a row that opens something. */
export function ForwardIcon() {
  return (
    <Icon>
      <path d="M5 12h14M13 6l6 6-6 6" />
    </Icon>
  );
}
