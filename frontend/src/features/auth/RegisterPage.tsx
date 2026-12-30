import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { Link, useLocation } from "react-router";

import { useRegister } from "../../api/auth";
import { showSubmitError } from "../../components/formErrors";
import { textLinkClass } from "../../components/linkStyles";
import { TextField } from "../../components/TextField";
import { AuthFormLayout, SubmitButton } from "./AuthFormLayout";
import { registerSchema } from "./schemas";

export function RegisterPage() {
  const registerUser = useRegister();
  const location = useLocation();
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(registerSchema),
    defaultValues: { full_name: "", email: "", password: "" },
  });

  // As on the login page, GuestOnly navigates once the user is logged in.
  const onSubmit = handleSubmit(async (values) => {
    try {
      await registerUser.mutateAsync(values);
    } catch (error) {
      showSubmitError(error, setError, ["full_name", "email", "password"], {
        EMAIL_TAKEN: "email",
      });
    }
  });

  return (
    <AuthFormLayout
      title="Create an account"
      formError={errors.root?.server?.message}
      footer={
        <>
          Already registered?{" "}
          {/* state passed on, as on the login page: keeps where to go after. */}
          <Link to="/login" state={location.state} className={textLinkClass}>
            Log in
          </Link>
        </>
      }
    >
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        <TextField
          label="Name"
          autoComplete="name"
          error={errors.full_name?.message}
          className="min-h-12"
          {...register("full_name")}
        />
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
          // new-password: password managers offer to generate one here.
          autoComplete="new-password"
          error={errors.password?.message}
          className="min-h-12"
          {...register("password")}
        />
        <SubmitButton pending={isSubmitting}>
          {isSubmitting ? "Creating account…" : "Create account"}
        </SubmitButton>
      </form>
    </AuthFormLayout>
  );
}
