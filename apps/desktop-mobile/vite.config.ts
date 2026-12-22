import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Relative base so the same bundle loads from tauri://localhost, https://localhost
// (Capacitor Android) and the dev server.
export default defineConfig({
  base: "./",
  plugins: [react()],
  server: {
    host: "127.0.0.1",
    port: 5173,
    strictPort: true,
  },
  preview: {
    host: "127.0.0.1",
    port: 4173,
    strictPort: true,
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    sourcemap: false,
    target: "es2022",
  },
});
