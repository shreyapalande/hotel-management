import { Link } from "react-router";

import { Brand } from "./Brand";
import { onForestFocus } from "./buttonStyles";

/** "Cabins", to the list of properties. For the forest bars of both layouts. */
export function HomeLink() {
  return (
    <Link
      to="/properties"
      className={`inline-flex min-h-11 shrink-0 items-center rounded-md text-white ${onForestFocus}`}
    >
      <Brand />
    </Link>
  );
}
