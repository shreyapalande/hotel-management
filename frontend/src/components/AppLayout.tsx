import { Link, Outlet, useNavigate } from "react-router";

import { useLogout } from "../api/auth";
import { useCurrentUser } from "../features/auth/authContext";
import { buttonClass } from "./buttonStyles";

/** Header for every logged-in page: home link, who is logged in, Log out. */
export function AppLayout() {
  const user = useCurrentUser();
  const logout = useLogout();
  const navigate = useNavigate();

  async function onLogout() {
    try {
      await logout.mutateAsync();
    } catch {
      // The session is forgotten locally even when the request fails.
    }
    // No `from`: the next person to log in on this browser must not land on
    // this user's page (it would only say "Property not found" for them).
    void navigate("/login", { replace: true });
  }

  return (
    <>
      <header className="border-b border-line">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-8 py-3">
          <Link to="/properties" className="font-semibold text-ink">
            Cabins
          </Link>
          <div className="flex items-center gap-3 text-sm text-muted">
            <span>{user.full_name}</span>
            <button
              type="button"
              onClick={() => void onLogout()}
              disabled={logout.isPending}
              className={buttonClass}
            >
              {logout.isPending ? "Logging out…" : "Log out"}
            </button>
          </div>
        </div>
      </header>
      <Outlet />
    </>
  );
}
