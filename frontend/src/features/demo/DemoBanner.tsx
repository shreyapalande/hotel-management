import { useAuth } from "../auth/authContext";

/** Above every page, the not-found page included, while a demo user is logged in. */
export function DemoBanner() {
  const auth = useAuth();
  if (auth.status !== "authenticated" || !auth.user.is_demo) {
    return null;
  }
  return (
    <p role="note" className="bg-amber-100 px-8 py-2 text-center text-sm text-amber-950">
      Shared demo. Anyone can see what you type, and it resets often. Don&apos;t enter real personal
      details.
    </p>
  );
}
