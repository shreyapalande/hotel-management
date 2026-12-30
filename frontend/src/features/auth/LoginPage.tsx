import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Link, useLocation } from "react-router";

import { useDemoLogin, useLogin } from "../../api/auth";
import type { Role } from "../../api/types";
import { showSubmitError } from "../../components/formErrors";
import { textLinkClass } from "../../components/linkStyles";
import { TextField } from "../../components/TextField";
import { DemoLogin } from "../demo/DemoLogin";
import { AuthFormLayout, SubmitButton } from "./AuthFormLayout";
import { useGuestContext } from "./guestContext";
import { loginSchema } from "./schemas";

export function LoginPage() {
  const login = useLogin();
  const { setLanding } = useGuestContext();
  const demoLogin = useDemoLogin((propertyId) => setLanding(`/p/${propertyId}`));
  // Not demoLogin.isPending: that arrives a moment later, and a fast second
  // click would start a second login.
  const [opening, setOpening] = useState<Role | null>(null);
  const location = useLocation();
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: "", password: "" },
  });

  // handleSubmit runs this only when the schema passes. No navigation here:
  // once "me" holds the user, GuestOnly sends them on.
  const onSubmit = handleSubmit(async (values) => {
    try {
      await login.mutateAsync(values);
    } catch (error) {
      showSubmitError(error, setError, ["email", "password"]);
    }
  });

  async function openDemo(role: Role) {
    setOpening(role);
    try {
      await demoLogin.mutateAsync(role);
    } catch {
      setOpening(null); // DemoLogin shows demoLogin.error
      setLanding(null); // a normal login after this goes where it always does
    }
  }

  return (
    <AuthFormLayout
      title="Log in"
      formError={errors.root?.server?.message}
      footer={
        <>
          No account?{" "}
          {/* state passed on: an invitee who registers instead still comes
              back to the page they were sent away from (e.g. /invite#token). */}
          <Link to="/register" state={location.state} className={textLinkClass}>
            Create one
          </Link>
        </>
      }
      extra={
        <DemoLogin
          opening={opening}
          disabled={isSubmitting}
          error={demoLogin.error}
          onChoose={(role) => void openDemo(role)}
        />
      }
    >
      {/* noValidate: the browser's own bubbles would show before our messages. */}
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        <TextField
          label="Email"
          type="email"
          autoComplete="email"
          error={errors.email?.message}
          className="min-h-12"
          {...register("email")}
        />
        <TextField
          label="Password"
          type="password"
          autoComplete="current-password"
          error={errors.password?.message}
          className="min-h-12"
          {...register("password")}
        />
        <SubmitButton pending={isSubmitting || opening !== null}>
          {isSubmitting ? "Logging in…" : "Log in"}
        </SubmitButton>
      </form>
    </AuthFormLayout>
  );
}
