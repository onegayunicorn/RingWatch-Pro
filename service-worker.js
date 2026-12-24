const CACHE_NAME = 'ringwatch-pro-research-v1';
const APP_SHELL = [
  './', './index.html', './styles.css', './main.js', './i18n.js', './storage.js',
  './github.js', './github-ui.js', './bluetooth.js', './telemetry.js',
  './integrations.js', './integrations-ui.js', './devices-ui.js', './charts-ui.js',
  './sessions.js', './ingestion.js', './integration-lab.js', './bridge-poller.js', './export.js', './pwa.js',
  './manifest.webmanifest', './locales/en.json', './icon.svg',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)));
  self.skipWaiting();
});
self.addEventListener('activate', (event) => {
  event.waitUntil(Promise.all([
    caches.keys().then((keys) => Promise.all(keys.filter((key) => key.startsWith('ringwatch-pro-') && key !== CACHE_NAME).map((key) => caches.delete(key)))),
    self.clients.claim(),
  ]));
});
self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.includes('/api/') || url.pathname.endsWith('/ingest.php') || request.headers.has('authorization')) return;
  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).then((response) => {
      if (response.ok && response.type === 'basic') event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.put('./index.html', response.clone())));
      return response;
    }).catch(() => caches.match('./index.html')));
    return;
  }
  event.respondWith(fetch(request).then((response) => {
    if (response.ok && response.type === 'basic') {
      const copy = response.clone();
      event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)));
    }
    return response;
  }).catch(() => caches.match(request).then((cached) => cached || Response.error())));
});
