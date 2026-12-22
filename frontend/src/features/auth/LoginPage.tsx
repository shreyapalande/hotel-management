import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { Link, useLocation } from "react-router";

import { useLogin } from "../../api/auth";
import { showSubmitError } from "../../components/formErrors";
import { TextField } from "../../components/TextField";
import { AuthFormLayout, SubmitButton } from "./AuthFormLayout";
import { loginSchema } from "./schemas";

export function LoginPage() {
  const login = useLogin();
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

  return (
    <AuthFormLayout
      title="Log in"
      formError={errors.root?.server?.message}
      footer={
        <>
          No account?{" "}
          {/* state passed on: an invitee who registers instead still comes
              back to the page they were sent away from (e.g. /invite#token). */}
          <Link to="/register" state={location.state} className="text-blue-700 underline">
            Create one
          </Link>
        </>
      }
    >
      {/* noValidate: the browser's own bubbles would show before our messages. */}
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        <TextField
          label="Email"
          type="email"
          autoComplete="email"
          error={errors.email?.message}
          {...register("email")}
        />
        <TextField
          label="Password"
          type="password"
          autoComplete="current-password"
          error={errors.password?.message}
          {...register("password")}
        />
        <SubmitButton pending={isSubmitting}>
          {isSubmitting ? "Logging in…" : "Log in"}
        </SubmitButton>
      </form>
    </AuthFormLayout>
  );
}
