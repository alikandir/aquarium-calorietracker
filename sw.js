/**
 * Service Worker for Akvaryum Gunlugu
 * Strategy: Network-first for same-origin app shell assets only.
 * Cross-origin requests (Supabase API, Edge Functions, esm.sh, fonts, etc.)
 * are strictly NEVER cached.
 */

const CACHE_NAME = 'aquarium-tracker-shell-v4';

const SHELL_ASSETS = [
  './',
  './index.html',
  './styles.css',
  './js/historyPanel.js',
  './manifest.json',
  './assets/icons/icon.svg',
  './assets/icons/icon-192.png',
  './assets/icons/icon-512.png',
  './assets/icons/apple-touch-icon-180.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      // Best-effort shell precache so static hosting subdirectories and Vite builds both install cleanly
      Promise.allSettled(
        SHELL_ASSETS.map((url) =>
          cache.add(new Request(url, { cache: 'reload' })).catch(() => undefined)
        )
      )
    )
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== CACHE_NAME)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;

  // Only handle GET requests
  if (request.method !== 'GET') {
    return;
  }

  let requestUrl;
  try {
    requestUrl = new URL(request.url);
  } catch {
    return;
  }

  // Strictly NEVER cache cross-origin calls (Supabase, Edge Functions, esm.sh, etc.)
  if (requestUrl.origin !== self.location.origin) {
    return;
  }

  // Never intercept Supabase or API paths even if proxied same-origin
  if (
    requestUrl.pathname.includes('/rest/v1/') ||
    requestUrl.pathname.includes('/auth/v1/') ||
    requestUrl.pathname.includes('/functions/v1/') ||
    requestUrl.pathname.includes('/api/')
  ) {
    return;
  }

  // Network-first strategy for same-origin shell
  event.respondWith(
    fetch(request)
      .then((networkResponse) => {
        if (networkResponse && networkResponse.status === 200 && networkResponse.type === 'basic') {
          const responseClone = networkResponse.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, responseClone)).catch(() => undefined);
        }
        return networkResponse;
      })
      .catch(() =>
        caches.match(request).then((cached) => {
          if (cached) {
            return cached;
          }
          if (request.mode === 'navigate') {
            return caches.match('./index.html') || caches.match('./');
          }
          return new Response('', { status: 504, statusText: 'Offline' });
        })
      )
  );
});
