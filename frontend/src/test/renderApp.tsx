import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import { MemoryRouter, type InitialEntry } from "react-router";

import { makeQueryClient } from "../api/queryClient";
import App from "../App";
import { AuthProvider } from "../features/auth/AuthProvider";

/** The app as main.tsx renders it, at `entry`, with a fresh cache. */
export function renderApp(entry: InitialEntry = "/"): QueryClient {
  const queryClient = makeQueryClient();
  // The app's retry rules, without the seconds of waiting between retries.
  queryClient.setDefaultOptions({
    queries: { ...queryClient.getDefaultOptions().queries, retryDelay: 0 },
  });
  render(
    <MemoryRouter initialEntries={[entry]}>
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <App />
        </AuthProvider>
      </QueryClientProvider>
    </MemoryRouter>,
  );
  return queryClient;
}
