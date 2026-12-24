import { useEffect, useId, useRef, useState, type ReactNode } from "react";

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
      className="m-auto w-full max-w-md rounded-lg p-6 shadow-xl backdrop:bg-black/30"
    >
      <h2 id={titleId} className="mb-4 text-lg font-semibold text-gray-900">
        {title}
      </h2>
      {children(close)}
    </dialog>
  );
}
