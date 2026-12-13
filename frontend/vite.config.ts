/// <reference types="vitest/config" />
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// The backend (FastAPI) runs on 127.0.0.1:8765; Vite proxies /api in dev.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: true,
    proxy: { "/api": "http://127.0.0.1:8765", "/avatars": "http://127.0.0.1:8765" },
  },
  build: {
    target: "es2022", chunkSizeWarningLimit: 1200,
    // second page: the stream co-host overlay for OBS (served by the backend at /overlay)
    rollupOptions: { input: { main: "index.html", overlay: "overlay.html" } },
  },
  test: { environment: "node", include: ["src/**/*.test.ts"] },
});
