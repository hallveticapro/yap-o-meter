import { beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs/promises";
import vm from "node:vm";

const template = await fs.readFile(new URL("../client/public/sw.js", import.meta.url), "utf-8");
const origin = "https://meter.example";
const assets = ["/", "/assets/meter-1234abcd.js", "/credits.txt", "/site.webmanifest"];
type WorkerEvent = {
  request?: { method: string; mode: string; url: string };
  waitUntil: (promise: Promise<unknown>) => void;
  respondWith: (promise: Promise<Response>) => void;
};
type WorkerHandler = (event: WorkerEvent) => void;

describe("offline classroom delivery", () => {
  let handlers: Map<string, WorkerHandler>;
  let requests: Request[];
  let cached: Map<string, Response>;
  let network: ReturnType<typeof vi.fn>;
  let deleteCache: ReturnType<typeof vi.fn>;
  let claim: ReturnType<typeof vi.fn>;
  let skipWaiting: ReturnType<typeof vi.fn>;
  let cachePut: ReturnType<typeof vi.fn>;
  let cacheKeys: ReturnType<typeof vi.fn>;
  let match: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    handlers = new Map();
    requests = [];
    cached = new Map([
      ["/", new Response("installed release A", { headers: { "Content-Type": "text/html" } })],
      ["/assets/meter-1234abcd.js", new Response("release A code")],
    ]);
    network = vi.fn(async () => new Response("release B from network"));
    deleteCache = vi.fn(async () => true);
    claim = vi.fn(async () => {});
    skipWaiting = vi.fn();
    cachePut = vi.fn();
    cacheKeys = vi.fn(async () => requests);
    match = vi.fn(async (key: string) => cached.get(key)?.clone());
    const cache = {
      match,
      keys: cacheKeys,
      put: cachePut,
      addAll: vi.fn(async (incoming: Request[]) => { requests.push(...incoming); }),
    };
    vm.runInNewContext(
      template.replace('"__YAP_RELEASE__"', '"release-a"')
        .replace('["__YAP_PRECACHE__"]', JSON.stringify(assets)),
      {
        self: {
          location: { origin },
          clients: { claim },
          skipWaiting,
          addEventListener: (name: string, handler: WorkerHandler) => handlers.set(name, handler),
        },
        caches: {
          open: vi.fn(async () => cache),
          match,
          keys: vi.fn(async () => ["yap-o-meter-static-v1", "yap-o-meter-static-release-a", "unrelated-app-cache"]),
          delete: deleteCache,
        },
        fetch: network,
        URL,
        Response,
        Request: class extends Request {
          constructor(url: string, options: RequestInit) { super(new URL(url, origin), options); }
        },
      },
    );
  });

  async function dispatch(name: string, request?: WorkerEvent["request"]) {
    let response: Promise<Response> | undefined;
    let finished = Promise.resolve<unknown>(undefined);
    handlers.get(name)!({
      request,
      waitUntil: (promise) => { finished = promise; },
      respondWith: (promise) => { response = promise; },
    });
    await finished;
    return response;
  }

  const request = (pathname: string, mode = "cors", method = "GET") => ({
    method,
    mode,
    url: new URL(pathname, origin).href,
  });

  it("reloads mutable files while reusing the browser's fresh fingerprinted bundle", async () => {
    await dispatch("install");
    expect(requests.map((item) => new URL(item.url).pathname)).toEqual(assets);
    expect(requests.map((item) => item.cache)).toEqual(["reload", "default", "reload", "reload"]);
    expect(skipWaiting).not.toHaveBeenCalled();
  });

  it.each([[], ["/"], ["/", "/assets/old.js", "/credits.txt", "/site.webmanifest"]])(
    "rejects an install when a successful cache write loses assets (%#)",
    async (...paths) => {
      cacheKeys.mockResolvedValueOnce(paths.map((url) => new Request(new URL(url, origin))));
      await expect(dispatch("install")).rejects.toThrow(/incomplete/i);
      expect(deleteCache).not.toHaveBeenCalled();
      expect(claim).not.toHaveBeenCalled();
    },
  );

  it("propagates a failed cache read during install without touching the active release", async () => {
    cacheKeys.mockRejectedValueOnce(new Error("Storage unavailable"));
    await expect(dispatch("install")).rejects.toThrow("Storage unavailable");
    expect(deleteCache).not.toHaveBeenCalled();
    expect(claim).not.toHaveBeenCalled();
  });

  it("removes only obsolete caches owned by this app after activation", async () => {
    await dispatch("activate");
    expect(deleteCache).toHaveBeenCalledTimes(1);
    expect(deleteCache).toHaveBeenCalledWith("yap-o-meter-static-v1");
    expect(claim).toHaveBeenCalledTimes(1);
  });

  it("uses current online HTML and retains a coherent installed release for offline use", async () => {
    const online = await dispatch("fetch", request("/", "navigate"));
    expect(await online?.text()).toBe("release B from network");
    expect(match).not.toHaveBeenCalled();
    network.mockRejectedValueOnce(new TypeError("offline"));
    const offline = await dispatch("fetch", request("/", "navigate"));
    expect(await offline?.text()).toBe("installed release A");
    expect(cachePut).not.toHaveBeenCalled();
  });

  it.each(["/classroom", "/index.html?from=bookmark#meter"])("shows the installed app offline at %s", async (path) => {
    network.mockRejectedValueOnce(new TypeError("offline"));
    const response = await dispatch("fetch", request(path, "navigate"));
    expect(await response?.text()).toBe("installed release A");
  });

  it("shows the actual artwork credits when a teacher opens the link offline", async () => {
    cached.set("/credits.txt", new Response("Classroom artwork credits"));
    network.mockRejectedValueOnce(new TypeError("offline"));
    const response = await dispatch("fetch", request("/credits.txt", "navigate"));
    expect(await response?.text()).toBe("Classroom artwork credits");
  });

  it("falls back to the installed app during a server failure", async () => {
    network.mockResolvedValueOnce(new Response("unavailable", { status: 503 }));
    const response = await dispatch("fetch", request("/", "navigate"));
    expect(await response?.text()).toBe("installed release A");
  });

  it("preserves genuine document 404s", async () => {
    network.mockResolvedValueOnce(new Response("missing", { status: 404 }));
    const response = await dispatch("fetch", request("/missing", "navigate"));
    expect(response?.status).toBe(404);
    expect(await response?.text()).toBe("missing");
  });

  it("loads static files from the network when the browser revokes cache access", async () => {
    match.mockRejectedValueOnce(new Error("Cache storage blocked"));
    const response = await dispatch("fetch", request("/assets/meter-1234abcd.js"));
    expect(await response?.text()).toBe("release B from network");
    expect(network).toHaveBeenCalledTimes(1);
    expect(cachePut).not.toHaveBeenCalled();
  });

  it("preserves the upstream failure when the cache also fails", async () => {
    match.mockRejectedValueOnce(new Error("Cache storage blocked"));
    network.mockResolvedValueOnce(new Response("upgrading", { status: 503 }));
    const response = await dispatch("fetch", request("/", "navigate"));
    expect(response?.status).toBe(503);
    expect(await response?.text()).toBe("upgrading");
    expect(network).toHaveBeenCalledTimes(1);
  });

  it("serves the installed immutable bundle without a network request", async () => {
    const response = await dispatch("fetch", request("/assets/meter-1234abcd.js"));
    expect(await response?.text()).toBe("release A code");
    expect(match).toHaveBeenCalledWith("/assets/meter-1234abcd.js", { cacheName: "yap-o-meter-static-release-a" });
    expect(network).not.toHaveBeenCalled();
  });

  it.each([
    ["/api", "cors", "GET"],
    ["/api/health", "navigate", "GET"],
    ["/missing.js", "navigate", "GET"],
    ["/assets", "navigate", "GET"],
    ["/assets/missing", "navigate", "GET"],
    ["/unknown.png", "navigate", "GET"],
    ["/assets/meter-1234abcd.js?unbounded=1", "cors", "GET"],
    ["/unknown.png", "cors", "GET"],
    ["https://other.example/image.png", "cors", "GET"],
    ["/", "cors", "POST"],
  ])("leaves requests outside the bounded static cache alone at %s", async (pathname, mode, method) => {
    expect(await dispatch("fetch", request(pathname, mode, method))).toBeUndefined();
    expect(network).not.toHaveBeenCalled();
  });

  it("does not cache unsuccessful static responses", async () => {
    network.mockResolvedValueOnce(new Response("missing", { status: 404 }));
    const response = await dispatch("fetch", request("/site.webmanifest"));
    expect(response?.status).toBe(404);
    expect(cachePut).not.toHaveBeenCalled();
  });

  it("reports an offline failure if the installation cache was removed", async () => {
    cached.clear();
    network.mockRejectedValueOnce(new TypeError("offline"));
    const response = await dispatch("fetch", request("/", "navigate"));
    expect(response?.type).toBe("error");
  });
});
