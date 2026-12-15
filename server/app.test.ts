import { afterAll, beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { Server } from "node:http";
import { createApp, serveStatic } from "./app";

describe("production delivery", () => {
  let directory: string;
  let server: Server;
  let origin: string;

  beforeAll(async () => {
    directory = await fs.mkdtemp(path.join(os.tmpdir(), "yap-delivery-"));
    await fs.mkdir(path.join(directory, "assets"));
    await Promise.all([
      fs.writeFile(path.join(directory, "index.html"), "<!doctype html><h1>Classroom meter</h1>"),
      fs.writeFile(path.join(directory, "assets/meter-1234abcd.js"), "window.meter=true"),
      fs.writeFile(path.join(directory, "sw.js"), "self.addEventListener('fetch',()=>{})"),
      fs.writeFile(path.join(directory, "site.webmanifest"), "{}"),
    ]);
    const app = createApp();
    serveStatic(app, directory);
    server = app.listen(0, "127.0.0.1");
    await new Promise<void>((resolve) => server.once("listening", resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("No test listener");
    origin = `http://127.0.0.1:${address.port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    await fs.rm(directory, { recursive: true, force: true });
  });

  it("serves health without persisting responses or exposing the framework", async () => {
    const response = await fetch(`${origin}/api/health`);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: "ok" });
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.has("x-powered-by")).toBe(false);
  });

  it.each(["/api", "/api/missing", "/api/health/extra"])("returns a JSON 404 for %s", async (url) => {
    const response = await fetch(origin + url);
    expect(response.status).toBe(404);
    expect(response.headers.get("content-type")).toContain("application/json");
    expect(await response.json()).toEqual({ message: "API route not found" });
  });

  it("rejects unsupported API writes without parsing or reflecting their body", async () => {
    const response = await fetch(`${origin}/api/health`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: '{"sensitive":"input", broken',
    });
    expect(response.status).toBe(404);
    expect(await response.text()).not.toContain("sensitive");
    const healthy = await fetch(`${origin}/api/health`);
    expect(healthy.status).toBe(200);
  });

  it.each(["/assets", "/assets/missing.js", "/assets/no-extension", "/sw-missing.js", "/missing.png"])(
    "does not disguise missing assets as successful HTML at %s",
    async (url) => {
      const response = await fetch(origin + url);
      expect(response.status).toBe(404);
      expect(response.headers.get("content-type")).not.toContain("text/html");
    },
  );

  it.each(["/", "/index.html", "/classroom"])("serves revalidated, unmodified classroom HTML at %s", async (url) => {
    const response = await fetch(origin + url);
    expect(response.status).toBe(200);
    expect(await response.text()).toContain("Classroom meter");
    expect(response.headers.get("cache-control")).toBe("no-cache, no-transform");
  });

  it.each(["/", "/assets/meter-1234abcd.js"])("handles partial reads and preconditions at %s", async (url) => {
    const full = await fetch(origin + url);
    const length = full.headers.get("content-length");
    const etag = full.headers.get("etag");
    expect(etag).toBeTruthy();
    const partial = await fetch(origin + url, { headers: { Range: "bytes=0-6" } });
    expect(partial.status).toBe(206);
    expect(partial.headers.get("content-range")).toBe(`bytes 0-6/${length}`);
    expect(await partial.text()).toBe((await full.text()).slice(0, 7));

    const missing = await fetch(origin + url, { headers: { Range: `bytes=${length}-` } });
    const stale = await fetch(origin + url, { headers: { "If-Match": '"older-release"' } });
    expect(missing.status).toBe(416);
    expect(missing.headers.get("content-range")).toBe(`bytes */${length}`);
    expect(stale.status).toBe(412);
    for (const failure of [missing, stale]) {
      expect(failure.headers.get("cache-control")).toBe("no-store");
      expect(failure.headers.get("content-type")).toContain("application/json");
      expect(failure.headers.get("etag")).not.toBe(etag);
      expect(failure.headers.has("last-modified")).toBe(false);
      expect(await failure.json()).toEqual({ message: expect.any(String) });
    }
  });

  it("returns a plain error for an unreadable address and keeps serving", async () => {
    const failure = await fetch(origin + "/%C3");
    expect(failure.status).toBe(400);
    expect(failure.headers.get("cache-control")).toBe("no-store");
    expect(await failure.json()).toEqual({ message: "Bad request" });
    const response = await fetch(origin + "/api/health");
    expect(response.ok).toBe(true);
  });

  it("allows long caching only for content-addressed assets", async () => {
    const script = await fetch(`${origin}/assets/meter-1234abcd.js`);
    expect(script.status).toBe(200);
    expect(script.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
    for (const url of ["/sw.js", "/site.webmanifest"]) {
      const response = await fetch(origin + url);
      expect(response.headers.get("cache-control")).toBe("no-cache");
    }
  });

  it.each(["/", "/api/health", "/missing.png"])("retains microphone and document security protections at %s", async (url) => {
    const response = await fetch(origin + url);
    expect(response.headers.get("permissions-policy")).toContain("microphone=(self)");
    expect(response.headers.get("permissions-policy")).toContain("camera=()");
    expect(response.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
    expect(response.headers.get("content-security-policy")).toContain("script-src 'self'");
    expect(response.headers.get("x-frame-options")).toBe("DENY");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");
  });
});
