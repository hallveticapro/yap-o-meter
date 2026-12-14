import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "path";
import { writeServiceWorker } from "./server/service-worker-build.ts";

export default defineConfig({
  plugins: [react(), {
    name: "offline-classroom-cache",
    apply: "build",
    async writeBundle(options, bundle) {
      await writeServiceWorker(options.dir!, Object.keys(bundle));
    },
  }],
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "client", "src"),
      "@shared": path.resolve(import.meta.dirname, "shared"),
      "@assets": path.resolve(import.meta.dirname, "attached_assets"),
    },
  },
  root: path.resolve(import.meta.dirname, "client"),
  build: {
    outDir: path.resolve(import.meta.dirname, "dist/public"),
    emptyOutDir: true,
  },
  server: {
    fs: {
      strict: true,
      deny: ["**/.*"],
    },
  },
});
