import { useEffect, useEffectEvent, useState } from "react";

type GuestSearchProps = {
  /** The search in the URL; undefined when there is none. */
  q: string | undefined;
  /** Writes the search to the URL (with replace: true, so Back leaves the page). */
  onSearch: (q: string) => void;
};

const DELAY_MS = 300;

/**
 * A search box that waits until typing pauses before searching. What you type
 * lives here; the URL only gets the search once you stop for 300 ms.
 */
export function GuestSearch({ q, onSearch }: GuestSearchProps) {
  const urlQ = q ?? "";
  const [text, setText] = useState(urlQ);
  // The URL's q as of the last render. While typing, text and q differ until
  // the 300 ms pass, so comparing them alone would wipe every key press.
  const [seenQ, setSeenQ] = useState(urlQ);

  // q changed from outside (Back, Clear search): show it, unless it is what
  // the box already holds (our own search coming back, maybe with a trailing
  // space still being typed). React's "adjust state when a prop changes".
  if (urlQ !== seenQ) {
    setSeenQ(urlQ);
    if (urlQ !== text.trim()) {
      setText(urlQ);
    }
  }

  // An effect event: the timer below doesn't restart when the parent passes
  // a new onSearch function on each render.
  const search = useEffectEvent((value: string) => onSearch(value));

  useEffect(() => {
    const trimmed = text.trim();
    if (trimmed === urlQ) {
      return; // already searched (or the first render): nothing to do
    }
    // Each key press clears the last timer; leaving the page clears it too,
    // so a pending search never changes the URL after you've gone.
    const timer = setTimeout(() => search(trimmed), DELAY_MS);
    return () => clearTimeout(timer);
  }, [text, urlQ]);

  return (
    <label className="flex items-center gap-2 text-sm">
      Search
      <input
        type="search"
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="Name, email or phone"
        maxLength={100}
        className="w-64 rounded-md border border-gray-300 px-2 py-1"
      />
    </label>
  );
}
