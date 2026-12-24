import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

// React Testing Library unmounts rendered components after each test only when
// afterEach is a global, and we don't enable Vitest globals. Without this,
// one test's DOM would still be there in the next.
afterEach(() => {
  cleanup();
});

// jsdom (31.x) has <dialog> but no showModal() or close(). A minimal stand-in,
// so tests can open a modal, fill it in and close it. It does NOT copy the
// browser's focus handling or Escape-to-close: check those by hand.
// (Typed loosely: TypeScript's DOM types say these methods always exist.)
const dialogPrototype: { showModal?: unknown } | undefined =
  globalThis.HTMLDialogElement?.prototype;
if (dialogPrototype !== undefined && typeof dialogPrototype.showModal !== "function") {
  Object.assign(dialogPrototype, {
    showModal(this: HTMLDialogElement) {
      this.open = true;
    },
    close(this: HTMLDialogElement) {
      if (this.open) {
        this.open = false;
        this.dispatchEvent(new Event("close"));
      }
    },
  });
}
