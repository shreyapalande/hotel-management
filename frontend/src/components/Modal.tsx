import { useEffect, useId, useRef, useState, type ReactNode } from "react";

import { errorBoxClass } from "./messageStyles";

type ModalProps = {
  title: string;
  /** Called once the dialog has closed: Escape, a Cancel button, or after saving. */
  onClose: () => void;
  /** Gets `close`, for Cancel buttons and for closing after a successful save. */
  children: (close: () => void) => ReactNode;
};

/**
 * A native <dialog> opened with showModal(): the browser moves focus inside,
 * closes it on Escape, and makes the rest of the page inert. No library.
 * Render it only while open: {editing && <Modal ...>}.
 */
export function Modal({ title, onClose, children }: ModalProps) {
  // State, not a ref: `close` below is handed to children during render,
  // and render may read state but not ref.current.
  const [dialog, setDialog] = useState<HTMLDialogElement | null>(null);
  // The button that opened the dialog, to give focus back to.
  const openerRef = useRef<HTMLElement | null>(null);
  const titleId = useId();

  useEffect(() => {
    if (dialog === null) {
      return;
    }
    // StrictMode runs this effect twice. The second time focus is already
    // inside the dialog, so only take an element from outside it, and only once.
    const active = document.activeElement;
    if (openerRef.current === null && active instanceof HTMLElement && !dialog.contains(active)) {
      openerRef.current = active;
    }
    if (!dialog.open) {
      dialog.showModal();
    }
    // No cleanup that calls close(): close() fires a "close" event, which
    // would call onClose and unmount the dialog StrictMode has just mounted
    // again. Unmounting removes the dialog from the page anyway.
  }, [dialog]);

  const close = () => dialog?.close();

  return (
    <dialog
      ref={setDialog}
      aria-labelledby={titleId}
      onClose={() => {
        // Browsers usually do this themselves; this makes sure of it.
        openerRef.current?.focus();
        onClose();
      }}
      // The whole dialog scrolls under DialogActions. The scroll padding keeps a
      // focused field, its label and its error message clear of that bar.
      className="m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md scroll-pt-10 scroll-pb-32 overflow-y-auto rounded-lg px-6 pt-6 text-ink shadow-xl backdrop:bg-black/30 has-[[data-dialog-error]]:scroll-pb-56"
    >
      <h2 id={titleId} className="mb-4 text-2xl leading-tight wrap-anywhere">
        {title}
      </h2>
      {children(close)}
    </dialog>
  );
}

type DialogActionsProps = {
  /** Why saving failed, when it's about no single field. */
  error?: ReactNode;
  /** Cancel and the main button. */
  children: ReactNode;
};

/**
 * The last thing in a dialog's form: pinned to the bottom of the dialog, so the
 * buttons and the error show wherever the form is scrolled to. The dialog has no
 * bottom padding of its own: browsers would pin the bar above it.
 */
export function DialogActions({ error, children }: DialogActionsProps) {
  return (
    <div className="sticky bottom-0 -mx-6 flex flex-col gap-3 border-t border-line bg-white px-6 py-4">
      {error && (
        <p role="alert" data-dialog-error className={errorBoxClass}>
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">{children}</div>
    </div>
  );
}
