import { useAuth } from "../auth/authContext";

/** Above every page, the not-found page included, while a demo user is logged in. */
export function DemoBanner() {
  const auth = useAuth();
  if (auth.status !== "authenticated" || !auth.user.is_demo) {
    return null;
  }
  return (
    <p
      role="note"
      // Sets --banner-height in index.css, which pins the banner and makes room for it.
      data-demo-banner
      className="bg-amber-100 px-8 py-2 text-center text-sm text-amber-950 lg:sticky lg:top-0 lg:z-20 lg:h-(--banner-height)"
    >
      Shared demo. Anyone can see what you type, and it resets often. Don&apos;t enter real personal
      details.
    </p>
  );
}
