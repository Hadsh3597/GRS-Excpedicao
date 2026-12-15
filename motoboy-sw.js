'use strict';
const CACHE = 'grs-entregador-static-v9-cleanup';
const base = new URL('./', self.location.href);
const paths = ['motoboy.html', 'motoboy.css?v=4', 'motoboy.js?v=8-cleanup', 'motoboy-rotas.js?v=2', 'motoboy-pwa.js?v=1', 'motoboy.webmanifest?v=6', 'assets/grs/portal-grs-192.png', 'assets/grs/portal-grs-512.png', 'assets/grs/portal-grs-180.png', 'assets/grs/portal-grs-256.png', 'assets/grs/GRS-EXPED-NEW.png'];
const urls = new Set(paths.map(p => new URL(p, base).href));
const page = new URL('motoboy.html', base);
self.addEventListener('install', event => { event.waitUntil((async () => { const c = await caches.open(CACHE); await c.addAll([...urls]); await self.skipWaiting(); })()); });
self.addEventListener('activate', event => { event.waitUntil((async () => { for (const key of await caches.keys()) { if (key.startsWith('grs-entregador-static-') && key !== CACHE) await caches.delete(key); } await self.clients.claim(); })()); });
self.addEventListener('fetch', event => { const req = event.request; if (req.method !== 'GET') return; const u = new URL(req.url); const isPage = req.mode === 'navigate' && u.origin === page.origin && u.pathname === page.pathname; if (!isPage && !urls.has(u.href)) return; event.respondWith((async () => { const cache = await caches.open(CACHE); const key = isPage ? page.href : u.href; try { const response = await fetch(req, { cache: 'no-cache' }); if (response.ok && response.type === 'basic') await cache.put(key, response.clone()); return response; } catch (err) { const cached = await cache.match(key); if (cached) return cached; throw err; } })()); });
