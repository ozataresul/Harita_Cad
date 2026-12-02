/* Mobile basemaps: Google Uydu and CBS Ortofoto 30 cm; bounded in-memory cache; explicit drawing CRS.
   Ortofoto (20.11.2026): tiles are requested from the app's own origin (/cbs-karo/z/x/y.jpg). The Android side
   (CbsBridge.tile) fetches them with the CBS session — the token and karo cookie never reach the page and the
   page CSP stays 'self'. Coverage, max zoom and attribution as on the desktop (js/gis.js HaritaCAD.Ortofoto30). */
(function(root){
 'use strict';
 const clamp=(v,a,b)=>Math.max(a,Math.min(b,v)),rad=Math.PI/180;
 const lon=(x,z)=>x/2**z*360-180;
 const lat=(y,z)=>Math.atan(Math.sinh(Math.PI*(1-2*y/2**z)))/rad;
 const tx=(v,z)=>clamp(Math.floor((v+180)/360*2**z),0,2**z-1);
 const ty=(v,z)=>clamp(Math.floor((1-Math.asinh(Math.tan(clamp(v,-85.05112878,85.05112878)*rad))/Math.PI)/2*2**z),0,2**z-1);
 const SOURCES={
  'google-hybrid':{name:'Google Karma',credit:'Google · Karma',maxZoom:20,url:(x,y,z)=>'https://mt1.google.com/vt?lyrs=y&x='+x+'&y='+y+'&z='+z},
  'google-satellite':{name:'Google Uydu',credit:'Google · Uydu',maxZoom:20,url:(x,y,z)=>'https://mt1.google.com/vt?lyrs=s&x='+x+'&y='+y+'&z='+z},
  'google-road':{name:'Google Yol',credit:'Google · Yol haritası',maxZoom:20,url:(x,y,z)=>'https://mt1.google.com/vt?lyrs=m&x='+x+'&y='+y+'&z='+z},
  'ortofoto-30cm':{name:'Ortofoto 30 cm',credit:'© HGM 2025 · Karabük İl Özel İdaresi',maxZoom:21,bounds:[32,40.75,33.25,41.625],cbs:true,url:(x,y,z)=>'/cbs-karo/'+z+'/'+x+'/'+y+'.jpg'}
 };
 function plan(vp,crs,proj,source){
  const S=SOURCES[source||'google-satellite'];
  if(!S||!crs||!(vp.zoom>0))return [];
  const b=vp.getVisibleBounds(),geo=[];
  for(const x of [b.minX,(b.minX+b.maxX)/2,b.maxX])for(const y of [b.minY,(b.minY+b.maxY)/2,b.maxY]){
   const p=proj(crs,'EPSG:4326',[x,y]);if(!p.every(Number.isFinite))return [];geo.push(p);
  }
  const center=proj(crs,'EPSG:4326',[vp.centerX,vp.centerY]);
  if(Math.abs(center[0])>180||Math.abs(center[1])>85.05112878)return [];
  const a=proj('EPSG:4326','EPSG:3857',center),near=proj(crs,'EPSG:3857',[vp.centerX+1/vp.zoom,vp.centerY]);
  const mpp=Math.hypot(near[0]-a[0],near[1]-a[1]);if(!(mpp>0))return [];
  let z=clamp(Math.round(Math.log2(156543.033928/mpp)),2,S.maxZoom);
  let west=Math.min(...geo.map(p=>p[0])),east=Math.max(...geo.map(p=>p[0])),south=Math.min(...geo.map(p=>p[1])),north=Math.max(...geo.map(p=>p[1]));
  if(S.bounds){                                       // kapsam dışı karo istenmez
   west=Math.max(west,S.bounds[0]);south=Math.max(south,S.bounds[1]);east=Math.min(east,S.bounds[2]);north=Math.min(north,S.bounds[3]);
   if(west>=east||south>=north)return [];
  }
  const range=()=>({x0:tx(west,z),x1:tx(east,z),y0:ty(north,z),y1:ty(south,z)});
  let r=range();while((r.x1-r.x0+1)*(r.y1-r.y0+1)>64&&z>2){z--;r=range();}
  const tiles=[];
  for(let x=r.x0;x<=r.x1;x++)for(let y=r.y0;y<=r.y1;y++){
   const corners=[[lon(x,z),lat(y,z)],[lon(x+1,z),lat(y,z)],[lon(x,z),lat(y+1,z)]].map(p=>proj('EPSG:4326',crs,p));
   if(!corners.every(p=>p.every(Number.isFinite)))continue;
   const se=proj('EPSG:4326',crs,[lon(x+1,z),lat(y+1,z)]),all=corners.concat([se]);
   tiles.push({url:S.url(x,y,z),corners,
    bounds:{minX:Math.min(...all.map(p=>p[0])),maxX:Math.max(...all.map(p=>p[0])),minY:Math.min(...all.map(p=>p[1])),maxY:Math.max(...all.map(p=>p[1]))}});
  }
  return tiles;
 }
 // Three projected corners preserve grid convergence instead of stretching
 // each image into an axis-aligned rectangle in the drawing CRS.
 root.HaritaCAD.drawOrthoTile=function(ctx,image,corners,map){
  const [a,b,d]=corners.map(p=>map(p[0],p[1])),w=image.naturalWidth||image.width,h=image.naturalHeight||image.height;
  if(!(w>0&&h>0))return;ctx.save();
  try{ctx.transform((b.x-a.x)/w,(b.y-a.y)/w,(d.x-a.x)/h,(d.y-a.y)/h,a.x,a.y);ctx.drawImage(image,0,0);}finally{ctx.restore();}
 };
 function mount(M,ui){
  const $=id=>document.getElementById(id),cache=new Map();let source=null,needed=[],signature='',timer=null,running=0,revision=0;
  function status(text){$('altlik-durum').textContent=text;}
  function notify(){M.ciz();}
  function pump(){
   if(!source)return;
   for(const tile of needed){
    if(running>=6)break;
    const old=cache.get(tile.url);if(old&&(old.loaded||old.pending||Date.now()-old.failed<30000))continue;
    const image=new Image(),item={image,pending:true,loaded:false};cache.set(tile.url,item);running++;
    let done=false;const finish=ok=>{if(done)return;done=true;clearTimeout(timeout);image.onload=image.onerror=null;running--;item.pending=false;item.loaded=ok;item.failed=ok?0:Date.now();if(source){pump();notify();}};
    const timeout=setTimeout(()=>{finish(false);image.src='';},15000);
    image.onload=()=>finish(true);image.onerror=()=>finish(false);image.referrerPolicy='no-referrer';image.src=tile.url;
   }
   const keep=new Set(needed.map(t=>t.url));
   for(const [url,item]of cache){if(cache.size<=128)break;if(!keep.has(url)&&!item.pending)cache.delete(url);}
  }
  function forgetFailures(){for(const [key,item]of cache)if(!item.pending&&!item.loaded)cache.delete(key);signature='';}
  function tiles(){
   if(!source)return [];
   const S=SOURCES[source];
   if(!M.crs){needed=[];signature='';clearTimeout(timer);status('Altlık için Konum bölümünden çizimin koordinat sistemini seçin.');return [];}
   if(S.cbs&&!M.cbsOturum){needed=[];signature='';clearTimeout(timer);status('Ortofoto için önce CBS bağlantısından T.C. kimlik no ve şifreyle giriş yapın.');return [];}
   const vp=M.viewport,key=[source,M.crs,vp.centerX,vp.centerY,vp.zoom,vp.width,vp.height].join('|');
   if(key!==signature){
    signature=key;try{needed=plan(vp,M.crs,root.proj4,source);}catch(_){needed=[];}
    clearTimeout(timer);const version=++revision;timer=setTimeout(()=>{if(source&&version===revision)pump();},100);
   }
   const result=[];let failures=0;
   for(const tile of needed){const item=cache.get(tile.url);if(item?.loaded)result.push({...tile,image:item.image,loaded:true,opacity:1});else if(item?.failed)failures++;}
   status(!needed.length?(S.bounds?'Bu görünüm ortofoto kapsamının dışında (yalnız Karabük il sınırı).':'Bu görünümde uydu görüntüsü gösterilemiyor; koordinat sistemini kontrol edin.')
    :failures?(S.cbs?'Ortofoto alınamadı. CBS oturumunu ve interneti kontrol edip Yeniden dene’ye dokunun.':'Uydu görüntüsü alınamadı. İnterneti kontrol edip Yeniden dene’ye dokunun.')
    :result.length<needed.length?S.name+' yükleniyor…':S.name+' · internet bağlantısı kullanılır');
   return result;
  }
  function set(value){
   source=SOURCES[value]?value:null;signature='';needed=[];revision++;clearTimeout(timer);
   $('altlik-sec').value=source||'none';$('altlik-kaynak').hidden=!source;$('d-altlik').classList.toggle('etkin',!!source);
   if(source)$('altlik-kaynak').textContent=SOURCES[source].credit;
   if(source){
    const hasDrawing=M.project.layers.some(l=>l.features.length);
    if(!hasDrawing&&!M.crs){M.crs='EPSG:5255';M.project.projectionCrs=M.crs;M.project.coordinateSystem=M.crs;$('gps-crs').value=M.crs;M.degisti=true;}
    if(!hasDrawing&&M.crs){const p=root.proj4('EPSG:4326',M.crs,[32.6236,41.2042]);M.viewport.centerX=p[0];M.viewport.centerY=p[1];M.viewport.zoom=M.crs==='EPSG:4326'?100000:1;}
    if(M.crs)$('bos').style.display='none';
   }else status('Altlık kapalı');
   M.ciz();
  }
  $('d-altlik').onclick=()=>ui.panel('s-altlik',true);
  $('altlik-sec').onchange=()=>set($('altlik-sec').value);
  $('altlik-konum').onclick=()=>ui.panel('s-gps',true);
  $('altlik-tekrar').onclick=()=>{forgetFailures();M.ciz();};
  root.addEventListener('online',()=>{forgetFailures();M.ciz();});
  /** CBS girişi / çıkışı: ortofoto karoları yeniden istenir ya da gizlenir */
  function oturumDegisti(){forgetFailures();if(!M.cbsOturum)for(const [key]of cache)if(key.startsWith('/cbs-karo/'))cache.delete(key);M.ciz();}
  return {tiles,set,oturumDegisti,source:()=>source};
 }
 root.HCAltlik={plan,mount,SOURCES};
})(typeof window==='undefined'?globalThis:window);
