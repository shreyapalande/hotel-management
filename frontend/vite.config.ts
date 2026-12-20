import react from "@vitejs/plugin-react";
// vitest's defineConfig is Vite's, plus types for the `test` block.
import { defineConfig } from "vitest/config";

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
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
    // built in. Component tests will need a DOM environment (jsdom) later.
    environment: "node",
  },
});
