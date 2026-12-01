const CACHE = "salary-grid-v23";
const APP_SHELL = new URL("./index.html", self.location.href).href;
const ASSETS = [
  "./",
  "./?v=23",
  "./index.html",
  "./src/styles.css?v=23",
  "./src/app.js?v=23",
  "./src/calculations.js?v=23",
  "./src/holiday-calendar.js?v=23",
  "./src/ledger.js?v=23",
  "./src/attachment-store.js?v=23",
  "./manifest.webmanifest?v=23",
  "./assets/app-icon.svg"
].map((path) => new URL(path, self.location.href).href);

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(ASSETS)));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key)))));
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  event.respondWith((async () => {
    try {
      const response = await fetch(event.request);
      if (response.ok) {
        const cache = await caches.open(CACHE);
        await cache.put(event.request, response.clone());
      }
      return response;
    } catch {
      const cached = await caches.match(event.request);
      if (cached) return cached;
      if (event.request.mode === "navigate") return caches.match(APP_SHELL);
      return Response.error();
    }
  })());
});
