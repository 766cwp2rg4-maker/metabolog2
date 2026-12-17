
const prefix=self.registration.scope+'|phone-stage:';
const cacheName=self.registration.scope+'|'+"phone-stage:9882583e38f44ebc";
const files=["./","./index.html","./data-safety.js","./v7.js","./v7.css","./manifest.webmanifest","./icon-192.png","./icon-512.png","./lab-meal-store.js","./widget-script.txt","./phone.js","./phone-outbox.js","./sheets.js","./archive.js","./history-review.js","./journal.js","./meal-preview.js","./food-review.js","./tracker-sync.js","./app-snapshot.js","./mobile-food-search.js","./soreness-map.js","./muscle-levels.js"].map(p=>new URL(p,self.registration.scope).href);
self.addEventListener('install',event=>event.waitUntil(caches.open(cacheName).then(c=>c.addAll(files.map(url=>new Request(url,{cache:'reload'}))))));
self.addEventListener('message',event=>{if(event.data==='activate')event.waitUntil(self.skipWaiting());});
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  for(const key of await caches.keys())if(key.startsWith(prefix)&&key!==cacheName)await caches.delete(key);
  await self.clients.claim();
})()));
self.addEventListener('fetch',event=>{
  if(event.request.method==='GET'&&files.includes(event.request.url))
    event.respondWith(caches.open(cacheName).then(async c=>(await c.match(event.request))||fetch(event.request)));
});
