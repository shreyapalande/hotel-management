import { Navigate, Outlet, useLocation } from "react-router";

import { ErrorState } from "../../components/ErrorState";
import { AuthLoading } from "./AuthLoading";
import { useAuth } from "./authContext";
import { redirectStateFor } from "./redirect";

/** Layout route for pages that need a logged-in user. */
export function RequireAuth() {
  const auth = useAuth();
  const location = useLocation();

  switch (auth.status) {
    case "loading":
      return <AuthLoading />;
    case "error":
      return <ErrorState error={auth.error} onRetry={auth.retry} />;
    case "anonymous":
      // replace: Back shouldn't return to a page that only redirects again.
      return <Navigate to="/login" replace state={redirectStateFor(location)} />;
    case "authenticated":
      return <Outlet />;
  }
}
