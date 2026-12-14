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
    // extra pages: the stream co-host overlay for OBS (served by the backend at /overlay), Nami on
    // the game (/desk, in the see-through desk-overlay window), and
    // the small phone page (served only by the phone server)
    rollupOptions: { input: { main: resolve(__dirname, "index.html"), overlay: resolve(__dirname, "overlay.html"),
                              phone: resolve(__dirname, "phone.html"),
                              desk: resolve(__dirname, "desk.html"),
                              // the phone page's service worker: a fixed name at the root, so its scope is "/"
                              "phone-sw": resolve(__dirname, "src/phone/sw.ts") },
                     output: { entryFileNames: (c) => (c.name === "phone-sw" ? "phone-sw.js" : "assets/[name]-[hash].js") } },
  },
  test: { environment: "node", include: ["src/**/*.test.ts"] },
});
