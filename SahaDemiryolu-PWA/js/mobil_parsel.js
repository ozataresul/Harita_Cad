(function(root){
 'use strict';
 const S=root.HCSaha;
 function geometries(value,depth=0){
  if(!value||depth>8)return [];
  if(typeof value==='string'){try{return geometries(JSON.parse(value),depth+1);}catch(_){return [];}}
  if(value.type==='Feature')return geometries(value.geometry,depth+1).map(g=>({...g,properties:value.properties||{}}));
  if(value.type==='Polygon')return [{rings:value.coordinates,properties:{}}];
  if(value.type==='MultiPolygon')return value.coordinates.map(rings=>({rings,properties:{}}));
  if(value.type==='FeatureCollection')return (value.features||[]).flatMap(v=>geometries(v,depth+1));
  if(value.type==='GeometryCollection')return (value.geometries||[]).flatMap(v=>geometries(v,depth+1));
  if(Array.isArray(value))return value.flatMap(v=>geometries(v,depth+1));
  for(const key of ['geometry','geom','feature','data','veri','sonuc','features'])if(value[key]){
   const found=geometries(value[key],depth+1);
   if(found.length){const props={};for(const [k,v]of Object.entries(value))if(v!=null&&typeof v!=='object'&&!['geometry','geom','type'].includes(k))props[k]=v;
    return found.map(g=>({...g,properties:{...props,...(value.properties||{}),...g.properties}}));}
  }
  return [];
 }
 function identityOf(props){
  const fields={ada:['ada','adano','ada_no'],parsel:['parsel','parselno','parsel_no'],mahalle_id:['mahalle_id','mahalleid','mahalleId','mahalle_kodu'],mahalle:['mahalle','mahalle_adi','mahalleAd','koy'],ilce:['ilce','ilce_adi','ilceAd'],il:['il','il_adi','ilAd']},out={};
  for(const [field,aliases]of Object.entries(fields))for(const alias of aliases){const key=Object.keys(props).find(k=>k.toLowerCase()===alias.toLowerCase());if(key&&props[key]!=null&&props[key]!==''&&typeof props[key]!=='object'){out[field]=props[key];break;}}
  return out;
 }
 function parcelKey(f){
  const p=f.properties||{},area=p.mahalle_id!=null?'id:'+p.mahalle_id:p.mahalle?'name:'+JSON.stringify([p.il||'',p.ilce||'',p.mahalle]):null;
  if(area&&p.ada!=null&&p.parsel!=null)return JSON.stringify([area,String(p.ada),String(p.parsel)]);
  // Missing identity must never cause unrelated parcels to be overwritten.
  return 'geometry:'+JSON.stringify([p.sahaCrs||'',f.type,vertices(f)]);
 }
 function queryPoint(point,crs,proj){
  if(!crs)throw Error('Çizimin koordinat sistemini Konum bölümünden seçin');
  const [lon,lat]=proj(crs,'EPSG:4326',[point.x,point.y]);
  if(!Number.isFinite(lon)||!Number.isFinite(lat)||Math.abs(lon)>180||Math.abs(lat)>90)throw Error('Tıklanan konum dönüştürülemedi. Koordinat sistemini kontrol edin.');
  return {lon:+lon.toFixed(7),lat:+lat.toFixed(7)};
 }
 function parcelFeatures(value,crs,identity,proj){
  if(!crs)throw Error('Önce çizimin koordinat sistemini seçin');
  const polygons=geometries(value);if(!polygons.length)throw Error('Yanıtta parsel sınırı bulunamadı');
  const output=[];
  polygons.forEach((polygon,part)=>{
   if(!Array.isArray(polygon.rings))throw Error('Parsel geometrisi geçersiz');
   polygon.rings.forEach((ring,hole)=>{
    if(!Array.isArray(ring))throw Error('Parsel halkası geçersiz');
    const points=[];
    for(const coordinate of ring){
     if(!Array.isArray(coordinate)||!Number.isFinite(coordinate[0])||!Number.isFinite(coordinate[1])||Math.abs(coordinate[0])>180||Math.abs(coordinate[1])>90)throw Error('Parsel koordinatları WGS84 değil; kaynağın projeksiyonu doğrulanmalı');
     const [x,y]=proj('EPSG:4326',crs,coordinate.slice(0,2));if(!Number.isFinite(x)||!Number.isFinite(y))throw Error('Parsel koordinatı dönüştürülemedi');
     if(!points.length||points[points.length-1].x!==x||points[points.length-1].y!==y)points.push({x,y,z:0});
    }
    if(points.length>1&&points[0].x===points[points.length-1].x&&points[0].y===points[points.length-1].y)points.pop();
    if(points.length<3)throw Error('Parsel sınırında en az üç köşe olmalı');
    output.push({type:hole?'polyline':'polygon',geometry:{points:hole?points.concat([{...points[0]}]):points},properties:{...polygon.properties,...identityOf(polygon.properties),...identity,layer:'CBS_PARSEL',sahaParsel:true,sahaCrs:crs,parca:part+1,halka:hole,indirilenZaman:new Date().toISOString()},style:{color:'#f0c040',lineWidth:0}});
   });
  });if(!output.length)throw Error('Yanıtta parsel sınırı bulunamadı');return output;
 }
 function vertices(feature){
  const g=feature.geometry||{};
  if(feature.type==='point')return Number.isFinite(g.x)&&Number.isFinite(g.y)?[{x:g.x,y:g.y,z:g.z}]:[];
  if(feature.type==='line')return [{x:g.x1,y:g.y1},{x:g.x2,y:g.y2}].filter(p=>Number.isFinite(p.x)&&Number.isFinite(p.y));
  const points=(g.points||[]).map(p=>({x:p.x,y:p.y,z:p.z}));
  if(points.length>1&&points[0].x===points[points.length-1].x&&points[0].y===points[points.length-1].y)points.pop();return points;
 }
 function nearest(project,vp,screen,radius=28){
  let best=null,distance=radius;
  for(const layer of project.layers){if(layer.visible===false)continue;
   for(const feature of layer.features){if(feature.visible===false||!['point','line','polyline','polygon'].includes(feature.type))continue;
    vertices(feature).forEach((point,index)=>{const p=vp.worldToScreen(point.x,point.y),d=Math.hypot(p.x-screen.x,p.y-screen.y);if(d<distance){distance=d;best={feature,index};}});
   }
  }return best;
 }
 function guidance(gps,target,crs,proj,now=Date.now()){
  if(!gps||!crs||!Number.isFinite(gps.lat)||!Number.isFinite(gps.lon)||!Number.isFinite(gps.time)||now-gps.time>10000||now<gps.time-5000)return {valid:false,message:'Güncel konum bekleniyor'};
  const [lon,lat]=proj(crs,'EPSG:4326',[target.x,target.y]);if(!Number.isFinite(lon)||!Number.isFinite(lat)||Math.abs(lat)>90||Math.abs(lon)>180)throw Error('Hedef koordinatı geçersiz');
  const rad=Math.PI/180,d=(lon-gps.lon)*rad;
  const angle=Math.atan2(Math.sin(d)*Math.cos(lat*rad),Math.cos(gps.lat*rad)*Math.sin(lat*rad)-Math.sin(gps.lat*rad)*Math.cos(lat*rad)*Math.cos(d));
  const distance=S.distance({x:gps.lon,y:gps.lat},{x:lon,y:lat},'EPSG:4326');
  return {valid:true,distance,bearing:(angle/rad+360)%360,east:distance*Math.sin(angle),north:distance*Math.cos(angle),accuracy:gps.dog,withinAccuracy:Number.isFinite(gps.dog)&&distance<=gps.dog};
 }
 function mount(M,ui){
  const arrival=new root.HCGnss.Stakeout();let arrivalKey='',fitPending=false;
  const $=id=>document.getElementById(id),pending=new Map();let serial=0,logged=false,options=[],active=null,neighborhoodRevision=0,parcelRevision=0,parcelBusy=false;
  root.HCCbsReply=(id,value)=>{const item=pending.get(id);if(!item)return;pending.delete(id);clearTimeout(item.timer);if(value.ok)item.resolve(value.veri);else{if(value.kod===401)setLogin(null);item.reject(Error(value.hata||'CBS işlemi başarısız'));}};
  function request(action,data={}){return new Promise((resolve,reject)=>{
   if(!root.HCCbsNative){reject(Error('CBS bağlantısı güncel Android APK içinde kullanılabilir'));return;}
   const id='cbs_'+(++serial),timer=setTimeout(()=>{pending.delete(id);reject(Error('CBS yanıtı gecikti; tekrar deneyin'));},65000);pending.set(id,{resolve,reject,timer});
   try{root.HCCbsNative.request(id,action,JSON.stringify(data));}catch(e){clearTimeout(timer);pending.delete(id);reject(e);}
  });}
  // T.C. kimlik no ile giriş (20.11.2026, masaüstü js/cbs.js ile aynı kural): sunucu girişte TC'yi "email" alanında kabul eder.
  function tcDenetle(tc){const s=String(tc||'');if(!/^\d{11}$/.test(s))return 'T.C. kimlik no 11 haneli olmalı';if(s[0]==='0')return 'T.C. kimlik no 0 ile başlamaz';
   const d=s.split('').map(Number),tek=d[0]+d[2]+d[4]+d[6]+d[8],cift=d[1]+d[3]+d[5]+d[7];
   if(((tek*7-cift)%10+10)%10!==d[9]||d.slice(0,10).reduce((a,b)=>a+b,0)%10!==d[10])return 'T.C. kimlik no geçersiz — numarayı kontrol edin';return null;}
  /** Ekranda ad; ad yoksa TC'nin yalnız ilk 3 ve son 2 hanesi */
  function userName(user){const ad=[user.ad,user.soyad].filter(Boolean).join(' ');if(ad)return ad;const k=String(user.email||'');return /^\d{11}$/.test(k)?k.slice(0,3)+'******'+k.slice(9):(k||'Bağlandı');}
  function setLogin(user){logged=!!user;M.cbsOturum=logged;if(!logged)cancelParcel();$('cbs-giris-alan').hidden=logged;$('cbs-parsel-alan').hidden=!logged;$('cbs-kullanici').textContent=user?userName(user):'';if(M.basemap&&M.basemap.oturumDegisti)M.basemap.oturumDegisti();}
  function list(value){if(Array.isArray(value))return value;for(const key of ['items','data','ilceler','mahalleler','results'])if(Array.isArray(value&&value[key]))return value[key];return [];}
  function select(id,items){const element=$(id);element.replaceChildren();for(const item of items){const option=document.createElement('option');option.value=String(item.id??item.ilce_id??item.mahalle_id??item.value??'');option.textContent=item.ad||item.adi||item.name||option.value;element.append(option);}}
  async function neighborhoods(){const revision=++neighborhoodRevision;select('cbs-mahalle',[]);$('cbs-indir').disabled=true;try{const value=await request('neighborhoods',{ilce_id:$('cbs-ilce').value});if(revision!==neighborhoodRevision)return;select('cbs-mahalle',list(value));$('cbs-durum').textContent=$('cbs-mahalle').options.length?'Mahalle, ada ve parsel seçin':'Mahalle bulunamadı';}catch(e){if(revision===neighborhoodRevision)$('cbs-durum').textContent=e.message;}finally{if(revision===neighborhoodRevision)$('cbs-indir').disabled=false;}}
  async function task(id,action){$(id).disabled=true;try{await action();}catch(e){$('cbs-durum').textContent=e.message;}finally{$(id).disabled=false;}}
  $('d-cbs').onclick=()=>ui.panel('s-cbs',true);
  $('cbs-tc').addEventListener('input',()=>{const t=$('cbs-tc').value.replace(/\D/g,'').slice(0,11);if(t!==$('cbs-tc').value)$('cbs-tc').value=t;});
  $('cbs-tc').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();$('cbs-sifre').focus();}});
  $('cbs-sifre').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();$('cbs-giris').click();}});
  $('cbs-giris').onclick=()=>task('cbs-giris',async()=>{
   const tc=$('cbs-tc').value.replace(/\D/g,''),sifre=$('cbs-sifre').value;if(!tc||!sifre)throw Error('T.C. kimlik no ve şifre gerekli');const hata=tcDenetle(tc);if(hata)throw Error(hata);$('cbs-durum').textContent='Giriş yapılıyor…';
   try{const user=await request('login',{email:tc,sifre});setLogin(user);select('cbs-ilce',list(await request('districts')));if($('cbs-ilce').value)await neighborhoods();}finally{$('cbs-sifre').value='';}
  });
  $('cbs-cikis').onclick=()=>task('cbs-cikis',async()=>{await request('logout');setLogin(null);$('cbs-durum').textContent='Oturum kapatıldı';});
  $('cbs-ilce').onchange=neighborhoods;
  function current(context){return context.project===M.project&&context.crs===M.crs&&context.revision===parcelRevision&&logged;}
  function insertParcel(data,crs,identity,fit){
   const raw=parcelFeatures(data,crs,identity,root.proj4);let layer=M.project.layers.find(l=>l.name==='CBS_PARSEL');
   if(layer?.locked)throw Error('CBS_PARSEL katmanı kilitli');
   const features=raw.map(item=>{const f=new root.HaritaCAD.Feature(item.type,item.geometry,item.properties);f.style=item.style;return f;}),keys=new Set(features.map(parcelKey));
   if(!layer)layer=M.project.addLayer('CBS_PARSEL',{color:'#f0c040'});
   layer.features=layer.features.filter(f=>!(f.properties.sahaParsel&&keys.has(parcelKey(f))));
   for(const f of features)layer.addFeature(f);
   layer.visible=true;M.crs=crs;M.project.coordinateSystem=crs;M.project.projectionCrs=crs;$('gps-crs').value=crs;M.degisti=true;active=null;
   $('bos').style.display='none';ui.layers();if(fit)M.sigdir();else M.ciz();refresh();
   const first=features[0].properties,name=first.ada!=null&&first.parsel!=null?first.ada+'/'+first.parsel:'Parsel';
   const message=name+' indirildi · '+raw.reduce((n,f)=>n+vertices(f).length,0)+' köşe/kırık';$('cbs-durum').textContent=message;ui.message(message);return message;
  }
  $('cbs-indir').onclick=()=>task('cbs-indir',async()=>{
   if(!logged)throw Error('Önce giriş yapın');
   const identity={mahalle_id:$('cbs-mahalle').value,mahalle:$('cbs-mahalle').selectedOptions[0]?.textContent,ada:$('cbs-ada').value.trim(),parsel:$('cbs-parsel').value.trim()};
   if(!identity.mahalle_id||!/^\d+$/.test(identity.ada)||!/^\d+$/.test(identity.parsel))throw Error('Mahalle seçin; ada ve parsel numaralarını girin');
   if(!M.crs&&M.project.layers.some(l=>l.features.length))throw Error('Çizimin koordinat sistemini Konum bölümünden seçin');
   const context={project:M.project,crs:M.crs,revision:++parcelRevision};
   $('cbs-durum').textContent='Parsel indiriliyor…';const data=await request('parcel',identity);
   if(!current(context))return;
   insertParcel(data,context.crs||'EPSG:5255',identity,true);ui.panel('s-cbs',false);ui.panel('s-aplikasyon',true);
  });
  function cancelParcel(){parcelRevision++;parcelBusy=false;if(M.kip==='parsel')M.kip='gez';$('cbs-secim').hidden=true;}
  $('cbs-haritadan').onclick=()=>{
   if(!logged){ui.panel('s-cbs',true);$('cbs-durum').textContent='Önce giriş yapın';return;}
   if(!M.crs){ui.panel('s-gps',true);ui.message('Önce çizimin koordinat sistemini seçin. Boş çizimde Altlık → Google Uydu ile başlayabilirsiniz.');return;}
   cancelPick();M.kip='parsel';M.takip=false;$('gps-takip').textContent='Beni takip et: kapalı';$('gps-takip').setAttribute('aria-pressed','false');
   $('olcu-arac').hidden=true;$('d-olc').classList.remove('etkin');$('bos').style.display='none';ui.panel('s-cbs',false);
   $('cbs-secim').hidden=false;$('cbs-secim-mesaj').textContent='Parselin içine dokunun. Kaydırabilir ve iki parmakla yakınlaştırabilirsiniz.';
  };
  $('cbs-secim-iptal').onclick=()=>{cancelParcel();ui.message('Haritadan parsel getirme kapatıldı');};
  async function pickParcel(screen){
   if(M.kip!=='parsel'||parcelBusy)return;
   const context={project:M.project,crs:M.crs,revision:++parcelRevision};parcelBusy=true;
   try{
    const point=queryPoint(M.viewport.screenToWorld(screen.x,screen.y),context.crs,root.proj4);
    $('cbs-secim-mesaj').textContent='Tıklanan parsel getiriliyor…';
    const data=await request('parcelAtPoint',point);if(!current(context)||M.kip!=='parsel')return;
    const message=insertParcel(data,context.crs,{},false);$('cbs-secim-mesaj').textContent=message+' · Başka bir parselin içine dokunabilirsiniz.';
   }catch(e){if(current(context)&&M.kip==='parsel'){$('cbs-secim-mesaj').textContent=e.message+' · Başka bir yere dokunun veya yeniden deneyin.';ui.message(e.message);}}
   finally{if(context.revision===parcelRevision)parcelBusy=false;}
  }
  // Alanın içindeki yazı (parsel no / ad) — liste ve hedef adında kullanılır (1.3.0)
  const icYazi=new WeakMap();
  function label(f){const p=f.properties||{};if(f.type==='point')return p.name||f.name||'Nokta';if(f.type==='line')return p.name||'Çizgi';const ic=icYazi.get(f);return (p.ada!=null?p.ada+'/'+p.parsel:p.name||(ic?ic:'Sınır'))+(p.parca>1||p.halka?' · parça '+(p.parca||1):'')+(p.halka?' · iç sınır '+p.halka:'');}
  /* Hedef listesi (1.3.0): gerçek çizimlerde binlerce obje olur ("Sınır · parça 1" × 2256). Liste en yakından sıralanır,
     en çok 200 kalem gösterilir; tabaka süzgeci ve arama; alanlarda içindeki yazı (parsel no) ad olarak kullanılır.
     Seçeneğin değeri tam listedeki sıradır (options) — ekrandan seçim ve eski davranış aynı kalır. */
  let layerOf=new Map(),texts=[];
  function refPoint(){return root.HCGnss.fresh(M.gps)&&Number.isFinite(M.gps?.x)?{x:M.gps.x,y:M.gps.y}:{x:M.viewport.centerX,y:M.viewport.centerY};}
  function nearestDistance(f,q){let d=Infinity;for(const p of vertices(f))d=Math.min(d,Math.hypot(p.x-q.x,p.y-q.y));return d;}
  function inside(p,poly){let c=false;for(let i=0,j=poly.length-1;i<poly.length;j=i++){const a=poly[i],b=poly[j];if(((a.y>p.y)!==(b.y>p.y))&&p.x<(b.x-a.x)*(p.y-a.y)/((b.y-a.y)||1e-12)+a.x)c=!c;}return c;}
  function textInside(f){
   if(icYazi.has(f)||f.type!=='polygon')return;const pts=vertices(f);if(pts.length<3)return;
   let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;for(const p of pts){x0=Math.min(x0,p.x);y0=Math.min(y0,p.y);x1=Math.max(x1,p.x);y1=Math.max(y1,p.y);}
   const hits=texts.filter(t=>t.x>=x0&&t.x<=x1&&t.y>=y0&&t.y<=y1&&inside(t,pts));
   const best=hits.find(t=>/^\d+(\s*\/\s*\d+)?$/.test(t.text))||hits[0];icYazi.set(f,best?best.text:'');
  }
  function fillLayers(){
   const s=$('apl-katman'),keep=s.value,count=new Map();
   for(const f of options){const n=layerOf.get(f)?.name||'';count.set(n,(count.get(n)||0)+1);}
   const yardimci=[...count].filter(([n])=>YARDIMCI.test(n)).reduce((t,[,c])=>t+c,0);
   s.replaceChildren();const all=document.createElement('option');all.value='';all.textContent='Tümü'+(yardimci?' (yardımcı tabakalar hariç)':'')+' ('+(options.length-yardimci)+')';s.append(all);
   if(yardimci){const h=document.createElement('option');h.value='*';h.textContent='Hepsi (eğri, grid, pafta dahil) ('+options.length+')';s.append(h);}
   for(const [n,c]of [...count].sort((a,b)=>a[0].localeCompare(b[0],'tr'))){const o=document.createElement('option');o.value=n;o.textContent=n+' ('+c+')';s.append(o);}
   s.value=[...s.options].some(o=>o.value===keep)?keep:'';
  }
  // Aplikasyon hedefi olmayan yardımcı tabakalar (eşyükselti eğrileri, grid, Netcad @ tabakaları, pafta / antet / lejant)
  const YARDIMCI=/^@|^(EĞRI|EGRI|EĞRİ|GRID|GRIDKOOR|KARELAJ|UCGEN|ÜÇGEN|PAFTA|ANTET|BASLIK|BAŞLIK|LEJANT|PLAN_LEJANT|CIZPEN|ÇİZPEN|DEGER|SEV|ŞEV|NKOT|NADI)/i;
  function show(ensure){
   const layer=$('apl-katman').value,q=$('apl-ara').value.trim().toLocaleLowerCase('tr'),ref=refPoint();
   let items=options.map((f,i)=>({f,i,d:nearestDistance(f,ref)})).filter(o=>{const n=layerOf.get(o.f)?.name||'';return layer==='*'||(layer?n===layer:!YARDIMCI.test(n));});
   items.sort((a,b)=>a.d-b.d);
   if(q){for(const o of items.slice(0,1500))textInside(o.f);items=items.filter(o=>(label(o.f)+' '+(layerOf.get(o.f)?.name||'')).toLocaleLowerCase('tr').includes(q));}
   const shown=items.slice(0,200);
   if(ensure&&!shown.some(o=>o.f===ensure)){const i=options.indexOf(ensure);if(i>=0)shown.unshift({f:ensure,i,d:nearestDistance(ensure,ref)});}
   for(const o of shown)textInside(o.f);
   const metric=M.crs&&M.crs!=='EPSG:4326';
   select('apl-parsel',shown.map(o=>({id:o.i,ad:label(o.f)+' · '+(layerOf.get(o.f)?.name||'')+(metric&&Number.isFinite(o.d)?' · '+(o.d<1000?o.d.toFixed(0)+' m':(o.d/1000).toFixed(1)+' km'):'')})));
   $('apl-say').textContent=options.length?(items.length+' hedef'+(items.length>shown.length?' · en yakın '+shown.length+' gösteriliyor':'')+(layer||q?' (süzüldü)':'')):'';
  }
  function refresh(preserve=false){
   const previous=preserve?active:null;options=[];layerOf=new Map();texts=[];
   for(const layer of M.project.layers)if(layer.visible!==false)for(const feature of layer.features){
    if(feature.visible!==false&&['point','line','polygon','polyline'].includes(feature.type)&&vertices(feature).length){options.push(feature);layerOf.set(feature,layer);}
    else if(feature.type==='text'&&feature.geometry&&Number.isFinite(feature.geometry.x)&&String(feature.geometry.text||'').trim())texts.push({x:feature.geometry.x,y:feature.geometry.y,text:String(feature.geometry.text).trim().slice(0,40)});
   }
   fillLayers();show(previous&&previous.feature);
   if(previous&&options.includes(previous.feature))$('apl-parsel').value=String(options.indexOf(previous.feature));
   corners();
   if(previous?.point&&previous.project===M.project&&previous.crs===M.crs){active=previous;$('apl-parsel').selectedIndex=-1;$('apl-kose').replaceChildren();update();}
   else if(previous&&options.includes(previous.feature)){$('apl-kose').value=String(previous.index);choose();}
  }
  function corners(){const f=options[Number($('apl-parsel').value)];select('apl-kose',f?vertices(f).map((p,i)=>({id:i,ad:(f.type==='point'?'Nokta':'K'+(i+1))+' · '+p.x.toFixed(3)+' / '+p.y.toFixed(3)})):[]);active=null;update();M.ciz();}
  function choose(){
   if($('apl-parsel').selectedIndex<0)return false;
   const f=options[Number($('apl-parsel').value)],index=Number($('apl-kose').value);if(!f||!vertices(f)[index])return false;
   if(!M.crs){ui.panel('s-gps',true);ui.message('Koordinat sistemi seçin');return false;}
   if(f.properties.sahaCrs&&f.properties.sahaCrs!==M.crs){ui.message('Parselin kayıtlı koordinat sistemi ile çizim farklı; Konum ayarını düzeltin');return false;}
   active={feature:f,index,crs:M.crs};if(M.tracker.id==null)ui.startGPS();update();M.ciz();return true;
  }
  function cancelPick(){cancelParcel();if(M.kip==='aplikasyon')M.kip='gez';$('apl-secim').hidden=true;}
  function reset(){cancelPick();active=null;options=[];update();}
  function begin(center){
   update();if(!active&&!choose())return;
   cancelPick();M.kip='gez';M.takip=false;$('gps-takip').textContent='Beni takip et: kapalı';$('gps-takip').setAttribute('aria-pressed','false');
   $('olcu-arac').hidden=true;$('d-olc').classList.remove('etkin');
   const point=active.point||vertices(active.feature)[active.index];
   if(center){M.viewport.centerX=point.x;M.viewport.centerY=point.y;M.viewport.zoom=M.crs==='EPSG:4326'?300000:3;}fitPending=!!center;
   ui.panel('s-aplikasyon',false);if(M.tracker.id==null)ui.startGPS();M.ciz();
  }
  function pick(screen){
   if(M.kip!=='aplikasyon')return;
   if(!M.crs){cancelPick();ui.panel('s-gps',true);ui.message('Koordinat sistemi seçin');return;}
   if($('apl-secim-tur').value==='free'){
    const point=M.viewport.screenToWorld(screen.x,screen.y);
    active={point,project:M.project,crs:M.crs};$('apl-parsel').selectedIndex=-1;$('apl-kose').replaceChildren();
   }else{
    const found=nearest(M.project,M.viewport,screen);
    if(!found){$('apl-secim-mesaj').textContent='Yakında görünür nokta veya köşe yok. Yakınlaştırıp noktanın üzerine dokunun.';return;}
    refresh();show(found.feature);$('apl-parsel').value=String(options.indexOf(found.feature));corners();$('apl-kose').value=String(found.index);if(!choose())return;
   }
   begin(false);ui.message('Aplikasyon hedefi ekrandan seçildi');
  }
  $('d-aplikasyon').onclick=()=>{refresh(true);ui.panel('s-aplikasyon',true);};$('apl-parsel').onchange=()=>{corners();choose();};$('apl-kose').onchange=choose;
  $('apl-katman').onchange=()=>show(active&&active.feature);$('apl-ara').oninput=()=>show(active&&active.feature);
  /** Obje Bilgisi ▸ Aplikasyon: bu objeyi hedef yap (nokta ya da ilk köşe) */
  function target(feature){
   refresh();if(!options.includes(feature))return false;show(feature);$('apl-parsel').value=String(options.indexOf(feature));corners();$('apl-kose').value='0';return choose();
  }
  for(const [id,step]of [['apl-onceki',-1],['apl-sonraki',1]])$(id).onclick=()=>{const select=$('apl-kose'),n=select.options.length;if(!n)return;select.selectedIndex=(select.selectedIndex+step+n)%n;choose();};
  $('apl-ekrandan').onclick=()=>{
   if(!M.crs){ui.panel('s-gps',true);ui.message('Önce çizimin koordinat sistemini seçin');return;}
   M.kip='aplikasyon';$('olcu-arac').hidden=true;$('d-olc').classList.remove('etkin');$('bos').style.display='none';
   ui.panel('s-aplikasyon',false);$('apl-secim').hidden=false;
   $('apl-secim-mesaj').textContent=$('apl-secim-tur').value==='free'?'Hedef konuma dokunun. Kaydırabilir ve iki parmakla yakınlaştırabilirsiniz.':'Mevcut nokta veya köşeye dokunun. Kaydırabilir ve iki parmakla yakınlaştırabilirsiniz.';M.ciz();
  };
  $('apl-secim-iptal').onclick=()=>{cancelPick();ui.message('Nokta seçimi iptal edildi');};
  $('apl-z-onay').onchange=update;
  $('apl-baslat').onclick=()=>begin(true);
  $('apl-durdur').onclick=()=>{reset();M.ciz();ui.panel('s-aplikasyon',false);};
  function fitBoth(){
   if(!active||!root.HCGnss.fresh(M.gps)||!Number.isFinite(M.gps.x))return false;
   const p=active.point||vertices(active.feature)[active.index],v=M.viewport;
   const padding=80,top=$('apl-ozet').offsetHeight+25,w=Math.max(80,v.width-padding*2),h=Math.max(80,v.height-top-padding);
   const maxZoom=M.crs==='EPSG:4326'?300000:20;
   v.zoom=Math.min(maxZoom,w/Math.max(Math.abs(p.x-M.gps.x),1e-9),h/Math.max(Math.abs(p.y-M.gps.y),1e-9));
   v.centerX=(p.x+M.gps.x)/2;v.centerY=(p.y+M.gps.y)/2+(top-padding)/(2*v.zoom);return true;
  }
  $('apl-birlikte').onclick=()=>{if(!fitBoth()){fitPending=true;ui.startGPS();ui.message('Güncel konum bekleniyor');}M.ciz();};
  for(const id of ['apl-tolerans','apl-yakin'])$(id).onchange=()=>{arrival.reset();arrivalKey='';update();M.ciz();};
  function update(){
   const box=$('apl-ozet');box.hidden=!active;if(!active){arrival.reset();arrivalKey='';fitPending=false;$('apl-bilgi').textContent=options.length?'Listeden veya ekrandan hedef nokta seçin.':'Nokta/sınır içeren çizim açın veya ekrandan serbest konum seçin.';return;}
   const f=active.feature;if(active.crs!==M.crs||(active.point?active.project!==M.project:!M.project.layers.some(l=>l.visible!==false&&l.features.includes(f)&&f.visible!==false))){active=null;box.hidden=true;return;}
   const point=active.point||vertices(f)[active.index];if(!point){active=null;box.hidden=true;return;}let text=(active.point?'Ekrandan seçilen konum · '+point.x.toFixed(3)+' / '+point.y.toFixed(3):label(f)+(f.type==='point'?'':' · K'+(active.index+1)))+'\n';
   $('apl-mesafe').textContent='—';$('apl-yon-turu').textContent='';box.dataset.state='waiting';
   try{
    const tolerance=Number($('apl-tolerans').value),near=Number($('apl-yakin').value);
    if(!Number.isFinite(tolerance)||tolerance<0.01||tolerance>10||!Number.isFinite(near)||near<tolerance||near>100)throw Error('Tolerans 0,01–10 m; yaklaşma mesafesi toleranstan büyük ve en fazla 100 m olmalı.');
    const key=JSON.stringify([M.crs,point.x,point.y,tolerance,near]);if(key!==arrivalKey){arrival.reset();arrivalKey=key;}
    const g=guidance(M.gps,point,M.crs,root.proj4),state=arrival.update(g,tolerance,near,M.gps?.fixId||M.gps?.time);
    box.dataset.state=state.state;
    const status={waiting:'Güncel konum bekleniyor',far:'Hedefe ilerleyin',near:'Hedefe yaklaştınız',precision:'Hassasiyet yetersiz · hedef doğrulanmış değildir',holding:'Tolerans içinde · ölçü doğrulanıyor',arrived:'Tolerans içinde'}[state.state];
    $('apl-durum').textContent=status;
    if(g.valid){
     $('apl-mesafe').textContent=g.distance.toFixed(3)+' m';
     const heading=M.gps.heading,compass=heading?.valid&&Number.isFinite(heading.degrees)&&Date.now()-heading.time<3000;
     $('apl-ok').style.transform='rotate('+(g.bearing-(compass?heading.degrees:0))+'deg)';
     $('apl-yon-turu').textContent=compass?'Tablet yönüne göre':'Harita kuzeyi ↑ · Pusula kullanılamıyor';
     text+=`${g.east>=0?'Doğu':'Batı'}: ${Math.abs(g.east).toFixed(3)} m · ${g.north>=0?'Kuzey':'Güney'}: ${Math.abs(g.north).toFixed(3)} m\nYön: ${g.bearing.toFixed(0)}° · Tolerans: ${tolerance.toFixed(2)} m`;
     if(state.alert&&$('apl-ses').checked&&!document.hidden){try{if(root.HCLocation?.signal)root.HCLocation.signal(state.alert);else if(navigator.vibrate)navigator.vibrate(state.alert==='arrived'?[200,100,200,100,400]:[150,100,150]);}catch(_){}}
     if(fitPending&&fitBoth())fitPending=false;
    }else text+=g.message;
   }catch(e){arrival.reset();$('apl-durum').textContent=e.message;text+=e.message;}
   if(M.gps)text+='\nYatay ± '+root.HCGnss.precision(M.gps.dog)+' · '+(M.gps.shared?'Paylaşılan konum':'Cihaz konumu');
   if(Number.isFinite(point.z)&&!f?.properties.sahaParsel){text+='\nHedef Z: '+point.z.toFixed(3)+' m';if($('apl-z-onay').checked&&root.HCGnss.fresh(M.gps)){try{const z=M.fieldHeight().z;text+=' · ΔZ (hedef − ölçü): '+(point.z-z).toFixed(3)+' m';}catch(_){text+=' · Ölçülen Z yok';}}}
   $('apl-detay').textContent=text;$('apl-bilgi').textContent=$('apl-durum').textContent+'\nKalan: '+$('apl-mesafe').textContent+'\n'+text;
  }
  function draw(){update();if(!active)return;const ctx=M.viewport.ctx,vp=M.viewport,points=active.point?[active.point]:vertices(active.feature),index=active.point?0:active.index;ctx.save();ctx.setTransform(vp.dpr,0,0,vp.dpr,0,0);ctx.font='bold 13px sans-serif';ctx.textAlign='left';
   points.forEach((p,i)=>{const s=vp.worldToScreen(p.x,p.y);ctx.fillStyle=i===index?'#ff6464':'#f0c040';ctx.beginPath();ctx.arc(s.x,s.y,i===index?7:4,0,2*Math.PI);ctx.fill();if(active.point||active.feature.type!=='point')ctx.fillText(active.point?'Hedef':'K'+(i+1),s.x+9,s.y-8);});
   if(root.HCGnss.fresh(M.gps)&&M.gps.x!=null){const a=vp.worldToScreen(M.gps.x,M.gps.y),p=points[index],b=vp.worldToScreen(p.x,p.y);ctx.strokeStyle='#ff6464';ctx.lineWidth=2;ctx.setLineDash([7,5]);ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.stroke();}ctx.restore();
  }
  setInterval(update,1000);return {refresh,update,draw,request,pick,pickParcel,cancelPick,reset,target,label};
 }
 root.HCParsel={geometries,identityOf,parcelKey,queryPoint,parcelFeatures,vertices,nearest,guidance,mount};
})(typeof window==='undefined'?globalThis:window);
