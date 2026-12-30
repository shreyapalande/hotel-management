import { useOutletContext } from "react-router";

/** What GuestOnly gives the login page. */
export type GuestContext = {
  /** Where to go once logged in, instead of the page the user came from. null: undo. */
  setLanding: (path: string | null) => void;
};

export function useGuestContext(): GuestContext {
  return useOutletContext<GuestContext>();
}
