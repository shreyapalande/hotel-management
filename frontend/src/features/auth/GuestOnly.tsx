import { Navigate, Outlet, useLocation } from "react-router";

import { ErrorState } from "../../components/ErrorState";
import { AuthLoading } from "./AuthLoading";
import { useAuth } from "./authContext";
import { redirectTarget } from "./redirect";

/**
 * Layout route for /login and /register. A logged-in user is sent on: to the
 * page RequireAuth sent them away from, or home. That also covers a successful
 * login, so the login form doesn't need to navigate itself.
 */
export function GuestOnly() {
  const auth = useAuth();
  const location = useLocation();

  switch (auth.status) {
    case "loading":
      return <AuthLoading />;
    case "error":
      return <ErrorState error={auth.error} onRetry={auth.retry} />;
    case "authenticated":
      return <Navigate to={redirectTarget(location.state)} replace />;
    case "anonymous":
      return <Outlet />;
  }
}
