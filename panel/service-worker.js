// Independent, online-only Admin PWA. No offline storage of sensitive data.
self.addEventListener('install',event=>event.waitUntil(self.skipWaiting()));
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
self.addEventListener('fetch',event=>{
  if(new URL(event.request.url).origin!==self.location.origin)return;
  // Do not store authenticated responses or serve cached documents when offline.
  event.respondWith(fetch(event.request,{cache:'no-store'}));
});
