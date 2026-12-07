/* Telefon saha araçları: koordinat seçimi, GPS yaşam döngüsü ve yerel kayıt. */
(function (root) {
  'use strict';
  const CRS = [
    ['EPSG:5254', 'ITRF96 / TM 3° — dilim 30'], ['EPSG:5255', 'ITRF96 / TM 3° — dilim 33 (Karabük)'],
    ['EPSG:5256', 'ITRF96 / TM 3° — dilim 36'], ['EPSG:5257', 'ITRF96 / TM 3° — dilim 39'],
    ['EPSG:5258', 'ITRF96 / TM 3° — dilim 42'], ['EPSG:23035', 'ED50 / UTM 6° — zon 35'],
    ['EPSG:23036', 'ED50 / UTM 6° — zon 36 (Orman)'], ['EPSG:32635', 'WGS84 / UTM 6° — zon 35'],
    ['EPSG:32636', 'WGS84 / UTM 6° — zon 36'], ['EPSG:32637', 'WGS84 / UTM 6° — zon 37'],
    ['EPSG:3857', 'Web Mercator'], ['EPSG:4326', 'WGS84 — enlem / boylam']
  ];
  function register(proj) {
    for (const zone of [35,36,37]) proj.defs('EPSG:326'+zone, '+proj=utm +zone='+zone+' +datum=WGS84 +units=m +no_defs');
  }
  function explicitCrs(project) {
    const aliases = {WGS84:'EPSG:4326',ITRF96_30:'EPSG:5254',ITRF96_33:'EPSG:5255',ITRF96_36:'EPSG:5256'};
    const value = project.projectionCrs && project.projectionCrs !== 'auto' ? project.projectionCrs : project.coordinateSystem;
    return CRS.some(c => c[0] === value) ? value : aliases[value] || '';
  }
  function projectPosition(position, crs, proj) {
    const c=position.coords, lon=c.longitude, lat=c.latitude;
    if (!Number.isFinite(lat)||!Number.isFinite(lon)||Math.abs(lat)>90||Math.abs(lon)>180) throw Error('Geçersiz konum');
    let x=null,y=null,radius=null;
    const accuracy=Number.isFinite(c.accuracy)&&c.accuracy>=0?c.accuracy:null;
    if(crs) {
      [x,y]=proj('EPSG:4326',crs,[lon,lat]);
      if(!Number.isFinite(x)||!Number.isFinite(y)) throw Error('Koordinat dönüşümü yapılamadı');
      if(accuracy!=null){const q=proj('EPSG:4326',crs,[lon,Math.min(89.999999,lat+accuracy/111320)]);radius=Math.hypot(q[0]-x,q[1]-y);}
    }
    return {lat,lon,x,y,dog:accuracy,radius,time:Number.isFinite(position.timestamp)?position.timestamp:0,altitude:Number.isFinite(c.altitude)?c.altitude:null,altitudeAccuracy:Number.isFinite(c.altitudeAccuracy)?c.altitudeAccuracy:null,mslAltitude:Number.isFinite(c.mslAltitude)?c.mslAltitude:null,mslAccuracy:Number.isFinite(c.mslAccuracy)?c.mslAccuracy:null,provider:position.provider||'web',shared:position.shared===true,fixId:position.fixId||null,heading:position.heading||null};
  }
  function distance(a,b,crs){
    if(crs!=='EPSG:4326')return Math.hypot(b.x-a.x,b.y-a.y);
    const r=Math.PI/180,dlat=(b.y-a.y)*r,dlon=(b.x-a.x)*r;
    const h=Math.sin(dlat/2)**2+Math.cos(a.y*r)*Math.cos(b.y*r)*Math.sin(dlon/2)**2;
    return 6371008.8*2*Math.asin(Math.sqrt(Math.min(1,h)));
  }
  function area(points,crs){
    if(points.length<3)return 0;let sum=0;
    for(let i=0;i<points.length;i++){
      const a=points[i],b=points[(i+1)%points.length];
      if(crs==='EPSG:4326'){const r=Math.PI/180;sum+=(b.x-a.x)*r*(2+Math.sin(a.y*r)+Math.sin(b.y*r));}
      else sum+=(a.x-points[0].x)*(b.y-points[0].y)-(b.x-points[0].x)*(a.y-points[0].y);
    }
    return Math.abs(sum)/2*(crs==='EPSG:4326'?6371008.8**2:1);
  }
  class Tracker {
    constructor(geo,onPosition,onError){this.geo=geo;this.onPosition=onPosition;this.onError=onError;this.id=null;this.generation=0;}
    start(){
      this.stop();const generation=this.generation;
      if(!this.geo)throw Error('Bu cihazda konum hizmeti yok');
      this.id=this.geo.watchPosition(p=>{if(generation===this.generation)this.onPosition(p);},e=>{
        if(generation!==this.generation)return;
        if(e.code===1||e.code===4)this.stop();this.onError(e);
      },{enableHighAccuracy:true,maximumAge:0,timeout:20000});
    }
    stop(){if(this.id!=null)this.geo.clearWatch(this.id);this.id=null;this.generation++;}
  }
  function dbKur(db){
    if(!db.objectStoreNames.contains('projects'))db.createObjectStore('projects');
    if(!db.objectStoreNames.contains('recent'))db.createObjectStore('recent');
  }
  /** Son açılan dosyaların ham baytları (ad -> {ad,boy,zaman,veri}); liste bilgisi localStorage'da tutulur. */
  function sonStore(islem,ad,deger){
    return new Promise((resolve,reject)=>{
      if(!root.indexedDB){reject(Error('Bu tarayıcıda yerel kayıt yok'));return;}
      const request=root.indexedDB.open('haritacad-saha',2);
      request.onupgradeneeded=()=>dbKur(request.result);
      request.onerror=()=>reject(request.error);
      request.onsuccess=()=>{
        const db=request.result,yaz=islem==='put'||islem==='del',tx=db.transaction('recent',yaz?'readwrite':'readonly'),s=tx.objectStore('recent');
        const op=islem==='put'?s.put(deger,ad):islem==='del'?s.delete(ad):s.get(ad);let sonuc;
        op.onsuccess=()=>{sonuc=op.result;};
        tx.oncomplete=()=>{db.close();resolve(sonuc);};
        tx.onabort=tx.onerror=()=>{db.close();reject(tx.error||Error('Telefon kaydı tamamlanamadı'));};
      };
    });
  }
  function store(mode,value){
    return new Promise((resolve,reject)=>{
      if(!root.indexedDB){reject(Error('Bu tarayıcıda yerel kayıt yok; Proje indir seçeneğini kullanın'));return;}
      const request=root.indexedDB.open('haritacad-saha',2);
      request.onupgradeneeded=()=>dbKur(request.result);
      request.onerror=()=>reject(request.error);
      request.onsuccess=()=>{
        const db=request.result,tx=db.transaction('projects',mode==='save'?'readwrite':'readonly'),s=tx.objectStore('projects');
        const operation=mode==='save'?s.put(value,'last'):s.get('last');let result;
        operation.onsuccess=()=>{result=operation.result;};
        tx.oncomplete=()=>{db.close();resolve(result);};
        tx.onabort=tx.onerror=()=>{db.close();reject(tx.error||Error('Telefon kaydı tamamlanamadı'));};
      };
    });
  }
  async function androidExport(bridge,content,name,type){
    const bytes=content instanceof Uint8Array?content:new TextEncoder().encode(content);
    if(bytes.length>256*1024*1024)throw Error('Dosya telefonda kaydetme sınırını aşıyor (256 MB)');
    const token=bridge.beginExport(name,type);if(!token)throw Error('Başka bir kaydetme işlemi açık veya dosya hazırlanamadı');
    try{
      for(let start=0;start<bytes.length;start+=32768){
        const chunk=bytes.subarray(start,start+32768);let binary='';for(const byte of chunk)binary+=String.fromCharCode(byte);
        if(!bridge.appendExport(token,btoa(binary)))throw Error('Dosya hazırlanamadı');
        if(start%(32768*16)===0)await new Promise(resolve=>setTimeout(resolve,0));
      }
      if(!bridge.finishExport(token))throw Error('Kaydetme penceresi açılamadı');
    }catch(e){bridge.abortExport(token);throw e;}
  }
  root.HCSaha={CRS,register,explicitCrs,projectPosition,distance,area,Tracker,store,sonStore,androidExport};
})(typeof window==='undefined'?globalThis:window);
