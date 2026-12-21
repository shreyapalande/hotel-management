import type { ReactNode } from "react";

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
      <h1 className="text-2xl font-semibold text-gray-900">{title}</h1>
      {formError !== undefined && (
        <p role="alert" className="mt-4 rounded-md bg-red-50 p-3 text-sm text-red-800">
          {formError}
        </p>
      )}
      <div className="mt-6">{children}</div>
      <p className="mt-6 text-sm text-gray-600">{footer}</p>
    </main>
  );
}

export function SubmitButton({ pending, children }: { pending: boolean; children: ReactNode }) {
  return (
    <button
      type="submit"
      disabled={pending}
      className="w-full rounded-md bg-gray-900 px-3 py-2 font-medium text-white hover:bg-gray-700 disabled:opacity-50"
    >
      {children}
    </button>
  );
}
