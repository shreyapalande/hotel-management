import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
// vitest's defineConfig is Vite's, plus types for the `test` block.
import { defineConfig } from "vitest/config";

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    proxy: {
      // Same origin in dev: the browser calls /api on the Vite server, which
      // forwards it to FastAPI. 127.0.0.1, not localhost: Node may resolve
      // localhost to IPv6 (::1), but uvicorn listens on IPv4 only.
      "/api": "http://127.0.0.1:8000",
    },
  },
  test: {
    // Node is enough for the fetch client: fetch, Headers and Response are
    // built in. Component tests opt into a DOM per file with the comment
    // `// @vitest-environment jsdom` on their first line.
    environment: "node",
    setupFiles: ["./src/test/setup.ts"],
    // West of UTC on every machine (CI usually runs in UTC): there, reading
    // "2027-01-05" in local time shows January 4, so the date tests can catch it.
    env: { TZ: "America/New_York" },
  },
});
