import express, { type ErrorRequestHandler, type Express } from "express";
import path from "node:path";
import { registerRoutes } from "./routes";

const contentSecurityPolicy = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "worker-src 'self'",
  "manifest-src 'self'",
  "media-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join("; ");

export function createApp({ development = false }: { development?: boolean } = {}): Express {
  const app = express();
  app.disable("x-powered-by");
  app.use((_req, res, next) => {
    if (!development) res.setHeader("Content-Security-Policy", contentSecurityPolicy);
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader(
      "Permissions-Policy",
      "camera=(), geolocation=(), payment=(), usb=(), microphone=(self)",
    );
    next();
  });
  registerRoutes(app);
  return app;
}

export function serveStatic(app: Express, directory: string): void {
  app.use(express.static(directory, {
    index: false,
    redirect: false,
    setHeaders: (res, filePath) => {
      const relative = path.relative(directory, filePath).split(path.sep).join("/");
      res.setHeader(
        "Cache-Control",
        /^assets\/.+-[\w-]{8,}\.[\w.]+$/.test(relative)
          ? "public, max-age=31536000, immutable"
          : "no-cache",
      );
    },
  }));
  app.get("*", (req, res) => {
    if (path.extname(req.path) || req.path.startsWith("/assets/")) {
      res.status(404).type("text").send("Not found");
      return;
    }
    res.setHeader("Cache-Control", "no-cache");
    res.sendFile(path.join(directory, "index.html"));
  });
  app.use((_req, res) => {
    res.status(404).json({ message: "Not found" });
  });
  const handleError: ErrorRequestHandler = (error, _req, res, _next) => {
    const status = error.status === 400 || error instanceof URIError ? 400 : 500;
    res.status(status).json({ message: status === 400 ? "Bad request" : "Internal server error" });
  };
  app.use(handleError);
}
