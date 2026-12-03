import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { resolve } from "node:path";

// MV3 needs separate entry bundles for the popup, dashboard, and background
// service worker — a single SPA entry point does not fit the extension's
// execution contexts. HTML entries live at the project root (not nested
// under src/) so Vite emits flat, predictable filenames that manifest.json
// can reference directly. There is no content script: Phase 4 settled on
// Google Picker as the selection flow (see README "Phase 4"), so there is
// no Drive DOM integration for a content script to perform.
export default defineConfig({
  plugins: [react()],
  build: {
    outDir: "dist",
    emptyOutDir: true,
    rollupOptions: {
      input: {
        popup: resolve(__dirname, "popup.html"),
        dashboard: resolve(__dirname, "dashboard.html"),
        background: resolve(__dirname, "src/background/service-worker.ts"),
      },
      output: {
        entryFileNames: "[name].js",
      },
    },
  },
  test: {
    // Vitest runs in Node, which has no IndexedDB; job-store.ts needs one.
    setupFiles: ["fake-indexeddb/auto"],
  },
});
