/* WAVO service worker — caches the app shell for offline use. */
const CACHE = "wavo-shell-v4";
/* downloaded songs never live in the shell cache — keep them across updates */
const KEEP = new Set(["wavo-offline"]);
const ASSETS = [
  "/", "/index.html",
  "/wavo/app.html", "/wavo/style.css", "/wavo/extras.css", "/wavo/polish.css",
  "/wavo/fresh.css", "/wavo/mobile.css", "/wavo/ios.css",
  "/wavo/songs.js", "/wavo/channels.js", "/wavo/providers.js", "/wavo/script.js",
  "/wavo/extras.js", "/wavo/mobile.js", "/wavo/welcome.js", "/wavo/nova.css",
];

/* Versioned URLs (?v=N) change on every release, so a cached copy of one is
   always the current build: cache-first makes a cold, offline start instant. */
const VERSIONED = /[?&]v=\d+/;
const COVER_HOSTS = /(^|\.)(ytimg\.com|ggpht\.com|googleusercontent\.com|audius\.co|mzstatic\.com)$/;
self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS).catch(() => {})));
  self.skipWaiting();
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE && !KEEP.has(k)).map((k) => caches.delete(k)))));
  self.clients.claim();
});

const put = (req, res) => {
  if (res && (res.status === 200 || res.type === "opaque")) {
    const copy = res.clone();
    caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
  }
  return res;
};
self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);

  // album art from YouTube / Audius: cache-first and keep it, so the library
  // still shows pictures with no connection at all
  if (url.origin !== self.location.origin) {
    if (!COVER_HOSTS.test(url.hostname)) return;
    e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((res) => put(req, res)).catch(() => hit)));
    return;
  }
  if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/wavo/nova.css")) return;
  /* downloaded songs live in their own cache — never evict or rewrite them here */
  if (url.pathname.startsWith("/wavo-offline/")) return;

  // versioned player files: the URL changes when they do, so serve the cached copy
  if (VERSIONED.test(url.search)) {
    e.respondWith(
      caches.match(req).then((hit) => hit || fetch(req).then((res) => put(req, res)))
    );
    return;
  }
  // network-first for pages and HTML (always fresh when online)
  const isHTML = req.mode === "navigate" || url.pathname.endsWith(".html") || url.pathname === "/" || url.pathname === "";
  if (isHTML) {
    e.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.status === 200) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy));
          }
          return res;
        })
        .catch(() => caches.match(req))
    );
    return;
  }
  // stale-while-revalidate for static assets
  e.respondWith(
    caches.match(req).then((cached) => {
      const net = fetch(req).then((res) => {
        if (res && res.status === 200) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      }).catch(() => cached);
      return cached || net;
    })
  );
});
