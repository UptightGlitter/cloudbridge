// Legacy manual cache cleanup executed ONLY when the new Workbox SW activates
// (after the user accepts the update prompt or on clean installation).
const LEGACY_CACHE_NAMES = ['cloudbridge-static-v1', 'cloudbridge-static-v2'];

self.addEventListener('activate', (event) => {
  event.waitUntil(
    Promise.all(LEGACY_CACHE_NAMES.map((name) => caches.delete(name))).then(() =>
      self.clients.claim()
    )
  );
});
