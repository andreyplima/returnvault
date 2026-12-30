/* ReturnVault app-shell cache.
 * HTML: network-first, so a new deploy is always picked up when online.
 * Hashed Next.js build assets: cache-first (file names change per build).
 * Never intercepts cross-origin requests (AppSync, Cognito, S3) or /api,
 * and never caches runtime configuration. */
const CACHE = "returnvault-shell-v1";
const SHELL = "/";

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      try {
        const cache = await caches.open(CACHE);
        const res = await fetch(SHELL, { cache: "reload" });
        if (res.ok) await cache.put(SHELL, res);
      } catch (_) {
        // Install still succeeds; the shell is cached on a later visit.
      }
      await self.skipWaiting();
    })()
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((k) => k.startsWith("returnvault-") && k !== CACHE)
          .map((k) => caches.delete(k))
      );
      await self.clients.claim();
    })()
  );
});

async function trimCache(cache) {
  const keys = await cache.keys();
  const assets = keys.filter((req) =>
    new URL(req.url).pathname.startsWith("/_next/static/")
  );
  // Keep the cache bounded across many deploys.
  for (let i = 0; i < assets.length - 80; i += 1) {
    await cache.delete(assets[i]);
  }
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (
    url.pathname.startsWith("/api/") ||
    url.pathname === "/api" ||
    url.pathname === "/amplify_outputs.json" ||
    url.pathname === "/sw.js" ||
    req.headers.has("authorization") ||
    req.headers.has("RSC")
  ) {
    return;
  }

  if (
    req.mode === "navigate" &&
    (url.pathname === "/" || url.pathname === "/index.html")
  ) {
    event.respondWith(
      (async () => {
        try {
          const res = await fetch(req, { cache: "no-cache" });
          const type = res.headers.get("content-type") || "";
          if (res.ok && type.includes("text/html")) {
            const copy = res.clone();
            event.waitUntil(
              caches.open(CACHE).then((cache) => cache.put(SHELL, copy)).catch(() => {})
            );
          }
          return res;
        } catch (err) {
          const cached = await caches.match(SHELL, { cacheName: CACHE });
          if (cached) return cached;
          throw err;
        }
      })()
    );
    return;
  }

  if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE);
        const cached = await cache.match(req);
        if (cached) return cached;
        const res = await fetch(req);
        if (res.ok && res.type === "basic") {
          const copy = res.clone();
          event.waitUntil(
            cache.put(req, copy).then(() => trimCache(cache)).catch(() => {})
          );
        }
        return res;
      })()
    );
  }
});
