const CACHE_PREFIX = "yap-o-meter-static-";
const CACHE_NAME = CACHE_PREFIX + "__YAP_RELEASE__";
const PRECACHE_ASSETS = ["__YAP_PRECACHE__"];
const assetPaths = new Set(PRECACHE_ASSETS);

async function installed(path) {
  try {
    return await caches.match(path, { cacheName: CACHE_NAME });
  } catch {
    return undefined;
  }
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      cache.addAll(PRECACHE_ASSETS.map((url) => new Request(url, { cache: "reload" }))),
    ),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(
      keys.filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
        .map((key) => caches.delete(key)),
    )).then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin ||
      url.pathname === "/api" || url.pathname.startsWith("/api/")) return;

  if (request.mode === "navigate" && (url.pathname === "/" || !assetPaths.has(url.pathname))) {
    if (url.pathname !== "/index.html" &&
        (url.pathname === "/assets" || url.pathname.startsWith("/assets/") || /\.[^/]*$/.test(url.pathname))) return;
    event.respondWith((async () => {
      try {
        const response = await fetch(request, { cache: "no-store" });
        return response.status >= 500 ? (await installed("/")) || response : response;
      } catch {
        return (await installed("/")) || Response.error();
      }
    })());
    return;
  }

  if (url.search || !assetPaths.has(url.pathname)) return;
  event.respondWith(installed(url.pathname).then((cached) => cached || fetch(request)));
});
