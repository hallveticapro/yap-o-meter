import type { Express } from "express";
import fs from "node:fs/promises";
import path from "node:path";
import { createServer as createViteServer } from "vite";
import type { Server } from "node:http";
import viteConfig from "../vite.config";

export async function setupVite(app: Express, server: Server) {
  const vite = await createViteServer({
    ...viteConfig,
    configFile: false,
    server: {
      ...viteConfig.server,
      middlewareMode: true,
      hmr: { server },
      allowedHosts: (process.env.DEV_ALLOWED_HOSTS || "")
        .split(",")
        .map((host) => host.trim())
        .filter(Boolean),
    },
    appType: "custom",
  });

  app.use(vite.middlewares);
  app.get("*", async (req, res, next) => {
    if (path.extname(req.path)) {
      res.status(404).type("text").send("Not found");
      return;
    }
    try {
      const template = await fs.readFile(
        path.resolve(import.meta.dirname, "../client/index.html"),
        "utf-8",
      );
      const page = await vite.transformIndexHtml(req.originalUrl, template);
      res.status(200).type("html").send(page);
    } catch (error) {
      vite.ssrFixStacktrace(error as Error);
      next(error);
    }
  });
  server.once("close", () => void vite.close());
}
