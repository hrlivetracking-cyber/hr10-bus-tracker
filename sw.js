const CACHE_NAME = 'hr10-transit-v1.5.2';
const CORE_ASSETS = [
  './',
  './index.html',
  './map.html',
  './stops.html',
  './timetable.html',
  './share.html',
  './about.html',
  './manifest.json',
  './css/theme.css',
  './css/components.css',
  './data/route-config.js',
  './js/dataLoader.js',
  './js/geoGuard.js',
  './js/busEngine.js',
  './js/liveService.js',
  './js/uiCommon.js',
  './assets/app-icon.png',
  './assets/bus-icon.png'
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE_NAME).then(function (cache) {
      return cache.addAll(CORE_ASSETS).catch(function () {});
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(
        keys.filter(function (k) { return k !== CACHE_NAME; }).map(function (k) { return caches.delete(k); })
      );
    })
  );
  self.clients.claim();
});

self.addEventListener('fetch', function (event) {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    fetch(event.request)
      .then(function (res) {
        if (res && res.status === 200) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then(function (cache) { cache.put(event.request, copy); }).catch(function () {});
        }
        return res;
      })
      .catch(function () {
        return caches.match(event.request, { ignoreSearch: true });
      })
  );
});
