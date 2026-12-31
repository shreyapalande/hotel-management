import { useNavigate } from "react-router";

import { useLogout } from "../api/auth";
import { onForestButtonClass } from "./buttonStyles";

/** For the forest bars of both layouts. */
export function LogoutButton() {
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
    <button
      type="button"
      onClick={() => void onLogout()}
      disabled={logout.isPending}
      className={onForestButtonClass}
    >
      {logout.isPending ? "Logging out…" : "Log out"}
    </button>
  );
}
