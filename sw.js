const PREFIX='metabolog-asset:'+self.registration.scope+':';
const VERSION=PREFIX+'7.0.3';
const ASSETS=['./','./index.html','./data-safety.js','./v7.js','./v7.css','./manifest.webmanifest','./icon-192.png','./icon-512.png'];
self.addEventListener('install',event=>event.waitUntil(caches.open(VERSION).then(cache=>cache.addAll(ASSETS.map(url=>new Request(url,{cache:'reload'}))))));
self.addEventListener('message',event=>{if(event.data==='activate')event.waitUntil(self.skipWaiting());});
self.addEventListener('activate',event=>event.waitUntil((async()=>{
 for(const key of await caches.keys())if(key.startsWith(PREFIX)&&key!==VERSION)await caches.delete(key);
 await self.clients.claim();
})()));
self.addEventListener('fetch',event=>{
 if(event.request.method!=='GET')return;
 const url=new URL(event.request.url);
 const entry=ASSETS.find(path=>new URL(path,self.registration.scope).pathname===url.pathname);
 if(url.origin!==self.location.origin||!entry)return;
 event.respondWith(caches.open(VERSION).then(async cache=>await cache.match(entry)||fetch(event.request)));
});
