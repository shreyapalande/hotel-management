import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import type { ReactNode } from "react";
import { BrowserRouter, MemoryRouter, type InitialEntry } from "react-router";

import { makeQueryClient } from "../api/queryClient";
import App from "../App";
import { AuthProvider } from "../features/auth/AuthProvider";

/**
 * The app as main.tsx renders it, at `entry`, with a fresh cache. `extra` is
 * rendered inside the router too, e.g. a button that goes Back. browserRouter:
 * the real one, for tests of what happens between two pages; `entry` is a path.
 */
export function renderApp(
  entry: InitialEntry = "/",
  extra?: ReactNode,
  browserRouter = false,
): QueryClient {
  const queryClient = makeQueryClient();
  // The app's retry rules, without the seconds of waiting between retries.
  queryClient.setDefaultOptions({
    queries: { ...queryClient.getDefaultOptions().queries, retryDelay: 0 },
  });
  const app = (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <App />
        {extra}
      </AuthProvider>
    </QueryClientProvider>
  );
  if (browserRouter) {
    window.history.replaceState(null, "", String(entry));
    render(<BrowserRouter>{app}</BrowserRouter>);
  } else {
    render(<MemoryRouter initialEntries={[entry]}>{app}</MemoryRouter>);
  }
  return queryClient;
}
