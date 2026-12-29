/**
 * Kachafa service worker — coquille applicative uniquement.
 *
 * Périmètre volontairement étroit (décision produit v2.0) :
 *  - la coquille HTML/JS/CSS se charge hors ligne ;
 *  - les DONNÉES hors ligne sont gérées par IndexedDB (client/lib/offline),
 *    jamais par ce service worker ;
 *  - aucune réponse /api n'est mise en cache, jamais. Une réponse
 *    authentifiée (en-tête Authorization) est ignorée même hors /api : elle
 *    ne doit pas atterrir dans un cache partagé.
 *
 * Stratégies :
 *  - navigation : réseau d'abord (avec délai court de 4 s pour ne pas laisser
 *    un écran blanc sur un réseau qui pend), repli sur la coquille en cache ;
 *  - assets du build (noms hachés) : cache d'abord, mise en cache à la volée ;
 *  - tout le reste : laissé au réseau et au code applicatif.
 *
 * Versionnement : incrémenter CACHE_VERSION à chaque changement de cette
 * logique ou de la liste APP_SHELL_URLS ; l'activation supprime les anciens
 * caches.
 */

const CACHE_VERSION = "kachafa-shell-v1";

const APP_SHELL_URLS = ["/", "/index.html", "/manifest.webmanifest", "/assets/logos/shm-safi.png", "/icons/icon-192.png", "/icons/icon-512.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_VERSION)
      .then((cache) =>
        Promise.all(
          APP_SHELL_URLS.map((url) =>
            // Une ressource manquante ne doit pas faire échouer toute
            // l'installation (ex. logo renommé lors d'un déploiement).
            cache.add(url).catch(() => undefined),
          ),
        ),
      )
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== CACHE_VERSION)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("message", (event) => {
  if (event.data === "SKIP_WAITING") self.skipWaiting();
});

function isBuiltAsset(url) {
  return url.pathname.startsWith("/assets/") || url.pathname.startsWith("/icons/");
}

function isApiOrExternal(url) {
  return url.pathname.startsWith("/api/") || url.origin !== self.location.origin;
}

function isCacheable(response) {
  return response && response.ok && response.type === "basic" && !response.headers.get("Cache-Control")?.includes("no-store");
}

self.addEventListener("fetch", (event) => {
  const request = event.request;

  if (request.method !== "GET") return; // jamais d'écriture interceptée
  // Jamais de cache pour une requête authentifiée.
  if (request.headers.get("authorization")) return;

  const url = new URL(request.url);

  if (isApiOrExternal(url)) return;

  if (request.mode === "navigate") {
    event.respondWith(
      (async () => {
        try {
          const response = await fetch(request, { signal: AbortSignal.timeout(4000) });
          if (isCacheable(response)) {
            const copy = response.clone();
            event.waitUntil(caches.open(CACHE_VERSION).then((cache) => cache.put("/index.html", copy)));
          }
          return response;
        } catch {
          const cached = (await caches.match("/index.html")) || (await caches.match("/"));
          return (
            cached ||
            new Response("<!doctype html><meta charset=utf-8><title>Hors ligne</title><p>Application indisponible hors ligne.</p>", {
              status: 503,
              headers: { "Content-Type": "text/html; charset=utf-8" },
            })
          );
        }
      })(),
    );
    return;
  }

  if (isBuiltAsset(url)) {
    event.respondWith(
      (async () => {
        const cached = await caches.match(request);
        if (cached) return cached;
        const response = await fetch(request);
        if (isCacheable(response)) {
          const copy = response.clone();
          event.waitUntil(caches.open(CACHE_VERSION).then((cache) => cache.put(request, copy)));
        }
        return response;
      })(),
    );
  }
});
