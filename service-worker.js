const PREFIX='niko-analog37-';
const CACHE=PREFIX+'v4';
const ASSETS=['./','./index.html','./manifest.webmanifest','./icon.svg','./icon-192.png','./icon-512.png'];
const scope=new URL(self.registration.scope);
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(ASSETS)).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith(PREFIX)&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{
 const req=e.request,url=new URL(req.url);
 if(req.method!=='GET'||url.origin!==scope.origin||!url.pathname.startsWith(scope.pathname))return;
 if(req.mode==='navigate'){
  e.respondWith(fetch(req).then(resp=>{
   if(resp.ok){const copy=resp.clone();e.waitUntil(caches.open(CACHE).then(c=>c.put(req,copy)).catch(()=>{}));}
   return resp;
  }).catch(async()=>{const c=await caches.open(CACHE);return (await c.match(req))||(await c.match(new URL('index.html',scope).href))||Response.error();}));
 }else e.respondWith(caches.open(CACHE).then(c=>c.match(req)).then(hit=>hit||fetch(req)));
});
