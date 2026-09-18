const CACHE = "salary-grid-v11";
const ASSETS = ["/", "/index.html", "/src/styles.css", "/src/app.js", "/src/calculations.js", "/src/holiday-calendar.js", "/src/ledger.js", "/src/attachment-store.js", "/manifest.webmanifest", "/assets/app-icon.svg"];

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
  event.respondWith(caches.match(event.request).then((cached) => cached || fetch(event.request)));
});
