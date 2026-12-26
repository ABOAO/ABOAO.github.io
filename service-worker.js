// Keep this generated asset map in sync with the site files; see scripts/update-pwa-cache.cjs.
const ASSETS = {
  "/index.html": "08728a0e80420e3aff854c48bf06c15ff24735a9",
  "/offline.html": "c3e87fcb63d58f3d0b09fc336fd062458241089b",
  "/manifest.json": "d0336498d84d4bdc1189d7bf025640b9c9d682b3",
  "/cyber-fx.css": "a8db47d49d8c68767df9df25e50621ef001a1be8",
  "/cyber-fx.js": "e37a18d3a97cf203f6914b70578024d95d9976d3",
  "/assets/css/main.css": "fb73cea88e3cb60b4b14f9b79499e47a6762feb0",
  "/assets/css/index.css": "76b7e31e4678af102a4692abf6de777d4670bed5",
  "/assets/css/images/%E7%B6%B2%E9%A0%81%E5%BA%95%E5%9C%96.png": "b85b033be0cb7ce9435f1b6856ace9bb87a1f023",
  "/assets/js/pwa.js": "f864cb781f0506efcd4fd14a915f74aa50ca90be",
  "/assets/js/index.js": "e8e36b2daf5cf61f90eb19999c9f1bb6ec32d36a",
  "/articles/puzzle-love.html": "502883993273a02f19f77d043dc3c5cc3bbdd314",
  "/images/A.ico": "d6b31bd93446b2672a0d8ec5f6fd4921fa7f6a7d",
  "/images/LOGO.svg": "a46cafe130a2192611ab0bfc8b03943e18279dd6",
  "/images/abao.jpg": "c8d8e4d9d54b43ad8b28041ef26f7493b4684198",
  "/images/%E7%8E%8B%E6%89%BF%E7%9A%93.jpg": "c8d8e4d9d54b43ad8b28041ef26f7493b4684198"
};
const NAVIGATION_PATHS = new Map([["/", "/index.html"], ["/index.html", "/index.html"], ["/articles/puzzle-love.html", "/articles/puzzle-love.html"]]);
const OFFLINE_URL = "/offline.html";
const OWN_CACHE = /^aboao-site-v(?:[0-9]+|[0-9]+-[a-f0-9]{16})$/;
const CACHE_NAME = "aboao-site-v6-003cf76204471059";
const ORIGIN = self.location.origin;

async function gitBlobHash(response) {
  const body = new Uint8Array(await response.clone().arrayBuffer());
  const header = new TextEncoder().encode("blob " + body.length + "\0");
  const bytes = new Uint8Array(header.length + body.length);
  bytes.set(header); bytes.set(body, header.length);
  const digest = await crypto.subtle.digest("SHA-1", bytes);
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
}

async function fetchReleaseAsset(path) {
  const url = new URL(path, ORIGIN);
  const response = await fetch(url.href, {cache: "reload", redirect: "error"});
  if (response.status !== 200 || response.type === "opaque" ||
      response.url !== url.href || await gitBlobHash(response) !== ASSETS[path]) {
    throw new Error("Incomplete or inconsistent site release: " + path);
  }
  return response;
}

async function install() {
  // Each release owns a new cache. A partially fetched or stale deployment is
  // never activated. Do not delete the old active cache or request skipWaiting.
  const exists = (await caches.keys()).includes(CACHE_NAME);
  const cache = await caches.open(CACHE_NAME);
  if (exists) {
    // A reused release name could already belong to an active worker (for
    // example, if the updater was not run after a code-only change).
    // Never overwrite or delete it during installation. Only reuse a verified
    // complete snapshot; otherwise reject and require a distinct release name.
    for (const [path, expected] of Object.entries(ASSETS)) {
      const cached = await cache.match(new URL(path, ORIGIN).href);
      if (!cached || await gitBlobHash(cached) !== expected) {
        throw new Error("Existing release cache is incomplete or inconsistent: " + path);
      }
    }
    return;
  }
  try {
    for (const path of Object.keys(ASSETS)) {
      await cache.put(new URL(path, ORIGIN).href, await fetchReleaseAsset(path));
    }
    for (const path of Object.keys(ASSETS)) {
      if (!(await cache.match(new URL(path, ORIGIN).href))) {
        throw new Error("Missing cached asset: " + path);
      }
    }
  } catch (error) {
    await caches.delete(CACHE_NAME);
    throw error;
  }
}

self.addEventListener("install", event => event.waitUntil(install()));

self.addEventListener("activate", event => event.waitUntil((async () => {
  // Normal lifecycle waits for older controlled tabs to close. Leave all
  // unrelated origin caches (and localStorage/IndexedDB) untouched.
  const keys = await caches.keys();
  await Promise.all(keys.filter(key => OWN_CACHE.test(key) && key !== CACHE_NAME).map(key => caches.delete(key)));
  await self.clients.claim();
})()));

self.addEventListener("fetch", event => {
  const {request} = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== ORIGIN) return;
  const navigation = request.mode === "navigate";
  const path = navigation ? NAVIGATION_PATHS.get(url.pathname) : (!url.search && Object.hasOwn(ASSETS, url.pathname) ? url.pathname : undefined);
  // Unknown routes and third-party requests use the browser/network as usual.
  // Query-bearing navigations for this site's static pages share their release.
  if (!path) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const canonicalUrl = new URL(path, ORIGIN).href;
    const response = await cache.match(canonicalUrl);
    if (response) return response;
    // An evicted entry may be recovered from the network only if its bytes
    // exactly match the currently controlling release. Never cache a newer
    // deployment, a redirect, or an error response under this release's key.
    try {
      const restored = await fetchReleaseAsset(path);
      await cache.put(canonicalUrl, restored.clone());
      return restored;
    } catch {
      // Offline, stale content, or storage failure: keep the old fallback.
    }
    if (navigation) {
      return await cache.match(new URL(OFFLINE_URL, ORIGIN).href) || Response.error();
    }
    // A missing entry cannot be filled with different release bytes.
    return Response.error();
  })());
});
