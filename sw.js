// Shapes service worker: cache the app shell so the game launches and
// plays offline once added to the home screen.
const CACHE = 'shapes-v13';
const APP_SHELL = [
    '.',
    'index.html',
    'style.css',
    'script.js',
    'manifest.webmanifest',
    'favicon.ico',
    'favicon-32x32.png',
    'apple-touch-icon.png',
    'icon-192.png',
    'icon-512.png',
    'icon-maskable-512.png'
];

self.addEventListener('install', (event) => {
    event.waitUntil(
        caches.open(CACHE)
            .then((cache) => cache.addAll(APP_SHELL))
            .then(() => self.skipWaiting())
    );
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys()
            .then((keys) => Promise.all(
                keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))
            ))
            .then(() => self.clients.claim())
    );
});

self.addEventListener('fetch', (event) => {
    const url = new URL(event.request.url);
    if (event.request.method !== 'GET' || url.origin !== self.location.origin) return;

    if (event.request.mode === 'navigate') {
        // Fresh page when online, cached shell when offline.
        event.respondWith(
            fetch(event.request)
                .then((response) => {
                    const copy = response.clone();
                    caches.open(CACHE).then((cache) => cache.put('index.html', copy));
                    return response;
                })
                .catch(() => caches.match('index.html'))
        );
        return;
    }

    // Everything else: serve from cache immediately, refresh in the
    // background so the next launch picks up new deployments.
    event.respondWith(
        caches.match(event.request).then((cached) => {
            const network = fetch(event.request)
                .then((response) => {
                    if (response.ok) {
                        const copy = response.clone();
                        caches.open(CACHE).then((cache) => cache.put(event.request, copy));
                    }
                    return response;
                })
                .catch(() => cached);
            return cached || network;
        })
    );
});
