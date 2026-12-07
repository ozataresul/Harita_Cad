/* ES5 bootstrap: show startup errors even on an outdated Android WebView. */
(function(){
  window.HCMobileErrors=[];
  window.HCMobileStage='Uygulama dosyaları';
  window.HCMobileStep=function(stage){window.HCMobileStage=stage;var status=document.getElementById('durum');if(status)status.textContent='Başlatılıyor: '+stage;};
  function show(message){
    message=String(message);if(window.HCMobileErrors.indexOf(message)<0)window.HCMobileErrors.push(message);
    var box=document.getElementById('baslat-hata');
    if(box){box.hidden=false;box.textContent='Başlatma sorunu · '+window.HCMobileStage+': '+message;}
    var status=document.getElementById('durum');if(status)status.textContent='Başlatılamadı';
  }
  window.HCMobileFail=show;
  window.addEventListener('error',function(event){
    if(window.HCMobil&&window.HCMobil.ready)return;
    if(event.target&&event.target.tagName==='SCRIPT')show('Dosya yüklenemedi: '+event.target.getAttribute('src'));
    else if(event.message)show(event.message+(event.filename?' · '+event.filename.split('/').pop()+':'+event.lineno:''));
  },true);
  document.addEventListener('DOMContentLoaded',function(){if(window.HCMobileErrors.length)show(window.HCMobileErrors[0]);});
  setTimeout(function(){if(!(window.HCMobil&&window.HCMobil.ready))show(window.HCMobileErrors[0]||'Açılış tamamlanmadı');},12000);
  if(!Array.prototype.flat)Array.prototype.flat=function(depth){var output=[],level=depth==null?1:depth;this.forEach(function(item){if(Array.isArray(item)&&level>0)output=output.concat(item.flat(level-1));else output.push(item);});return output;};
  if(!Array.prototype.flatMap)Array.prototype.flatMap=function(fn,context){return this.map(fn,context).flat();};
  if(!Object.fromEntries)Object.fromEntries=function(entries){var value={};Array.from(entries).forEach(function(entry){Object.defineProperty(value,entry[0],{value:entry[1],enumerable:true,configurable:true,writable:true});});return value;};
  if(!Element.prototype.replaceChildren)Element.prototype.replaceChildren=function(){while(this.firstChild)this.removeChild(this.firstChild);for(var i=0;i<arguments.length;i++)this.appendChild(typeof arguments[i]==='string'?document.createTextNode(arguments[i]):arguments[i]);};
})();
