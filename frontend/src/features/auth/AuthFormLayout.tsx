import type { ReactNode } from "react";

import { primaryButtonClass } from "../../components/buttonStyles";
import { pageTitleClass } from "../../components/headingStyles";
import { errorBoxClass } from "../../components/messageStyles";

type AuthFormLayoutProps = {
  title: string;
  /** The form's own error (not a field's), shown above the fields. */
  formError: string | undefined;
  children: ReactNode;
  footer: ReactNode;
};

export function AuthFormLayout({ title, formError, children, footer }: AuthFormLayoutProps) {
  return (
    <main className="mx-auto max-w-sm p-8">
      <h1 className={pageTitleClass}>{title}</h1>
      {formError !== undefined && (
        <p role="alert" className={`mt-4 ${errorBoxClass}`}>
          {formError}
        </p>
      )}
      <div className="mt-6">{children}</div>
      <p className="mt-6 text-sm text-muted">{footer}</p>
    </main>
  );
}

export function SubmitButton({ pending, children }: { pending: boolean; children: ReactNode }) {
  return (
    <button type="submit" disabled={pending} className={`${primaryButtonClass} w-full`}>
      {children}
    </button>
  );
}
