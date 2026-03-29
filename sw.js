const CACHE_NAME = 'voice-transcription-v2-cache-v1';
const ASSETS = [
  'index.html',
  'style.css',
  'script.js',
  'worker.js',
  'manifest.json',
  'https://cdn.jsdelivr.net/npm/@xenova/transformers@2.17.2',
  'https://fonts.googleapis.com/css2?family=Outfit:wght@400;500;600&family=Inter:wght@400;500;600&display=swap'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(ASSETS);
    })
  );
});

self.addEventListener('fetch', (event) => {
  // Transformers.js uses Cache API directly for models, 
  // so we only handle the app assets here.
  event.respondWith(
    caches.match(event.request).then((response) => {
      return response || fetch(event.request);
    })
  );
});
