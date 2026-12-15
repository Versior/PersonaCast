import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const sidecar = "http://127.0.0.1:8765";

export default defineConfig({
  base: "/",
  plugins: [react()],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  server: {
    host: "127.0.0.1",
    port: 5173,
    strictPort: true,
    proxy: {
      "/api": sidecar,
      "/ws": { target: sidecar, ws: true },
      "/uploads": sidecar,
      "/media": sidecar,
      "/demo": sidecar,
      "/health": sidecar,
    },
  },
  build: {
    outDir: "dist",
    rollupOptions: {
      input: {
        stage: fileURLToPath(new URL("./stage.html", import.meta.url)),
        console: fileURLToPath(new URL("./console.html", import.meta.url)),
      },
    },
  },
});
