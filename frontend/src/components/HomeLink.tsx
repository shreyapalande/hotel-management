import { Link } from "react-router";

import { onForestFocus } from "./buttonStyles";
import { CabinMarkIcon } from "./icons";

/** "Cabins", to the list of properties. For the forest bars of both layouts. */
export function HomeLink() {
  return (
    <Link
      to="/properties"
      className={`inline-flex min-h-11 shrink-0 items-center gap-2 rounded-md font-serif text-[1.375rem] leading-none font-medium text-white lg:text-[1.625rem] ${onForestFocus}`}
    >
      <CabinMarkIcon />
      Cabins
    </Link>
  );
}
