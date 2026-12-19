import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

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
});
