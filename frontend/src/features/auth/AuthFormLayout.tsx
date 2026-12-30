import type { ReactNode } from "react";

import hillsTall from "../../assets/hills-tall.svg";
import hills from "../../assets/hills.svg";
import { Brand } from "../../components/Brand";
import { largePrimaryButtonClass } from "../../components/buttonStyles";
import { formColumnClass } from "../../components/formColumn";
import { pageTitleClass } from "../../components/headingStyles";
import { errorBoxClass } from "../../components/messageStyles";

type AuthFormLayoutProps = {
  title: string;
  /** The form's own error (not a field's), shown above the fields. */
  formError: string | undefined;
  /** The form. */
  children: ReactNode;
  /** Right under the form: the link to the other page. */
  footer: ReactNode;
  /** Below everything else: the demo. */
  extra?: ReactNode;
};

/** Log in and Create an account: a strip with the picture on top, two halves from lg. */
export function AuthFormLayout({ title, formError, children, footer, extra }: AuthFormLayoutProps) {
  return (
    <div className="lg:grid lg:grid-cols-2">
      {/* One <picture>, so only the file that is shown is downloaded: an <img>
          hidden with CSS would be downloaded too. 64rem is Tailwind's lg. */}
      <picture className="block lg:sticky lg:top-0 lg:order-last lg:h-dvh">
        <source media="(min-width: 64rem)" srcSet={hillsTall} />
        <img
          src={hills}
          alt=""
          className="h-[150px] w-full object-cover object-right-bottom lg:h-full lg:object-bottom"
        />
      </picture>
      {/* From the top, not centred: the form would jump when the demo list goes. */}
      <main className={`${formColumnClass} pt-8 lg:pt-[clamp(2rem,8vh,6rem)]`}>
        <p className="mb-6 text-forest">
          <Brand />
        </p>
        <h1 className={pageTitleClass}>{title}</h1>
        {formError !== undefined && (
          <p role="alert" className={`mt-4 ${errorBoxClass}`}>
            {formError}
          </p>
        )}
        <div className="mt-6">{children}</div>
        <p className="mt-4 text-sm text-muted">{footer}</p>
        {extra}
      </main>
    </div>
  );
}

export function SubmitButton({ pending, children }: { pending: boolean; children: ReactNode }) {
  return (
    <button type="submit" disabled={pending} className={largePrimaryButtonClass}>
      {children}
    </button>
  );
}
