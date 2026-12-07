// FILES listesi mobil_paketle.js tarafından mobil.html'in gerçek betiklerinden YENİDEN ÜRETİLİR (buradaki yalnız şablon).
const CACHE='haritacad-saha-demiryolu-19';
const FILES=["./mobil.html","./mobil.webmanifest","./assets/mobil-192.png","./assets/mobil-512.png","./js/mobil_boot.js","./js/mobil_tema.js","./js/lib/proj4.js","./js/lib/tr_epsg.js","./js/lib/libredwg/libredwg-web.wasm","./js/core.js","./ncz_parser.js","./cad_transform.js","./cad_boundary.js","./js/lib/libredwg/dwg_okuyucu.js","./js/semboloji.js","./js/canvas.js","./js/io.js","./js/dm_eksen.js","./js/dm_yakala.js","./js/dm_konum.js","./js/dm_hesap.js","./js/dm_araclar.js","./js/mobil_saha.js","./js/mobil_gnss.js","./js/mobil_parsel.js","./js/mobil_altlik.js","./js/mobil_hat.js","./js/mobil_iz.js","./js/mobil_envanter.js","./js/mobil.js"];
self.addEventListener('install',event=>event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(FILES))));
self.addEventListener('activate',event=>event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('haritacad-saha-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',event=>{
  if(event.request.method!=='GET')return;
  const allowed=FILES.some(file=>new URL(file,self.registration.scope).href===event.request.url);
  if(allowed)event.respondWith(caches.open(CACHE).then(async cache=>(await cache.match(event.request))||fetch(event.request)));
});
