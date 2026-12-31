import { Outlet } from "react-router";

import { useCurrentUser } from "../features/auth/authContext";
import { HomeLink } from "./HomeLink";
import { LogoutButton } from "./LogoutButton";

/** The top bar of logged-in pages outside a hotel. Hotel pages have PropertyLayout. */
export function AppLayout() {
  const user = useCurrentUser();

  return (
    <>
      <header className="bg-forest text-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-4 py-1.5 sm:px-8">
          <HomeLink />
          <div className="flex min-w-0 items-center gap-3 text-sm">
            <span className="truncate">{user.full_name}</span>
            <LogoutButton />
          </div>
        </div>
      </header>
      <Outlet />
    </>
  );
}
