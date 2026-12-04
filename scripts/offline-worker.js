const CACHE = '__CACHE_NAME__'
const ASSETS = /* ASSET_LIST */ []
const scope = self.registration.scope
const urls = ASSETS.map(path => new URL(path, scope).href)

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(urls)).then(() => self.skipWaiting()))
})

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(
    keys.filter(key => key.startsWith('iitd-atlas-' + scope + '-') && key !== CACHE).map(key => caches.delete(key)),
  )).then(() => self.clients.claim()))
})

self.addEventListener('fetch', event => {
  const request = event.request
  if (request.method !== 'GET' || !request.url.startsWith(scope)) return
  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).catch(async () => {
      const cache = await caches.open(CACHE)
      return await cache.match(new URL('index.html', scope).href, { ignoreVary: true }) || Response.error()
    }))
  } else if (urls.includes(request.url)) {
    event.respondWith(caches.open(CACHE).then(async cache => await cache.match(request.url, { ignoreVary: true }) || fetch(request)))
  }
})
