// Tailwind classes shared by every button, and by links that look like one.
// Need another colour? Add a style here. Don't append colour classes to these:
// which one wins would depend on the order of Tailwind's CSS.

const focusOutline =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-forest";

// inline-flex centres the text of a link too: min-height alone wouldn't.
const unsized = `inline-flex items-center justify-center gap-2 rounded-md px-4 py-2 text-sm disabled:opacity-50 ${focusOutline}`;

const base = `${unsized} min-h-11`;

const rowBase = `rounded-md border bg-white px-2 py-1 text-sm hover:bg-staying disabled:opacity-50 ${focusOutline}`;

// text-ink: in muted text it would take that colour, and look disabled.
export const buttonClass = `${base} border border-field bg-white text-ink hover:bg-staying`;

const primaryColours = "bg-ember font-medium text-white hover:bg-ember-dark";

export const primaryButtonClass = `${base} ${primaryColours}`;

/** The one button of Log in, Create account and the invite: as high as their inputs. */
export const largePrimaryButtonClass = `${unsized} min-h-12 w-full ${primaryColours}`;

/** A whole row of a list as one button, with thin lines between the rows. Fading is up to the row. */
export const listRowButtonClass = `group flex min-h-11 w-full items-center gap-4 py-3 text-left text-sm ${focusOutline}`;

/** Check in on the Today page. */
export const forestButtonClass = `${base} bg-forest font-medium text-white hover:bg-forest-light`;

/** Check out of a guest who leaves today, on the Today page. */
export const emberOutlineButtonClass = `${base} border border-ember bg-white text-ember-dark hover:bg-staying`;

/** The second click of something that can't be undone: "Confirm cancel". */
export const dangerButtonClass = `${base} border border-red-600 bg-white text-red-700 hover:bg-staying`;

/** Buttons inside a table or list row: smaller. */
export const rowButtonClass = `${rowBase} border-field text-ink`;

export const rowDangerButtonClass = `${rowBase} border-red-600 text-red-700`;

/** Focus outline on the forest bars, where the forest one can't be seen. */
export const onForestFocus =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white";

export const onForestButtonClass = `inline-flex min-h-11 shrink-0 items-center justify-center rounded-md border border-white/50 px-4 py-2 text-sm text-white hover:bg-forest-light disabled:opacity-50 ${onForestFocus}`;
