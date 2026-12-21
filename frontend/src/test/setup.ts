import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

// React Testing Library unmounts rendered components after each test only when
// afterEach is a global, and we don't enable Vitest globals. Without this,
// one test's DOM would still be there in the next.
afterEach(() => {
  cleanup();
});
