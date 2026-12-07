/* Field measurement rules shared by the UI and regression tests. */
(function(root){
 'use strict';const S=root.HCSaha;
 const number=v=>v==null||String(v).trim()===''?null:Number(String(v).replace(',','.'));
 function fresh(g,now=Date.now()){return !!g&&Number.isFinite(g.time)&&now-g.time<=10000&&now>=g.time-2000;}
 function precision(value){return Number.isFinite(value)&&value>=0?(value<1?(value*100).toFixed(1)+' cm':value.toFixed(2)+' m'):'—';}
 function height(g,options={}){
  const mode=options.mode||'device',offset=number(options.offset)||0;
  let z,reference,accuracy=null;
  if(mode==='manual'){z=number(options.manual);reference='manual';}
  else if(mode==='msl'){z=g?.mslAltitude;accuracy=g?.mslAccuracy;reference='msl';}
  else {z=g?.altitude;accuracy=g?.altitudeAccuracy;reference=g?.shared?'shared-device':'wgs84-ellipsoid';
   if(mode==='offset'){if(!Number.isFinite(number(options.offset)))throw Error('Geçerli Z düzeltmesi girin');z=Number.isFinite(z)?z+offset:null;reference='project-offset';}}
  if(!Number.isFinite(z))throw Error(mode==='msl'?'Cihaz MSL yüksekliği paylaşmıyor. Başka Z kaynağı seçin.':mode==='manual'?'Z kotunu girin.':'Konum kaynağı yükseklik paylaşmıyor. Z için elle kot girebilirsiniz.');
  return {z,reference,mode,offset:mode==='offset'?offset:0,accuracy:Number.isFinite(accuracy)?accuracy:null};
 }
 function capture(g,options={}){
  if(!fresh(g))throw Error('Güncel konum bekleniyor. Son konum 10 saniyeden eskiyse nokta alınmaz.');
  if(!Number.isFinite(g.x)||!Number.isFinite(g.y))throw Error('Önce çizimin koordinat sistemini seçin.');
  if(options.source==='shared'&&!g.shared)throw Error('GNSS Tool / paylaşılan konum bekleniyor.');
  if(g.provider==='network')throw Error('Ağ konumu yaklaşıktır; nokta almak için uydu (GPS) konumunu bekleyin.');
  if(options.source==='gps'&&g.provider!=='gps')throw Error('GPS/GNSS kaynağı bekleniyor. Ağ konumuyla nokta alınmaz.');
  const limit=number(options.limit);if(limit>0&&(!Number.isFinite(g.dog)||g.dog>limit+1e-6))throw Error('Yatay doğruluk sınırı aşılmış: '+precision(g.dog)+' / '+precision(limit));
  return height(g,options);
 }
 class NativeGeo {
  constructor(bridge,mode){this.bridge=bridge;this.mode=mode;this.watch=null;this.serial=0;}
  watchPosition(success,error){
   if(this.watch)this.clearWatch(this.watch.id);const id=++this.serial;let last='',message='';
   this.bridge.start(this.mode());
   const poll=()=>{if(!this.watch||this.watch.id!==id)return;
    try{const state=JSON.parse(this.bridge.snapshot());
     if(state.position){const p={...state.position,heading:state.heading},key=(p.fixId||JSON.stringify(p))+':'+(state.heading?.time||0);if(key!==last){last=key;success(p);}message='';}
     else if(!state.starting){const text=state.message||(state.active?'Güncel konum bekleniyor':'Konum durduruldu');if(message!==text){message=text;error({code:state.active?2:(state.code||4),message:text});}}
    }catch(e){error({code:2,message:'Android konum bilgisi okunamadı: '+e.message});}
   };
   this.watch={id,timer:root.setInterval(poll,500)};root.setTimeout(poll,0);return id;
  }
  clearWatch(id){if(!this.watch||this.watch.id!==id)return;root.clearInterval(this.watch.timer);this.watch=null;this.bridge.stop();}
 }
 class Stakeout {
  reset(){this.near=false;this.arrived=false;this.first=null;this.last=null;this.samples=0;}
  constructor(){this.reset();}
  update(g,tolerance,nearDistance,sampleTime,now=Date.now()){
   if(!g?.valid){this.first=null;this.last=null;this.samples=0;this.arrived=false;return {state:'waiting',alert:null};}
   let alert=null;
   if(g.distance>nearDistance*1.25)this.near=false;
   if(g.distance<=nearDistance&&!this.near){this.near=true;alert='near';}
   const accurate=Number.isFinite(g.accuracy)&&g.accuracy>=0&&g.accuracy<=tolerance+1e-6;
   if(g.distance>tolerance*1.5||!accurate)this.arrived=false;
   if(g.distance<=tolerance&&accurate){
    if(this.first==null)this.first=now;
    if(sampleTime!==this.last){this.last=sampleTime;this.samples++;
     if(this.samples>=3&&now-this.first>=1500&&!this.arrived){this.arrived=true;alert='arrived';}
    }
   }else{this.first=null;this.last=null;this.samples=0;}
   return {state:this.arrived&&g.distance<=tolerance?'arrived':g.distance<=tolerance?(accurate?'holding':'precision'):g.distance<=nearDistance?'near':'far',alert};
  }
 }
 function csv(project){
  const quote=v=>'"'+String(v??'').replace(/"/g,'""')+'"';
  const rows=[['Nokta','Y_Dogu','X_Kuzey','Z','Kod','Yatay_dogruluk_m','Dusey_dogruluk_m','Z_referansi','Konum_kaynagi','Paylasilan_konum','Konum_zamani','Not']];
  for(const layer of project.layers)for(const f of layer.features)if(f.type==='point'&&f.properties?.sahaOlcumu){const p=f.properties,g=f.geometry;rows.push([p.name,g.x,g.y,g.z,p.code,p.dogrulukMetre,p.yukseklikDogrulugu,p.zReferansi,p.konumSaglayici,p.paylasilanKonum,p.konumZamani,p.sahaNotu]);}
  return {count:rows.length-1,text:'\uFEFF'+rows.map(r=>r.map(quote).join(';')).join('\r\n')+'\r\n'};
 }
 function diagnostics(state){
  const d=state?.diagnostics;if(!d)return 'Konumu açın; Android kaynak bilgisi burada görünür.';
  const lines=[d.model||'Android','Hassas konum izni: '+(d.finePermission?'açık':'KAPALI — uygulama izinlerinden açın'),'Seçim: '+(state.mode||'auto')];
  if(Number.isFinite(d.satellites))lines.push('Uydu: '+d.satellites+' görünür · '+d.usedSatellites+' çözümde');
  for(const p of d.providers||[])lines.push(p.provider+' · '+(p.enabled?'açık':'kapalı')+' · '+(p.subscription==='listening'?'dinleniyor':p.subscription==='permission'?'izin yok':'kullanılamıyor'));
  for(const p of d.samples||[])lines.push((p.selected?'SEÇİLEN → ':'')+p.provider+(p.shared?' · mock':' · sistem')+' · ± '+precision(p.accuracy)+' · '+(Number.isFinite(p.ageMs)?(p.ageMs/1000).toFixed(1)+' sn':'yaş yok')+' · Z '+(Number.isFinite(p.altitude)?p.altitude.toFixed(3)+' m':'yok'));
  if(!d.samples?.length)lines.push('Henüz konum örneği gelmedi.');return lines.join('\n');
 }
 root.HCGnss={fresh,precision,height,capture,NativeGeo,Stakeout,csv,diagnostics};
})(typeof window==='undefined'?globalThis:window);
