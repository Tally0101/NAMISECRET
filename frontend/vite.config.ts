/// <reference types="vitest/config" />
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { resolve } from "node:path";

// The backend (FastAPI) runs on 127.0.0.1:8765; Vite proxies /api in dev.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: true,
    // /phone-api: the phone server (only running after "Let my phone connect" in the app)
    proxy: { "/api": "http://127.0.0.1:8765", "/avatars": "http://127.0.0.1:8765", "/phone-api": "http://127.0.0.1:8766" },
  },
  build: {
    target: "es2022", chunkSizeWarningLimit: 1200,
    // two pages: the desktop app, and the small phone page served by the phone server
    rollupOptions: { input: { main: resolve(__dirname, "index.html"), phone: resolve(__dirname, "phone.html") } },
  },
  test: { environment: "node", include: ["src/**/*.test.ts"] },
});
