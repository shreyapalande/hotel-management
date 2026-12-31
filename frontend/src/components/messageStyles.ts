/**
 * An error message. The red box, not only the red text, tells it apart from the
 * orange links; a link inside it is red too.
 */
export const errorBoxClass =
  "rounded-md border border-red-300 bg-red-50 p-3 text-sm text-red-800 [&_a]:text-inherit";

/** One line of warning inside a page, e.g. what a check-out means. Not in a box. */
export const warningTextClass = "text-sm text-amber-900";

/** Something to know before going on, e.g. "Birch was just booked". Not an error. */
export const noticeBoxClass =
  "rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900";
