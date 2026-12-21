import { useLogout } from "../../api/auth";
import { useCurrentUser } from "../auth/authContext";

export function HomePage() {
  const user = useCurrentUser();
  const logout = useLogout();

  return (
    <main className="mx-auto max-w-5xl p-8">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold text-gray-900">Hello, {user.full_name}</h1>
        {/* After logout, RequireAuth sees "anonymous" and sends the user to /login. */}
        <button
          type="button"
          onClick={() => logout.mutate()}
          disabled={logout.isPending}
          className="rounded-md border border-gray-300 px-3 py-1.5 text-sm hover:bg-gray-50 disabled:opacity-50"
        >
          {logout.isPending ? "Logging out…" : "Log out"}
        </button>
      </div>
    </main>
  );
}
