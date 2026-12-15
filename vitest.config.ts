import { configDefaults, defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import path from "path";

const nodeTests = ["server/**/*.test.ts", "client/src/lib/**/*.test.ts"];

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "client", "src"),
      "@shared": path.resolve(import.meta.dirname, "shared"),
    },
  },
  test: {
    projects: [
      { extends: true, test: { name: "node", include: nodeTests } },
      {
        extends: true,
        test: {
          name: "dom",
          environment: "jsdom",
          setupFiles: ["./vitest.setup.ts"],
          exclude: [...configDefaults.exclude, ...nodeTests],
        },
      },
    ],
  },
});
