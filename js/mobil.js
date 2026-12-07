/* ============================================================
   HaritaCAD SAHA — telefon/tablet sürümü (mobil.html)

   Masaüstü arayüzü (şerit, sağ tık, F4-F11, hover) dokunmatiğe
   çevrilemediği için AYRI bir arayüz. Çizim motoru aynı: core.js,
   canvas.js, io.js, ncz_parser.js, semboloji.js olduğu gibi kullanılır.

   KAPSAM (saha uygulaması, tam CAD değil):
     · NCZ / DXF / KML aç
     · parmakla kaydır, iki parmakla yakınlaştır
     · katman aç/kapa
     · objeye dokun → bilgi
     · ölçü (dokunduğun noktalar arası mesafe, toplam)
     · GPS ile "konumum" (WGS84 → çizimin koordinat sistemi, proj4)

   DWG (25.11.2026): LibreDWG WASM okuyucusu sayfada (js/lib/libredwg/dwg_okuyucu.js, WASM yalnız açılışta yüklenir).
   ÇALIŞMAYANLAR (masaüstüne bağlı): DWG kaydı (ODA), yazıcı çıktısı,
   Masaüstü CBS oturumu. Android kendi CBS girişi ile parsel indirebilir.
   ============================================================ */
(function () {
  'use strict';
  const H = window.HaritaCAD;
  const $ = (id) => document.getElementById(id);
  const S = window.HCSaha, G = window.HCGnss;
  let saveQueue=Promise.resolve(),saveSerial=0,openSerial=0;
  const kac = s => String(s == null ? '' : s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');

  const M = {
    project: null,
    viewport: null,
    renderer: null,
    kip: 'gez',            // gez | olc
    olcuNoktalari: [],
    gps: null,             // { lat, lon, dog, x, y }
    gpsIzle: null,
    crs: null,
    dosyaAdi: '',
    cizimIsteniyor: false,
    takip: false, degisti: false, sahaEklenen: [], alanOlc: false, konumAdet: 1
  };
  const VARSAYILAN_CRS = 'EPSG:5255';            // ITRF96 / TM 3° dilim 33 — Karabük
  /** Kullanıcı kendisi değiştirmedikçe her açılışta ve her dosyada aynı projeksiyon */
  function sabitCrs() { try { const k = localStorage.getItem('dm.crs'); if (S.CRS.some(c => c[0] === k)) return k; } catch (_) {} return VARSAYILAN_CRS; }
  window.HCMobil = M;

  /* ---------------------------------------------------------
     KURULUM
     --------------------------------------------------------- */
  function kur() {
    window.HCMobileStep('Koordinat sistemi');
    S.register(proj4);
    window.HCMobileStep('Çizim motoru');
    const tuval = $('tuval');
    M.project = new H.Project();
    M.project.layers.length = 0;
    M.viewport = new H.Viewport(tuval);
    M.renderer = new H.Renderer(M.viewport, H.Grid ? new H.Grid() : { draw() {} });
    if (window.HCTema) M.renderer.bgColor = window.HCTema.zemin();   // açık temada beyaz çizim alanı (js/mobil_tema.js)
    M.viewport.zoom = 1;
    // Yakınlaşma üst sınırı BİRİME göre (21.11.2026, kullanıcı: "APK'da yakınlaşma belli seviyeden ileri gitmiyor").
    // Masaüstü Viewport'un sınırı 50 000 piksel/birim — metrede 0,02 mm/piksel, sorun değil; ama coğrafi (EPSG:4326, KML /
    // GPX / GeoJSON) çizimde birim DERECE: 50 000 piksel/derece = 2,2 m/piksel'de duruyordu, ortofoto 30 cm hiç seçilmiyordu.
    // Derecede 1e8 piksel/derece ≈ 1,1 mm/piksel.
    Object.defineProperty(M.viewport, 'maxZoom', { configurable: true, get: () => (M.crs === 'EPSG:4326' ? 1e8 : 50000), set() {} });

    window.addEventListener('resize', () => { M.viewport.resize(); ciz(); });
    if (window.visualViewport) window.visualViewport.addEventListener('resize', () => { M.viewport.resize(); ciz(); });
    if (window.ResizeObserver) new ResizeObserver(() => { M.viewport.resize(); ciz(); }).observe($('tuval-kap'));     // üst çubuk boyu değişirse

    window.HCMobileStep('Dokunmatik düğmeler');
    dokunmaBagla(tuval);

    try{if(window.HCLocation||/Android/i.test(navigator.userAgent))document.documentElement.style.setProperty('--alt','2px');}catch(_){}
    $('d-ac').addEventListener('click', () => sayfa('s-proje', true));
    $('d-ac2').addEventListener('click', () => sayfa('s-proje', true));
    $('dosya').addEventListener('change', (e) => { if (e.target.files[0]) dosyaAc(e.target.files[0]); });
    $('d-kat').addEventListener('click', () => { katmanListesi(); sayfa('s-kat', true); });
    $('d-olc').addEventListener('click', () => M.arac.ac('olc'));
    $('d-ciz').addEventListener('click', () => M.arac.ac('ciz'));
    $('d-gps').addEventListener('click', () => sayfa('s-gps',true));
    $('d-arti').addEventListener('click', () => yakinlas(1.6));
    $('d-eksi').addEventListener('click', () => yakinlas(1 / 1.6));
    $('d-sigdir').addEventListener('click', sigdir);
    document.querySelectorAll('[data-kapat]').forEach(b =>
      b.addEventListener('click', () => sayfa(b.dataset.kapat, false)));
    window.HCMobileStep('Konum ve saha araçları');
    sahaBagla();
    window.HCMobileStep('CBS ve aplikasyon');
    M.parcel=window.HCParsel.mount(M,{panel:sayfa,layers:katmanListesi,message:s=>yaz(kac(s)),startGPS:gpsDegistir});
    M.basemap=window.HCAltlik.mount(M,{panel:sayfa});
    // 1.3.0: hat aplikasyonu, iz kaydı, saha envanteri; menü sayfası
    const arayuz={panel:sayfa,message:s=>yaz(kac(s)),startGPS:gpsDegistir,takipKapat:()=>{if(M.takip){takipAyarla(false);konumUst();}}};
    M.hat=window.HCHat.mount(M,arayuz);M.iz=window.HCIz.mount(M,arayuz);M.envanter=window.HCEnvanter.mount(M,arayuz);
    M.arac=window.DMAraclar.mount(M,arayuz);
    $('d-menu').addEventListener('click',()=>sayfa('s-menu',true));
    $('d-katmanlar').addEventListener('click',()=>{katmanListesi();sayfa('s-kat',true);});
    $('d-konum-ayar').addEventListener('click',()=>sayfa('s-gps',true));
    $('d-noktalar').addEventListener('click',pointList);
    const hesap=window.DMHesap.mount();
    $('d-dever').addEventListener('click',()=>{sayfa('s-dever',true);hesap.dever();});
    $('d-kayip').addEventListener('click',()=>{sayfa('s-kayip',true);hesap.kayip();});
    $('d-tema-menu').addEventListener('click',()=>{if(window.HCTema)window.HCTema.degistir();});
    // Alt menü: açık sayfasının sekmesine yeniden dokunmak sayfayı kapatır (telefonda tek dokunuşla geri)
    $('alt-menu').addEventListener('click',e=>{const b=e.target.closest('.sekme');if(!b)return;const s=SEKME_SAYFA[b.id];if(s&&$(s).classList.contains('acik')){e.stopImmediatePropagation();sayfa(s,false);}},true);
    $('crs-oneri-uygula').addEventListener('click',()=>{const k=$('crs-oneri').dataset.crs;$('crs-oneri').hidden=true;if(k){$('gps-crs').value=k;$('gps-crs').dispatchEvent(new Event('change'));yaz('Koordinat sistemi: '+kac(k));}});
    $('crs-oneri-sec').addEventListener('click',()=>{$('crs-oneri').hidden=true;sayfa('s-gps',true);});
    $('bilgi-apl').addEventListener('click',()=>{const s=M.bilgiSecim;if(!s)return;sayfa('s-bilgi',false);
      if(['line','polyline'].includes(s.f.type)||(s.f.type==='polygon'&&!M.parcel.target)){if(M.hat.sec(s.f))sayfa('s-aplikasyon',true);return;}
      if(M.parcel.target(s.f)){M.hat.mod('nokta');sayfa('s-aplikasyon',true);}else yaz('Bu obje aplikasyon hedefi olamaz');});
    $('bilgi-env').addEventListener('click',()=>{const s=M.bilgiSecim;if(!s)return;sayfa('s-bilgi',false);M.envanter.ac(s);});
    setInterval(()=>{konumUst();olcumPanel();konumTani();if(M.gps)ciz();},1000);
    olcumPanel();
    if(window.HCLocation){try{if(JSON.parse(HCLocation.snapshot()).active)gpsDegistir();}catch(_){}}

    $('durum').addEventListener('click', () => $('durum').classList.toggle('uzun'));
    // Açılış: projeksiyon (kalıcı) → Google altlık → saklı güzergahlar → telefon konumu
    M.crs=sabitCrs();$('gps-crs').value=M.crs;M.project.projectionCrs=M.crs;M.project.coordinateSystem=M.crs;
    let altlik='google-hybrid';try{const a=localStorage.getItem('dm.altlik');if(a&&a!=='none'&&window.HCAltlik.SOURCES[a])altlik=a;}catch(_){}
    M.basemap.set(altlik);
    $('altlik-sec').addEventListener('change',()=>{try{localStorage.setItem('dm.altlik',$('altlik-sec').value);}catch(_){}});
    try{localStorage.removeItem(EKSEN_ANAHTAR);}catch(_){}M.degisti=false;     // güzergahlar yalnız kullanıcı açınca / listeden 👁 ile yüklenince gelir
    
    yaz('Hazır — güzergah ya da çizim açın');
    ciz();
    M.ready=true;
    window.HCMobileStage='Hazır';
    ekranAcikTut();
    if((window.HCLocation||window.isSecureContext)&&M.tracker.id==null){M.merkezBekliyor=true;gpsDegistir();}
    M.gelenDosyaKontrol = gelenDosyaKontrol;
    gelenDosyaKontrol();                     // "Birlikte aç" ile başlatıldıysa dosya hazır olabilir
  }

  // Hangi sayfa hangi alt menü sekmesine ait (sekme vurgusu); menüden açılanlar "Menü"de
  const SEKME_SAYFA={'d-nokta':'s-nokta','d-iz':'s-iz','d-aplikasyon':'s-aplikasyon','d-envanter':'s-envanter','d-menu':'s-menu'};
  const SAYFA_SEKME={'s-nokta':'d-nokta','s-noktalar':'d-nokta','s-iz':'d-iz','s-aplikasyon':'d-aplikasyon','s-envanter':'d-envanter',
    's-menu':'d-menu','s-proje':'d-menu','s-kat':'d-menu','s-gps':'d-menu','s-altlik':'d-menu','s-cbs':'d-menu','s-dever':'d-menu','s-kayip':'d-menu'};
  function sayfa(id, ac) {
    if(ac&&M.parcel)M.parcel.cancelPick();
    if(ac&&M.arac&&M.kip==='dm')M.arac.kapat();
    if(ac&&(M.kip==='hat'||M.kip==='envanter')){M.kip='gez';$('hat-secim').hidden=true;$('env-secim').hidden=true;}
    if(ac){document.querySelectorAll('.sayfa.acik').forEach(el=>el.classList.remove('acik'));if(!$('crs-oneri').dataset.crs)$('crs-oneri').hidden=true;}
    $(id).classList.toggle('acik', !!ac);
    if(ac&&id==='s-nokta')olcumPanel();
    const acik=document.querySelector('.sayfa.acik'),sekme=acik?SAYFA_SEKME[acik.id]:null;
    document.querySelectorAll('#alt-menu .sekme').forEach(b=>{b.classList.toggle('etkin',b.id===sekme);if(b.id===sekme)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');});
  }
  /** uzun: hata gibi tek satıra sığmayan ileti birkaç satıra yayılır; ileti satırına dokununca tamamı açılır / kapanır. */
  function yaz(s, uzun) { const d = $('durum'); d.innerHTML = s; d.classList.toggle('uzun', !!uzun); }

  /* ---------------------------------------------------------
     ÇİZİM
     --------------------------------------------------------- */
  function ciz() {
    if (M.cizimIsteniyor) return;
    M.cizimIsteniyor = true;
    requestAnimationFrame(() => {
      M.cizimIsteniyor = false;
      const vp = M.viewport;
      M.renderer.render(M.project, {
        measurePoints: M.kip === 'olc' ? M.olcuNoktalari : null,
        wmsTiles: M.basemap ? M.basemap.tiles() : [],
        viewOptions: {}
      });
      if (M.kip === 'olc') olcuCiz();
      for (const d of eksenler()) window.DMEksen.ciz(vp.ctx, vp, d, window.HCTema ? window.HCTema.renk('#ffb020', '#a34f00') : '#ffb020');
      if (M.gps) gpsCiz();
      if (M.parcel) M.parcel.draw();
      if (M.hat) M.hat.draw();
      if (M.iz) M.iz.draw();
      if (M.arac) M.arac.ciz();
      const olc = Math.round(1000 / (vp.zoom || 1));
      $('olcek').textContent = '1:' + (olc > 0 ? olc.toLocaleString('tr-TR') : '—');
    });
  }

  /** Ölçü çizgileri ve mesafe yazıları — motorun üstüne elle çizilir. */
  function olcuCiz() {
    const ctx = M.viewport.ctx, vp = M.viewport, p = M.olcuNoktalari;
    if (!p.length) return;
    ctx.save();
    ctx.setTransform(vp.dpr, 0, 0, vp.dpr, 0, 0);
    const sari = window.HCTema ? window.HCTema.renk('#f0c040', '#b26b00') : '#f0c040';   // beyaz zeminde koyu kehribar
    ctx.strokeStyle = sari; ctx.lineWidth = 2; ctx.fillStyle = sari;
    ctx.beginPath();
    p.forEach((n, i) => { const s = vp.worldToScreen(n.x, n.y); if (i) ctx.lineTo(s.x, s.y); else ctx.moveTo(s.x, s.y); });
    if(M.alanOlc&&p.length>=3)ctx.closePath();
    ctx.stroke();
    for (const n of p) {
      const s = vp.worldToScreen(n.x, n.y);
      ctx.beginPath(); ctx.arc(s.x, s.y, 5, 0, 6.2832); ctx.fill();
    }
    ctx.font = '600 13px -apple-system, Segoe UI, Roboto, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
    for (let i = 1; i < p.length; i++) {
      const a = p[i - 1], b = p[i];
      const d = S.distance(a,b,M.crs);
      const s = vp.worldToScreen((a.x + b.x) / 2, (a.y + b.y) / 2);
      const t = d.toFixed(2) + (M.crs?' m':' birim');
      ctx.fillStyle = 'rgba(13,17,23,.8)';
      const w = ctx.measureText(t).width + 8;
      ctx.fillRect(s.x - w / 2, s.y - 17, w, 16);
      ctx.fillStyle = '#f0c040';                // yazı koyu kutunun içinde: iki temada da okunur
      ctx.fillText(t, s.x, s.y - 4);
    }
    ctx.restore();
  }

  function gpsCiz() {
    const ctx = M.viewport.ctx, vp = M.viewport;
    if (M.gps.x == null) return;
    const s = vp.worldToScreen(M.gps.x, M.gps.y);
    ctx.save();
    ctx.setTransform(vp.dpr, 0, 0, vp.dpr, 0, 0);
    if (M.gps.radius > 0) {                    // çizimin birimine çevrilmiş doğruluk
      const r = M.gps.radius * vp.zoom;
      if (r > 3 && r < 4000) {
        ctx.beginPath(); ctx.arc(s.x, s.y, r, 0, 6.2832);
        ctx.fillStyle = 'rgba(88,166,255,.14)'; ctx.fill();
        ctx.strokeStyle = 'rgba(88,166,255,.5)'; ctx.lineWidth = 1; ctx.stroke();
      }
    }
    ctx.beginPath(); ctx.arc(s.x, s.y, 8, 0, 6.2832);
    const fresh=G.fresh(M.gps);
    ctx.fillStyle = fresh?'#58a6ff':'#f0c040'; ctx.fill();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 2.5; ctx.stroke();
    const T=window.HCTema;ctx.font='bold 12px sans-serif';ctx.textAlign='left';ctx.fillStyle=fresh?(T?T.renk('#58a6ff','#0b5cad'):'#58a6ff'):(T?T.renk('#f0c040','#b26b00'):'#f0c040');
    ctx.fillText(fresh?'Konumum':'Son konum · güncel değil',s.x+13,s.y+20);
    ctx.restore();
  }

  /* ---------------------------------------------------------
     DOKUNMA — tek parmak kaydırır, iki parmak yakınlaştırır,
     kısa dokunuş sorgular / ölçü noktası koyar
     --------------------------------------------------------- */
  function dokunmaBagla(tuval) {
    const parmak = new Map();
    let sonUzaklik = 0, sonOrta = null, hareket = 0, basZaman = 0, cokParmak = false, arCizim = false, arZaman = null;
    const arTemizle = () => { if (arZaman) { clearTimeout(arZaman); arZaman = null; } };

    const yerel = (e) => {
      const r = tuval.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };

    tuval.addEventListener('pointerdown', (e) => {
      // Yakalama bazı tarayıcılarda/testlerde hata atabiliyor; dokunmayı düşürmesin.
      try { tuval.setPointerCapture(e.pointerId); } catch (h) { /* önemsiz */ }
      parmak.set(e.pointerId, yerel(e));
      if (parmak.size === 1) {
        hareket = 0; basZaman = Date.now(); cokParmak = false; arCizim = false; arTemizle();
        // Ölçü / çizim aracı: kısa dokunuş + sürükleme haritayı kaydırır; parmağı BASILI TUTUNCA büyüteç açılır ve çizim başlar
        if (M.arac && M.arac.etkin()) {
          const id = e.pointerId;
          arZaman = setTimeout(() => {
            arZaman = null;
            if (parmak.size !== 1 || cokParmak || hareket >= 10 || !parmak.has(id)) return;
            arCizim = true; try { if (navigator.vibrate) navigator.vibrate(18); } catch (_) { /* önemsiz */ }
            M.arac.basla(parmak.get(id));
          }, 380);
        }
      }
      if (parmak.size === 2) { hareket=100; cokParmak = true; arTemizle(); arCizim = false; if (M.arac) M.arac.iptal(); const g = ikili(parmak); sonUzaklik = g.uz; sonOrta = g.orta; }
    });

    tuval.addEventListener('pointermove', (e) => {
      if (!parmak.has(e.pointerId)) return;
      if (M.arac && M.arac.etkin() && parmak.size === 1 && arCizim) {
        const yer = yerel(e); parmak.set(e.pointerId, yer);
        if (!cokParmak) M.arac.hareket(yer);
        return;
      }
      const eski = parmak.get(e.pointerId);
      const yeni = yerel(e);
      parmak.set(e.pointerId, yeni);

      if (parmak.size === 1) {
        const dx = yeni.x - eski.x, dy = yeni.y - eski.y;
        hareket += Math.hypot(dx, dy);
        if (M.takip) { if (hareket < 14) return; takipAyarla(false); konumUst(); }     // sürükleme takibi bırakır, dokunma bırakmaz
        M.viewport.centerX -= dx / M.viewport.zoom;
        M.viewport.centerY += dy / M.viewport.zoom;
        ciz();
      } else if (parmak.size === 2) {
        const g = ikili(parmak);
        hareket += 10;
        if (sonUzaklik > 0 && g.uz > 0) {
          const k = g.uz / sonUzaklik;
          if (k > 0.2 && k < 5) M.viewport.zoomAt(g.orta.x, g.orta.y, k);
        }
        if (sonOrta) {                                  // iki parmakla kaydırma
          M.viewport.centerX -= (g.orta.x - sonOrta.x) / M.viewport.zoom;
          M.viewport.centerY += (g.orta.y - sonOrta.y) / M.viewport.zoom;
        }
        sonUzaklik = g.uz; sonOrta = g.orta;
        ciz();
      }
    });

    const birak = (e) => {
      if (!parmak.has(e.pointerId)) return;
      const yer = parmak.get(e.pointerId);
      parmak.delete(e.pointerId);
      if (M.arac && M.arac.etkin()) {
        arTemizle();
        if (arCizim) { arCizim = false; if (!cokParmak) M.arac.birak(yer); }
        else if (parmak.size === 0 && hareket < 12 && !cokParmak) yaz('Çizmek için parmağınızı <b>basılı tutun</b> (büyüteç açılır); haritayı kaydırmak için sürükleyin.');
        if (parmak.size < 2) { sonUzaklik = 0; sonOrta = null; }
        return;
      }
      if (parmak.size === 0 && hareket < 12 && Date.now() - basZaman < 600) dokunuldu(yer);
      if (parmak.size < 2) { sonUzaklik = 0; sonOrta = null; }
    };
    tuval.addEventListener('pointerup', birak);
    tuval.addEventListener('pointercancel', e => { arTemizle(); arCizim = false; if (M.arac) M.arac.iptal(); parmak.delete(e.pointerId); hareket=100; sonUzaklik=0; sonOrta=null; });
  }

  function ikili(parmak) {
    const [a, b] = [...parmak.values()];
    return { uz: Math.hypot(b.x - a.x, b.y - a.y), orta: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
  }

  function dokunuldu(yer) {
    if(M.kip==='parsel'){M.parcel.pickParcel(yer);return;}
    if(M.kip==='aplikasyon'){M.parcel.pick(yer);return;}
    if(M.kip==='hat'){M.hat.pick(yer);return;}
    if(M.kip==='envanter'){const s=enYakinObje(yer,f=>f.type!=='text');if(s)M.envanter.ac(s);else yaz('Yakında obje yok — yakınlaştırıp objenin üzerine dokunun');return;}
    const d = M.viewport.screenToWorld(yer.x, yer.y);
    if(M.kip==='nokta'){if(noktaEkle(d,'dokunma'))M.kip='gez';return;}
    if (M.kip === 'olc') {
      M.olcuNoktalari.push(d);
      olcuOzet();
      ciz();
      return;
    }
    const f = enYakinObje(yer);
    if (f) objeBilgisi(f);
    else yaz(`X <b>${d.x.toFixed(2)}</b>  Y <b>${d.y.toFixed(2)}</b>`);
  }

  /** Dokunulan noktaya en yakın görünür obje (parmak payı 26 px). */
  function enYakinObje(yer, suz) {
    let en = null, enUz = 26;
    for (const l of M.project.layers) {
      if (l.visible === false) continue;
      for (const f of l.features) {
        if (f.visible === false || (suz && !suz(f))) continue;
        let u;
        try { u = f.distanceToScreenPoint(yer, M.viewport); } catch (e) { continue; }
        if (u != null && u < enUz) { enUz = u; en = { f, l }; }
      }
    }
    return en;
  }

  /* ---------------------------------------------------------
     DOSYA AÇMA
     --------------------------------------------------------- */
  function dosyaAc(dosya,secenek) {
    const eklenen=/\.(xml|landxml|ktb)$/i.test(dosya.name||'')||!!(secenek&&secenek.ek);          // güzergah ve nokta eki açık çizime eklenir
    if(!eklenen&&M.degisti&&!window.confirm('Saklanmamış saha değişiklikleri var. Bu çizimi bırakıp dosyayı açmak istiyor musunuz?'))return;
    const serial=++openSerial,previous=M.project,snapshot=JSON.stringify(previous.toJSON());
    if(dosya.size>256*1024*1024){yaz('Dosya 256 MB sınırını aşıyor; masaüstünden daha küçük bir HCAD hazırlayın.');return;}
    const ad = dosya.name || 'dosya';
    let uzanti = (ad.includes('.') ? ad.split('.').pop() : '').toLowerCase();
    yaz(`${kac(ad)} açılıyor…`);
    const okuyucu = new FileReader();
    $('dosya').value='';
    return new Promise(resolve=>{
    okuyucu.onerror = () => {if(serial===openSerial)yaz('Dosya okunamadı');resolve(false);};
    okuyucu.onabort = () => resolve(false);
    okuyucu.onload = async () => {
      try {
        if(serial!==openSerial){resolve(false);return;}
        const tur=dosyaTuru(uzanti,new Uint8Array(okuyucu.result));
        if(tur==='landxml'){M.sonEksenAdlari=[];eksenYukle(metinCoz(okuyucu.result),ad);if(!(secenek&&secenek.sondan))guzEkle(ad,okuyucu.result,M.sonEksenAdlari);else guzZamanla(ad);guzListele();resolve(true);return;}
        if(tur==='ktb')throw new Error('KTB okuyucusu henüz eklenmedi: dosya yapısı için örnek bir KTB gerekiyor. Şimdilik güzergahı LandXML olarak dışa aktarın.');
        if(M.project!==previous||JSON.stringify(previous.toJSON())!==snapshot){
          if(!window.confirm('Dosya okunurken proje değişti. Yeni değişiklikleri bırakıp dosyayı açmak istiyor musunuz?')){resolve(false);return;}
        }
        let sonuc = null;
        // Dosya seçici / "Birlikte aç" adı uzantısız verebiliyor (ör. "msf:1000123"): tür içerikten de anlaşılır
        uzanti = dosyaTuru(uzanti, new Uint8Array(okuyucu.result));
        if (uzanti === 'dwg') {
          sonuc = await dwgOku(okuyucu.result);
          if(serial!==openSerial){resolve(false);return;}          // beklerken başka dosya açıldı
        } else if (uzanti === 'ncz') {
          const NCZ = H.NCZParser || window.NCZParser;
          if (!NCZ) throw new Error('NCZ okuyucusu yüklenmedi');
          sonuc = NCZ.parse(new Uint8Array(okuyucu.result));
          if(sonuc.iskelet){
            const bytes=new Uint8Array(okuyucu.result),parts=[];
            for(let i=0;i<bytes.length;i+=24576)parts.push(btoa(String.fromCharCode.apply(null,bytes.subarray(i,i+24576))));
            sonuc.nczArsiv={base64:parts.join(''),kimlik:H.generateId()};
          }
        } else if (uzanti === 'ncn') {
          const text=metinCoz(okuyucu.result);
          sonuc = H.NetcadPoints.import(text, { order: 'YX' });
          sonuc.atlanan=text.split(/\r?\n/).filter(s=>s.trim()&&!/^[#;*]/.test(s.trim())).length-sonuc.features.length;
          if (!sonuc.features.length) throw new Error('NCN dosyasında geçerli nokta bulunamadı. Satır düzeni: Nokta adı, Y (doğu), X (kuzey), Z (kot).');
        } else if (uzanti === 'dxf') {
          sonuc = H.DXFParser.parse(metinCoz(okuyucu.result));
        } else if (uzanti === 'kml') {
          sonuc = H.KML.import(metinCoz(okuyucu.result),{coordinateSystem:'EPSG:4326'});
          sonuc.projectionCrs='EPSG:4326';
        } else if (uzanti === 'hcad' || uzanti === 'json') {
          sonuc = hcadCoz(JSON.parse(metinCoz(okuyucu.result)));
        } else {
          throw new Error('Dosya türü anlaşılamadı' + (uzanti ? ' (.' + uzanti + ')' : '') + '. LandXML, NCN, NCZ, DWG, DXF, KML ve HCAD açılır');
        }
        // Nokta dosyası (NCN/CSV/TXT): açık projenin üstüne EK olarak biner (👁 ile gizlenir); proje olarak da açılabilir
        let ek=!!(secenek&&secenek.ek);
        if(!ek&&uzanti==='ncn'&&!(secenek&&secenek.sondan)&&nesneSayisi(M.project)>0&&!(secenek&&secenek.projeOlarak))
          ek=window.confirm('Nokta dosyasını açık projenin ÜSTÜNE eklemek ister misiniz?\n\nTamam: üstüne ekle (👁 ile gizlenir / gösterilir)\nİptal: ayrı proje olarak aç');
        if(ek){
          if(uzanti!=='ncn')throw new Error('Nokta dosyası olarak yalnız NCN / CSV / TXT (ad, Y, X, Z) eklenir.');
          const bosdu=nesneSayisi(M.project)===0,say=nokUygula(sonuc,ad);
          if(!(secenek&&secenek.sondan))nokEkle(ad,okuyucu.result,say);else nokZamanla(ad);
          nokListele();katmanListesi();if(bosdu)sigdir();ciz();yaz(kac(ad)+' eklendi — '+say+' nokta');
          resolve(true);return;
        }
        projeyeYukle(sonuc, ad);
        if(!(secenek&&secenek.sondan))sonEkle(ad,okuyucu.result);else sonZamanla(ad);
        sonListele();
        resolve(true);
      } catch (e) {
        yaz('<b>Açılamadı:</b> ' + kac(e && e.message || e), true);
        resolve(false);
      }
    };
    okuyucu.readAsArrayBuffer(dosya);      // metin de ikili okunup kod sayfasıyla çözülür
    });
  }

  /* ---------------------------------------------------------
     SON PROJELER (1.3): açılan dosyanın baytları telefonda saklanır; listeden tek dokunuşla açılır.
     Liste bilgisi localStorage 'dm.son', baytlar IndexedDB 'recent'. En çok 10 dosya / 300 MB; tek dosya en çok 120 MB.
     --------------------------------------------------------- */
  const SON_ANAHTAR='dm.son',SON_ADET=10,SON_TOPLAM=300*1024*1024,SON_TEK=120*1024*1024;
  function sonOku(){try{const v=JSON.parse(localStorage.getItem(SON_ANAHTAR)||'[]');return Array.isArray(v)?v.filter(x=>x&&x.ad):[];}catch(_){return [];}}
  function sonYaz(l){try{localStorage.setItem(SON_ANAHTAR,JSON.stringify(l));}catch(_){}}
  function sonZamanla(ad){const l=sonOku(),i=l.findIndex(x=>x.ad===ad);if(i<0)return;const [e]=l.splice(i,1);e.zaman=Date.now();l.unshift(e);sonYaz(l);}
  async function sonEkle(ad,buf){
    if(!buf||buf.byteLength>SON_TEK||!S.sonStore)return;
    try{
      await S.sonStore('put',ad,{ad,boy:buf.byteLength,zaman:Date.now(),veri:buf});
      let l=sonOku().filter(x=>x.ad!==ad);l.unshift({ad,boy:buf.byteLength,zaman:Date.now()});
      let toplam=0;const tut=[];
      for(const x of l){toplam+=x.boy||0;if(tut.length<SON_ADET&&(toplam<=SON_TOPLAM||!tut.length))tut.push(x);else S.sonStore('del',x.ad).catch(()=>{});}
      sonYaz(tut);sonListele();
    }catch(e){/* yer yok / kayıt kapalı: dosya yine açıldı, yalnız listeye eklenmedi */}
  }
  function boyYazi(b){return b>=1048576?(b/1048576).toFixed(1)+' MB':Math.max(1,Math.round(b/1024))+' KB';}
  function zamanYazi(t){const d=new Date(t),p=n=>String(n).padStart(2,'0'),bugun=new Date();
    return (d.toDateString()===bugun.toDateString()?'bugün':p(d.getDate())+'.'+p(d.getMonth()+1)+'.'+d.getFullYear())+' '+p(d.getHours())+':'+p(d.getMinutes());}
  /** açık projenin kendi katmanları (nokta eki ve güzergah katmanları hariç) */
  function anaKatmanlar(){return (M.project?M.project.layers:[]).filter(l=>!/^EKSEN_|^NOKTA_/.test(l.name)&&!l.features.some(f=>f.properties&&f.properties.ekDosya));}
  function anaGizli(){const k=anaKatmanlar();return k.length>0&&k.every(l=>l.visible===false);}
  function anaGoz(){const g=anaGizli();for(const l of anaKatmanlar())l.visible=g;katmanListesi();sonListele();ciz();yaz(kac(M.dosyaAdi||'Proje')+(g?' gösteriliyor':' gizlendi'));}
  function sonListele(){
    const l=sonOku(),kutu=$('son-liste');$('son-bolum').hidden=!l.length;
    kutu.innerHTML=l.map((x,i)=>'<div class="'+(x.ad===M.dosyaAdi?'guz-satir':'son-satir')+'">'+(x.ad===M.dosyaAdi?'<button class="guz-goz ana-goz'+(anaGizli()?' kapali':'')+'" aria-pressed="'+!anaGizli()+'" aria-label="Projeyi gizle / göster">'+(anaGizli()?'🚫':'👁')+'</button>':'')+'<button class="son-ac" data-i="'+i+'"><b>'+kac(x.ad)+'</b><small>'+boyYazi(x.boy||0)+' · '+zamanYazi(x.zaman||0)+'</small></button><button class="son-sil" data-i="'+i+'" aria-label="Listeden kaldır">✕</button></div>').join('');
  }
  async function sonAc(i){
    const x=sonOku()[i];if(!x)return;
    if(M.degisti&&!window.confirm('Saklanmamış saha değişiklikleri var. Bu çizimi bırakıp '+x.ad+' dosyasını açmak istiyor musunuz?'))return;
    yaz(kac(x.ad)+' açılıyor…');
    try{
      const k=await S.sonStore('get',x.ad);
      if(!k||!k.veri){const l=sonOku().filter(y=>y.ad!==x.ad);sonYaz(l);sonListele();yaz('<b>Açılamadı:</b> '+kac(x.ad)+' telefonda bulunamadı; listeden kaldırıldı. Dosyayı yeniden seçin.',true);return;}
      const ok=await dosyaAc(new File([k.veri],x.ad),{sondan:true});
      if(ok)sayfa('s-proje',false);
    }catch(e){yaz('<b>Açılamadı:</b> '+kac(e&&e.message||e),true);}
  }
  async function sonSil(i){
    const l=sonOku(),x=l[i];if(!x)return;l.splice(i,1);sonYaz(l);sonListele();
    try{await S.sonStore('del',x.ad);}catch(_){}
  }
  /* SON GÜZERGAHLAR (1.4): açılan LandXML dosyaları telefonda saklanır; 👁 ile güzergah gizlenir / gösterilir. */
  const GUZ_ANAHTAR='dm.sonGuz',GUZ_ADET=10;
  function guzOku(){try{const v=JSON.parse(localStorage.getItem(GUZ_ANAHTAR)||'[]');return Array.isArray(v)?v.filter(x=>x&&x.ad):[];}catch(_){return [];}}
  function guzYaz(l){try{localStorage.setItem(GUZ_ANAHTAR,JSON.stringify(l));}catch(_){}}
  function guzZamanla(ad){const l=guzOku(),i=l.findIndex(x=>x.ad===ad);if(i<0)return;const [e]=l.splice(i,1);e.zaman=Date.now();l.unshift(e);guzYaz(l);}
  async function guzEkle(ad,buf,eks){
    if(!buf||!S.sonStore||!(eks&&eks.length))return;
    try{
      await S.sonStore('put','guz:'+ad,{ad,boy:buf.byteLength,zaman:Date.now(),veri:buf});
      const l=guzOku().filter(x=>x.ad!==ad);l.unshift({ad,boy:buf.byteLength,zaman:Date.now(),eks});
      for(const x of l.slice(GUZ_ADET))S.sonStore('del','guz:'+x.ad).catch(()=>{});
      guzYaz(l.slice(0,GUZ_ADET));guzListele();
    }catch(_){/* yer yok: güzergah yine açıldı, yalnız listeye eklenmedi */}
  }
  function guzKatmanlar(x){return (x.eks||[]).map(a=>M.project.layers.find(l=>l.name===eksenKatmanAdi(a))).filter(Boolean);}
  function guzDurum(x){const k=guzKatmanlar(x);return {yuklu:k.length>0&&k.length===(x.eks||[]).length,gorunur:k.length>0&&k.every(l=>l.visible!==false),katmanlar:k};}
  function guzListele(){
    const l=guzOku(),kutu=$('guz-liste');$('guz-bolum').hidden=!l.length;
    kutu.innerHTML=l.map((x,i)=>{const d=guzDurum(x);
      return '<div class="guz-satir"><button class="guz-goz'+(d.gorunur?'':' kapali')+'" data-i="'+i+'" aria-pressed="'+d.gorunur+'" aria-label="'+(d.gorunur?'Güzergahı gizle':'Güzergahı göster')+'">'+(d.gorunur?'👁':'🚫')+'</button>'
        +'<button class="son-ac" data-i="'+i+'"><b>'+kac(x.ad)+'</b><small>'+kac((x.eks||[]).join(', '))+' · '+boyYazi(x.boy||0)+' · '+zamanYazi(x.zaman||0)+'</small></button>'
        +'<button class="son-sil" data-i="'+i+'" aria-label="Listeden kaldır">✕</button></div>';}).join('');
  }
  async function guzAc(i){
    const x=guzOku()[i];if(!x)return false;
    if(!M.crs||M.crs==='EPSG:4326'){yaz('Önce metre birimli koordinat sistemini seçin (Konum panelinden).');return false;}
    yaz(kac(x.ad)+' açılıyor…');
    try{
      const k=await S.sonStore('get','guz:'+x.ad);
      if(!k||!k.veri){guzYaz(guzOku().filter(y=>y.ad!==x.ad));guzListele();yaz('<b>Açılamadı:</b> '+kac(x.ad)+' telefonda bulunamadı; listeden kaldırıldı. Dosyayı yeniden seçin.',true);return false;}
      return await dosyaAc(new File([k.veri],x.ad),{sondan:true});
    }catch(e){yaz('<b>Açılamadı:</b> '+kac(e&&e.message||e),true);return false;}
  }
  /** 👁: yüklüyse gizler / gösterir; yüklü değilse (telefondan silinmişse) listeden yeniden yükler */
  async function guzGoz(i){
    const x=guzOku()[i];if(!x)return;
    const d=guzDurum(x);
    if(!d.yuklu){await guzAc(i);return;}
    const goster=!d.gorunur,gz=gizliOku().filter(n=>!d.katmanlar.some(l=>l.name===n));
    for(const l of d.katmanlar){l.visible=goster;if(!goster)gz.push(l.name);}
    gizliYaz(gz);katmanListesi();guzListele();M.hat.eksenYuklendi(false);ciz();
    yaz(kac(x.ad)+(goster?' gösteriliyor':' gizlendi'));
  }
  async function guzSil(i){
    const l=guzOku(),x=l[i];if(!x)return;
    for(const k of guzKatmanlar(x))M.project.removeLayer(k.id);          // ekrandan da kalkar
    l.splice(i,1);guzYaz(l);guzListele();katmanListesi();ciz();yaz(kac(x.ad)+' kaldırıldı');
    try{await S.sonStore('del','guz:'+x.ad);}catch(_){}
  }
  /* SON NOKTA DOSYALARI (1.6): NCN/CSV/TXT nokta dosyaları açık projenin üstüne eklenir, 👁 ile gizlenir / gösterilir. */
  const NOK_ANAHTAR='dm.sonNok',NOK_ADET=10;
  const nokKatmanAdi=(ad)=>'NOKTA_'+String(ad).replace(/\.[^.]+$/,'');
  function nokOku(){try{const v=JSON.parse(localStorage.getItem(NOK_ANAHTAR)||'[]');return Array.isArray(v)?v.filter(x=>x&&x.ad):[];}catch(_){return [];}}
  function nokYaz(l){try{localStorage.setItem(NOK_ANAHTAR,JSON.stringify(l));}catch(_){}}
  function nokZamanla(ad){const l=nokOku(),i=l.findIndex(x=>x.ad===ad);if(i<0)return;const [e]=l.splice(i,1);e.zaman=Date.now();l.unshift(e);nokYaz(l);}
  /** sonuc (ayrıştırıcı çıktısı) -> tek katman olarak açık projeye ekler; nokta sayısını döndürür */
  function nokUygula(sonuc,ad){
    const P=projeOlustur(sonuc,ad),adi=nokKatmanAdi(ad);
    const eski=M.project.layers.find(x=>x.name===adi);if(eski)M.project.removeLayer(eski.id);
    const l=M.project.addLayer(adi,{color:'#ffd400',pointSize:5});let say=0;
    for(const k of P.layers)for(const f of k.features){f.properties=f.properties||{};f.properties.ekDosya=ad;l.addFeature(f);say++;}
    return say;
  }
  async function nokEkle(ad,buf,say){
    if(!buf||!S.sonStore)return;
    try{
      await S.sonStore('put','nok:'+ad,{ad,boy:buf.byteLength,zaman:Date.now(),veri:buf});
      const l=nokOku().filter(x=>x.ad!==ad);l.unshift({ad,boy:buf.byteLength,zaman:Date.now(),say});
      for(const x of l.slice(NOK_ADET))S.sonStore('del','nok:'+x.ad).catch(()=>{});
      nokYaz(l.slice(0,NOK_ADET));nokListele();
    }catch(_){/* yer yok: dosya yine eklendi, yalnız listeye girmedi */}
  }
  function nokDurum(x){const l=M.project.layers.find(k=>k.name===nokKatmanAdi(x.ad)&&k.features.some(f=>f.properties&&f.properties.ekDosya===x.ad));return {yuklu:!!l,gorunur:!!l&&l.visible!==false,katman:l};}
  function nokListele(){
    const l=nokOku(),kutu=$('nok-liste');$('nok-bolum').hidden=!l.length;
    kutu.innerHTML=l.map((x,i)=>{const d=nokDurum(x);
      return '<div class="guz-satir"><button class="guz-goz'+(d.gorunur?'':' kapali')+'" data-i="'+i+'" aria-pressed="'+d.gorunur+'" aria-label="'+(d.gorunur?'Noktaları gizle':'Noktaları göster')+'">'+(d.gorunur?'👁':'🚫')+'</button>'
        +'<button class="son-ac" data-i="'+i+'"><b>'+kac(x.ad)+'</b><small>'+(x.say||0)+' nokta · '+boyYazi(x.boy||0)+' · '+zamanYazi(x.zaman||0)+'</small></button>'
        +'<button class="son-sil" data-i="'+i+'" aria-label="Listeden kaldır">✕</button></div>';}).join('');
  }
  async function nokAc(i){
    const x=nokOku()[i];if(!x)return false;
    yaz(kac(x.ad)+' ekleniyor…');
    try{
      const k=await S.sonStore('get','nok:'+x.ad);
      if(!k||!k.veri){nokYaz(nokOku().filter(y=>y.ad!==x.ad));nokListele();yaz('<b>Açılamadı:</b> '+kac(x.ad)+' telefonda bulunamadı; listeden kaldırıldı. Dosyayı yeniden seçin.',true);return false;}
      return await dosyaAc(new File([k.veri],x.ad),{ek:true,sondan:true});
    }catch(e){yaz('<b>Açılamadı:</b> '+kac(e&&e.message||e),true);return false;}
  }
  /** 👁: yüklüyse gizler / gösterir; yüklü değilse listeden yeniden yükler */
  async function nokGoz(i){
    const x=nokOku()[i];if(!x)return;
    const d=nokDurum(x);
    if(!d.yuklu){await nokAc(i);return;}
    d.katman.visible=!d.gorunur;katmanListesi();nokListele();ciz();
    yaz(kac(x.ad)+(d.katman.visible?' gösteriliyor':' gizlendi'));
  }
  async function nokSil(i){
    const l=nokOku(),x=l[i];if(!x)return;
    const d=nokDurum(x);if(d.yuklu)M.project.removeLayer(d.katman.id);   // ekrandan da kalkar
    l.splice(i,1);nokYaz(l);nokListele();katmanListesi();ciz();yaz(kac(x.ad)+' kaldırıldı');
    try{await S.sonStore('del','nok:'+x.ad);}catch(_){}
  }
  async function guzergahEkle(liste){
    let ok=0;
    for(const f of Array.from(liste||[])){if(await dosyaAc(f))ok++;}
    $('guzergah-dosya').value='';
    return ok;
  }

  /**
   * "BİRLİKTE AÇ" (26.11.2026, kullanıcı: "DWG dosyasını seçince 'bununla aç' kısmına bizim program gelmiyor"). Android
   * dosyayı uygulamanın geçici klasörüne kopyalar; sayfa onu HCAndroid köprüsünden parça parça (base64) alıp normal
   * Dosya Aç yolundan açar. Dosya yolu sayfaya geçmez; aynı dosya bir kez verilir.
   */
  let gelenSuruyor = false;
  async function gelenDosyaKontrol() {
    const A = window.HCAndroid;
    if (gelenSuruyor || !A || typeof A.gelenDosya !== 'function') return false;
    let bilgi = null;
    try { bilgi = JSON.parse(A.gelenDosya() || 'null'); } catch (e) { bilgi = null; }
    if (!bilgi || !bilgi.token) return false;
    gelenSuruyor = true;
    try {
      yaz(`${kac(bilgi.ad)} alınıyor…`);
      const parcalar = [];
      let ofs = 0;
      while (ofs < bilgi.boy) {
        const p = A.gelenParca(bilgi.token, ofs);
        if (!p) break;
        const ham = atob(p), u = new Uint8Array(ham.length);
        for (let i = 0; i < ham.length; i++) u[i] = ham.charCodeAt(i);
        parcalar.push(u); ofs += u.length;
        if (parcalar.length % 8 === 0) await new Promise(r => setTimeout(r, 0));
      }
      try { A.gelenBitti(bilgi.token); } catch (e) { /* geçici dosya yine silinir */ }
      if (ofs !== bilgi.boy) { yaz('<b>Açılamadı:</b> dosya uygulamaya aktarılamadı (' + ofs + ' / ' + bilgi.boy + ' bayt)', true); return false; }
      return await dosyaAc(new File(parcalar, bilgi.ad || 'dosya'));
    } finally { gelenSuruyor = false; }
  }

  /**
   * WASM UYGULAMADAN (26.11.2026, 1.4.2 telefonda: "Aborted(both async and sync fetching of the wasm failed)"). Android
   * sayfası WASM'ı fetch() ile okuyamadı; uygulama baytları HCAndroid köprüsünden parça parça verir, okuyucu wasmBinary
   * ile kurulur — ağ isteği yok. Bir kez alınır, sonraki DWG'lerde bellekten. Köprü yoksa (web sürümü) eskisi gibi fetch.
   */
  async function wasmHazirla() {
    const A = window.HCAndroid, ayar = window.HaritaCADLibreDwgAyar || (window.HaritaCADLibreDwgAyar = {});
    if (ayar.wasmBinary || !A || typeof A.dwgWasmBilgi !== 'function') return;
    let bilgi = null;
    try { bilgi = JSON.parse(A.dwgWasmBilgi() || '{}'); } catch (e) { bilgi = { hata: e.message }; }
    if (!bilgi || !(bilgi.boy > 0)) throw new Error('DWG okuyucusunun WASM dosyası uygulamadan okunamadı' + (bilgi && bilgi.hata ? ' (' + bilgi.hata + ')' : ''));
    const u = new Uint8Array(bilgi.boy);
    let ofs = 0, adim = 0;
    while (ofs < bilgi.boy) {
      const p = A.dwgWasmParca(ofs);
      if (!p) break;
      const ham = atob(p);
      for (let i = 0; i < ham.length; i++) u[ofs + i] = ham.charCodeAt(i);
      ofs += ham.length;
      if (++adim % 8 === 0) await new Promise(r => setTimeout(r, 0));
    }
    try { A.dwgWasmBirak(); } catch (e) { /* uygulama tarafı yine de serbest bırakır */ }
    if (ofs !== bilgi.boy) throw new Error('DWG okuyucusu uygulamadan aktarılamadı (' + ofs + ' / ' + bilgi.boy + ' bayt)');
    ayar.wasmBinary = u.buffer;
  }

  /**
   * DOSYA TÜRÜ (26.11.2026, kullanıcı: "APK'yı güncelledim ama DWG açılmadı"): telefondaki dosya seçici ve "Birlikte aç"
   * dosyayı çoğu zaman uzantısız bir adla veriyor; ileti "Bu sürümde … açılır" deyip DWG'yi reddediyordu. DWG imzası
   * (AC10xx) her durumda önce gelir; bilinen uzantı yoksa içerikten: JSON → HCAD, <kml → KML, 0/SECTION → DXF,
   * sayı satırları → NCN, ikili → NCZ (okuyucu kendisi doğrular).
   */
  function dosyaTuru(uzanti, b) {
    const imza = String.fromCharCode.apply(null, b.subarray(0, 6));
    if (/^AC1[0-9.][0-9.][0-9]$/.test(imza) || /^AC10\d\d$/.test(imza)) return 'dwg';
    const ilkKisim = new TextDecoder(b[0] === 255 && b[1] === 254 ? 'utf-16le' : 'latin1').decode(b.subarray(0, 8192));
    if (/<(?:[\w-]+:)?LandXML[\s>]/.test(ilkKisim)) return 'landxml';
    if (uzanti === 'ktb') return 'ktb';
    if (uzanti === 'xml' || uzanti === 'landxml') return 'landxml';
    if (['ncz', 'ncn', 'dxf', 'kml', 'hcad', 'json'].includes(uzanti)) return uzanti;
    if (uzanti === 'dwg') return 'dwg';                                   // imzasız .dwg: okuyucu anlaşılır hata verir
    const bas = new TextDecoder('latin1').decode(b.subarray(0, 4096)).replace(/^﻿/, '').trimStart();
    if (bas.startsWith('{')) return 'hcad';
    if (/<kml[\s>]/i.test(bas)) return 'kml';
    if (/^(0\s*\r?\n\s*SECTION|999\s*\r?\n)/i.test(bas)) return 'dxf';
    const ikili = /[\x00-\x08\x0E-\x1F]/.test(bas.slice(0, 512));
    if (ikili) return 'ncz';
    if (uzanti === 'txt' || uzanti === 'csv' || uzanti === 'asc' || /^\S+[\s,;]+-?\d+[.,]?\d*[\s,;]+-?\d+[.,]?\d*/m.test(bas)) return 'ncn';
    return uzanti;
  }

  /**
   * DWG (25.11.2026, kullanıcı: "Android uygulamasında DWG açılmıyordu, açılması lazım"). Masaüstündeki okuyucunun
   * aynısı (LibreDWG WASM + dwg_parser.js) sayfada çalışır; WASM (10 MB) yalnız bu anda yüklenir. Nesne veritabanı
   * NCZ ile aynı biçimde gelir (projeyeYukle); çözücü yalnız DXF'e çevirebildiyse DXF okuyucusuna verilir.
   */
  async function dwgOku(veri) {
    const D = H.DwgParser;
    if (!D || !window['libredwg-web']) throw new Error('DWG okuyucusu bu sürümde yüklenmedi — uygulamayı güncelleyin');
    if (location.protocol === 'file:') throw new Error('Tek dosya sürümünde DWG açılmaz (okuyucu dosyası yüklenemez) — HaritaCAD Saha uygulamasını kullanın');
    const b = new Uint8Array(veri), surum = D.detectVersion(b);
    if (!/^AC10\d\d$/.test(surum.code)) throw new Error('Bu dosya bir AutoCAD DWG dosyası değil ya da bozuk (imza: ' + surum.code + ')');
    yaz(`DWG çözümleniyor (${kac(surum.label)}, ${(b.length / 1048576).toFixed(1)} MB)… büyük dosyada birkaç saniye sürebilir`);
    await new Promise(r => setTimeout(r, 60));                 // ileti ekrana düşsün; çözüm sırasında sayfa bekler
    await wasmHazirla();
    let r;
    try { r = await D.readDwg(b); }
    catch (e) {
      const m = String(e && e.message || e);
      // Asıl neden "Ayrıntı" kısmındadır (26.11.2026: 1.4.1'de gizleniyordu, telefondaki bellek hatası görünmedi)
      const ayrinti = (/Ayrıntı: ([\s\S]*)$/.exec(m) || [, ''])[1].replace(/\s+/g, ' ').trim();
      if (/out of memory|Cannot allocate|allocation failed|RangeError/i.test(m))
        throw new Error('Telefonun belleği bu DWG için yetmedi — diğer uygulamaları kapatıp yeniden deneyin ya da DWG\'yi masaüstünde HCAD yapın (' + (ayrinti || m).slice(0, 160) + ')');
      if (/WebAssembly|wasm|fetch|Content Security|Failed to fetch/i.test(m) && !/Dosya sürümü/.test(m))
        throw new Error('DWG okuyucusu başlatılamadı (' + m.split('\n')[0].slice(0, 200) + ')');
      throw new Error(m.split('\n\n')[0] + (/Dosya sürümü: .*/.exec(m) ? ' · ' + /Dosya sürümü: .*/.exec(m)[0] : '')
        + (ayrinti ? ' · Ayrıntı: ' + ayrinti.slice(0, 260) : ''));
    }
    if (r.kind === 'dxf') return H.DXFParser.parse(r.dxf);
    return r.data;
  }

  /** Netcad/AutoCAD dosyaları çoğunlukla ANSI (windows-1254); UTF-8 değilse ona düşülür. */
  function metinCoz(arrayBuffer) {
    const b = new Uint8Array(arrayBuffer);
    try {
      const s = new TextDecoder('utf-8', { fatal: true }).decode(b);
      return s;
    } catch (e) {
      try { return new TextDecoder('windows-1254').decode(b); }
      catch (e2) { return new TextDecoder('windows-1252').decode(b); }
    }
  }

  function hcadCoz(json) {
    if(!json||!Array.isArray(json.layers)||json.layers.some(l=>!Array.isArray(l.features)))throw Error('Geçerli bir HaritaCAD projesi değil');
    return {project:H.Project.fromJSON(json)};
  }

  function projeyeYukle(sonuc, ad) {
    if(sonuc.project){projeGoster(sonuc.project,ad);return;}
    projeGoster(projeOlustur(sonuc,ad),ad);
  }
  /** Ayrıştırıcı çıktısından proje kurar (göstermez): nokta dosyası eki de bunu kullanır */
  function projeOlustur(sonuc, ad) {
    if(!sonuc||!Array.isArray(sonuc.features))throw Error('Çizim nesne listesi okunamadı');
    const P = new H.Project();
    P.layers.length = 0;
    const tablo = sonuc.layers || [];
    for (const nl of tablo) {
      if (P.layers.some(l => l.name === nl.name)) continue;
      const l = P.addLayer(nl.name, { color: nl.color, lineWidth: nl.lineWidth, lineStyle: nl.lineStyle, opacity:nl.opacity, pointSize:nl.pointSize });
      l.ayarlariYukle(nl.netcad||nl);
      if (nl.visible !== undefined) l.visible = nl.visible;
      if (nl.locked !== undefined) l.locked = nl.locked;
    }
    const renkler = ['#00e5ff', '#e040fb', '#3fb950', '#ffffff', '#e6edf3', '#58a6ff', '#f85149'];
    let ri = 0;
    let atlanan=sonuc.atlanan||0;
    const tabloda0 = tablo.some(l => l.name === '0');
    for (const ham of (sonuc.features || [])) {
      // Ayrıştırıcılar DÜZ NESNE döndürüyor; sınıfa sarılmazsa çizilir ama
      // dokunma/sorgu çalışmaz (distanceToScreenPoint yok).
      let f = null;
      try { f = H.Feature.nczden(ham); } catch (e) { f = null; }
      if (!f) {atlanan++;continue;}
      if(ham.name!=null)f.name=ham.name;
      if(sonuc.nczArsiv)f.properties.nczDosya=sonuc.nczArsiv.kimlik;
      const pl = f.properties && f.properties.layer;
      const ad2 = (pl && (pl !== '0' || tabloda0)) ? pl : (f.layer || ad.replace(/\.[^.]+$/, ''));
      let l = P.layers.find(x => x.name === ad2);
      if (!l) l = P.addLayer(ad2, { color: renkler[ri++ % renkler.length] });
      l.addFeature(f);
    }
    if (!P.layers.length) P.addLayer('0');
    P.activeLayerId=P.layers[0].id;
    P.projectionCrs=sonuc.projectionCrs||'';
    if(sonuc.coordinateSystem)P.coordinateSystem=sonuc.coordinateSystem;
    if(sonuc.nczArsiv){P.nczArsiv=sonuc.nczArsiv;P.nczKaynakKimlik=sonuc.nczArsiv.kimlik;P.nczNetcadDosyasi=true;}
    if(atlanan||sonuc.layerMappingUnknown)P.acilisUyarisi={yol:ad,sayi:atlanan,hata:sonuc.layerMappingUnknown?'NCZ tabaka eşlemesi kesin değil.':''};
    // Validate before replacing the active field project.
    H.Project.fromJSON(P.toJSON());
    return P;
  }

  /** Enlem / boylamlı çizimi (KML vb.) seçili projeksiyona çevirir */
  function cografidenCevir(P,hedef){
    const c=(x,y)=>proj4('EPSG:4326',hedef,[x,y]);
    for(const l of P.layers)for(const f of l.features){const g={...f.geometry};
      if(f.type==='point'||f.type==='text'){[g.x,g.y]=c(g.x,g.y);}
      else if(f.type==='line'){[g.x1,g.y1]=c(g.x1,g.y1);[g.x2,g.y2]=c(g.x2,g.y2);}
      else if(f.type==='polyline'||f.type==='polygon'){g.points=g.points.map(p=>{const [x,y]=c(p.x,p.y);return {...p,x,y};});}
      else {f.visible=false;continue;}
      f.geometry=g;}
  }
  function projeGoster(P,ad){
    openSerial++;
    P.name = ad;
    if(M.arac)M.arac.sifirla();
    const secili=sabitCrs(),dosyaCrs=S.explicitCrs(P),tahmin=crsTahmin(P);
    const cografi=secili!=='EPSG:4326'&&(dosyaCrs==='EPSG:4326'||(!dosyaCrs&&tahmin&&tahmin.kod==='EPSG:4326'));
    if(cografi)cografidenCevir(P,secili);
    // açık güzergahlar yeni dosyada da kalır
    for(const l of M.project.layers){const e=l.features.filter(f=>f.properties&&f.properties.dmEksen);
      if(!e.length||P.layers.some(x=>x.features.some(f=>f.properties?.dmEksen&&f.properties.dmEksen.ad===e[0].properties.dmEksen.ad)))continue;
      let h=P.layers.find(x=>x.name===l.name);if(!h){h=P.addLayer(l.name,{color:l.color,lineWidth:l.lineWidth});h.visible=l.visible!==false;}for(const f of e)h.addFeature(f);}
    // açık nokta dosyaları yeni projede de kalır (görünürlük durumuyla)
    for(const l of M.project.layers){const e=l.features.filter(f=>f.properties&&f.properties.ekDosya);if(!e.length)continue;
      const ek=e[0].properties.ekDosya;if(P.layers.some(x=>x.features.some(f=>f.properties&&f.properties.ekDosya===ek)))continue;
      const h=P.addLayer(l.name,{color:l.color,pointSize:l.pointSize});h.visible=l.visible!==false;for(const f of e)h.addFeature(f);}
    M.project = P;
    P.projectionCrs=secili;P.coordinateSystem=secili;
    if(M.parcel)M.parcel.reset();
    M.dosyaAdi = ad;
    M.crs = secili;
    $('gps-crs').value=M.crs;
    M.gps=null;M.degisti=false;M.sahaEklenen=[];M.kip='gez';
    $('nokta-z-mod').value='device';$('nokta-z-fark').value='0.000';$('nokta-z-elle').value='';$('apl-z-onay').checked=false;$('kayit-sonuc').textContent='';
    if(M.sonKonum&&M.tracker?.id!=null&&G.fresh({time:M.sonKonum.timestamp}))M.gps=S.projectPosition(M.sonKonum,M.crs,proj4);
    olcumPanel();
    takipAyarla(false);$('d-olc').classList.remove('etkin');$('olcu-arac').hidden=true;
    M.olcuNoktalari = [];

    $('bos').style.display = 'none';
    $('baslik').innerHTML = ad.replace(/&/g, '&amp;').replace(/</g, '&lt;') +
      `<small>${P.layers.length} katman · ${nesneSayisi(P)} obje</small>`;
    sigdir();
    katmanListesi();
    if(M.hat){M.hat.kapat();if(eksenler().length)setTimeout(()=>M.hat.eksenYuklendi(false),0);}if(M.envanter)M.envanter.sifirla();   // güzergah açıksa yeni projede de km/ofset paneli kalır
    yaz(`<b>${kac(ad)}</b> açıldı — ${nesneSayisi(P)} obje, ${P.layers.length} katman`);
    crsUyar(secili,cografi?'':dosyaCrs,cografi?null:tahmin);
    if(P.acilisUyarisi)yaz(`<b>Kısmi açılış:</b> ${kac(ad)} · ${P.acilisUyarisi.sayi||0} nesne/satır okunamadı. ${kac(P.acilisUyarisi.hata||'')} Asıl dosyayı koruyun; masaüstünde kontrol edin.`);
  }

  function nesneSayisi(P) { return P.layers.reduce((t, l) => t + l.features.length, 0); }

  /* Koordinat sistemi önerisi (1.3.0). NCZ / DXF / NCN çoğu zaman sistemi taşımaz; o zaman GPS çizimde görünmez ve
     nokta alınamaz. 1) Çizimdeki yazılar: "ITRF96 … D.O.M=33" → kendiliğinden seçilir ve bildirilir. 2) Koordinatlar
     Türkiye TM aralığındaysa son kullanılan sistem (yoksa ITRF96 dilim 33) ÖNERİLİR, onay istenir. 3) Enlem/boylam aralığı
     → WGS84 önerilir. */
  const DOM_ITRF={30:'EPSG:5254',33:'EPSG:5255',36:'EPSG:5256',39:'EPSG:5257',42:'EPSG:5258'},DOM_ED50={27:'EPSG:23035',33:'EPSG:23036'};
  function crsAdi(k){const c=S.CRS.find(x=>x[0]===k);return c?c[1]:k;}
  function crsTahmin(P){
    const yazi=[];for(const l of P.layers){for(const f of l.features){if(f.type==='text'&&f.geometry&&f.geometry.text){yazi.push(String(f.geometry.text));if(yazi.length>5000)break;}}if(yazi.length>5000)break;}
    const t=yazi.join('\n').toLocaleUpperCase('tr');
    const dom=/D\s*\.?\s*O\s*\.?\s*M\s*\.?\s*[=:]?\s*(27|30|33|36|39|42|45)\b/.exec(t)||/(?:DİLİM|DILIM)\s*[=:]?\s*(27|30|33|36|39|42|45)\b/.exec(t);
    const itrf=/ITRF\s*-?\s*96/.test(t),ed50=/ED\s*-?\s*50/.test(t);
    if(dom){const d=+dom[1],k=(ed50&&!itrf?DOM_ED50:DOM_ITRF)[d];if(k&&S.CRS.some(c=>c[0]===k))return {kod:k,kesin:itrf||ed50,neden:'çizimdeki "'+dom[0].replace(/\s+/g,' ')+'"'+(itrf?' · ITRF96':ed50?' · ED50':'')+' yazısından'};}
    let b=null;for(const l of P.layers)for(const f of l.features){let q;try{q=f.getBounds&&f.getBounds();}catch(_){q=null;}if(q&&[q.minX,q.minY,q.maxX,q.maxY].every(Number.isFinite))b=b?{minX:Math.min(b.minX,q.minX),minY:Math.min(b.minY,q.minY),maxX:Math.max(b.maxX,q.maxX),maxY:Math.max(b.maxY,q.maxY)}:q;}
    if(!b)return null;
    if(b.minX>100000&&b.maxX<900000&&b.minY>3900000&&b.maxY<4800000){let son='';try{son=localStorage.getItem('hc.saha.sonCrs')||'';}catch(_){}const k=S.CRS.some(c=>c[0]===son)&&/^EPSG:(52|230|326)/.test(son)?son:'EPSG:5255';
      return {kod:k,kesin:false,neden:'koordinatlar Türkiye TM (3° / 6°) aralığında; dilim çizimde yazmıyor'+(son===k?' — son kullandığınız sistem':' — bölge Karabük ise dilim 33')};}
    if(b.minX>=25&&b.maxX<=45&&b.minY>=35&&b.maxY<=43)return {kod:'EPSG:4326',kesin:false,neden:'koordinatlar enlem / boylam aralığında'};
    return null;
  }
  /* Seçili projeksiyon kendiliğinden DEĞİŞMEZ; dosya başka sistem bildiriyorsa yalnız uyarılır. */
  function crsUyar(secili,dosyaCrs,t){
    const kutu=$('crs-oneri');kutu.hidden=true;kutu.dataset.crs='';
    const baska=dosyaCrs&&dosyaCrs!==secili?dosyaCrs:(t&&t.kesin&&t.kod!==secili?t.kod:'');
    if(!baska)return;
    kutu.dataset.crs=baska;$('crs-oneri-uygula').textContent='Dosyanınkine geç';
    $('crs-oneri-metin').innerHTML='<b>Dosya farklı bir sistem bildiriyor:</b> '+kac(crsAdi(baska))+'<br><small>Seçili: '+kac(crsAdi(secili))+'. Seçiminiz korunuyor.</small>';
    kutu.hidden=false;
  }

  /* ---------------------------------------------------------
     GÜZERGAH (LandXML)
     --------------------------------------------------------- */
  const EKSEN_ANAHTAR='dm.eksenler';
  function eksenler(){const r=[];for(const l of M.project.layers)if(l.visible!==false)for(const f of l.features)if(f.visible!==false&&f.properties&&f.properties.dmEksen)r.push(f.properties.dmEksen);return r;}
  M.eksenler=eksenler;
  M.enYakinEksen=(q)=>{let en=null;for(const def of eksenler()){const r=window.DMEksen.istasyon(def,q);if(r&&(!en||r.uzaklik<en.r.uzaklik))en={def,r};}return en;};
  const eksenKatmanAdi=(ad)=>('EKSEN_'+ad).toLocaleUpperCase('tr-TR').slice(0,80);
  const GIZLI_ANAHTAR='dm.guzGizli';
  function gizliOku(){try{const v=JSON.parse(localStorage.getItem(GIZLI_ANAHTAR)||'[]');return Array.isArray(v)?v:[];}catch(_){return [];}}
  function gizliYaz(l){try{localStorage.setItem(GIZLI_ANAHTAR,JSON.stringify(l));}catch(_){}}
  function eksenKatmani(def){
    const adi=eksenKatmanAdi(def.ad);
    let l=M.project.layers.find(x=>x.name===adi);
    if(!l)l=M.project.addLayer(adi,{color:'#ff9f1a',lineWidth:2});
    l.features.length=0;l.visible=true;
    const f=new H.Feature('polyline',{points:window.DMEksen.koseler(def)},{layer:adi,name:def.ad,dmEksen:def});
    l.addFeature(f);return f;
  }
  function eksenSakla(){return true;}      // 1.5: açık güzergahlar artık kendiliğinden saklanıp geri yüklenmez; 'Son güzergahlar' listesi kullanılır
  M.eksenSakla=eksenSakla;
  function eksenGeriYukle(){
    try{const v=JSON.parse(localStorage.getItem(EKSEN_ANAHTAR)||'null');if(!v||!v.eksenler||!v.eksenler.length||v.crs!==M.crs)return;
      const gz=gizliOku();
      for(const def of v.eksenler){const f=eksenKatmani(def),l=M.project.layers.find(x=>x.features.includes(f));if(l&&gz.includes(l.name))l.visible=false;}$('bos').style.display='none';sigdir();setTimeout(()=>{sigdir();M.hat.eksenYuklendi(false);},0);}catch(_){}
  }
  function eksenYukle(metin,ad){
    const r=window.DMEksen.landxml(metin);
    if(!r.eksenler.length&&!r.noktalar.length)throw Error(r.uyari.join(' · ')||'Dosyada güzergah (Alignment) ya da nokta yok'+(r.yuzey?' — yalnız yüzey var':''));
    const ornek=r.eksenler.length?window.DMEksen.nokta(r.eksenler[0],0):r.noktalar[0];
    if(Math.abs(ornek.x)<=180&&Math.abs(ornek.y)<=90)throw Error('Dosyadaki koordinatlar enlem / boylam. Güzergahı projeksiyon koordinatlarıyla (TM) dışa aktarın.');
    if(M.crs==='EPSG:4326')throw Error('LandXML için metre birimli bir projeksiyon seçin (Konum panelinden).');
    if(M.arac)M.arac.kapat();
    const eklenen=r.eksenler.map(eksenKatmani);
    M.sonEksenAdlari=r.eksenler.map(d=>d.ad);
    gizliYaz(gizliOku().filter(n=>!M.sonEksenAdlari.some(a=>eksenKatmanAdi(a)===n)));
    if(r.noktalar.length){let l=M.project.layers.find(x=>x.name==='LANDXML_NOKTA');if(!l)l=M.project.addLayer('LANDXML_NOKTA',{color:'#58a6ff',pointSize:5});l.features.length=0;
      for(const p of r.noktalar)l.addFeature(new H.Feature('point',{x:p.x,y:p.y,z:p.z||0},{layer:l.name,name:p.ad,code:p.kod}));}
    const saklandi=eksenSakla();M.degisti=true;$('bos').style.display='none';katmanListesi();
    let b=null;for(const f of eklenen){const q=f.getBounds();b=b?{minX:Math.min(b.minX,q.minX),minY:Math.min(b.minY,q.minY),maxX:Math.max(b.maxX,q.maxX),maxY:Math.max(b.maxY,q.maxY)}:q;}
    sayfa('s-proje',false);takipAyarla(false);M.merkezBekliyor=false;
    if(b)M.viewport.fitToBounds(b,50);else sigdir();
    if(eklenen.length&&!M.dosyaAdi)$('baslik').innerHTML='DYCAD<small>'+kac(r.eksenler.map(d=>d.ad).join(', '))+'</small>';
    const uyari=r.uyari.concat(...r.eksenler.map(d=>d.uyari.map(u=>d.ad+': '+u)));
    if(ornek.x<250000||ornek.x>750000)uyari.unshift('Sağa değerler TM aralığı dışında; projeksiyon / dilimi kontrol edin');
    if(!saklandi)uyari.push('Güzergah telefonda saklanamadı (çok büyük); uygulama kapanınca yeniden açın');
    const ozet=r.eksenler.map(d=>d.ad+' · '+window.DMEksen.kmYaz(window.DMEksen.kmDegeri(d,d.bas))+' → '+window.DMEksen.kmYaz(window.DMEksen.kmDegeri(d,d.bas+window.DMEksen.toplamBoy(d)))).join(' | ');
    yaz(kac(ad)+' açıldı — '+(r.eksenler.length?kac(ozet):'')+(r.noktalar.length?' · '+r.noktalar.length+' nokta':'')+(uyari.length?'<br><b>Uyarı:</b> '+kac(uyari.slice(0,6).join(' · ')):''),uyari.length>0);
    if(eklenen.length)M.hat.eksenYuklendi(true);
    ciz();
  }
  M.eksenYukle=eksenYukle;
  M.crsTahmin=crsTahmin;

  /* ---------------------------------------------------------
     GÖRÜNÜM
     --------------------------------------------------------- */
  function yakinlas(k) {
    M.viewport.zoomAt(M.viewport.width / 2, M.viewport.height / 2, k);
    ciz();
  }

  /**
   * YOĞUN BÖLGE (25.11.2026): DWG'lerde başlangıç noktasında (0,0) ya da çok uzakta tek tük nesne olabiliyor; tam
   * kapsama sığdırınca asıl çizim ekranda nokta kadar kalıyordu (gerçek dosyalarda 1:6.700.000 ve 1:20.000.000; birinde
   * nesnelerin %17'si milyonlarca metre uzakta). Ortanca merkezden nesnelerin YARISINI içine alan yarıçapın 20 katından
   * uzaktakiler hesaba katılmaz; kalanların kapsamı tam kapsamdan çok küçükse o bölge (+%5) gösterilir.
   */
  function yogunKapsam(P, b) {
    const ms = [];
    for (const l of P.layers) {
      if (!l.visible) continue;
      for (const f of l.features) {
        if (f.visible === false || (f.properties && f.properties.sonsuz)) continue;
        const k = f.getBounds && f.getBounds();
        if (!k || !isFinite(k.minX) || !isFinite(k.maxY)) continue;
        ms.push(k);
      }
    }
    if (ms.length < 20) return b;
    const ortanca = (d) => { const s = d.slice().sort((p, q) => p - q); return s[Math.floor(s.length / 2)]; };
    const mx = ortanca(ms.map(k => (k.minX + k.maxX) / 2)), my = ortanca(ms.map(k => (k.minY + k.maxY) / 2));
    const uz = ms.map(k => Math.max(Math.abs((k.minX + k.maxX) / 2 - mx), Math.abs((k.minY + k.maxY) / 2 - my)));
    const R = Math.max(ortanca(uz), 1) * 20;
    const y = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
    ms.forEach((k, i) => { if (uz[i] > R) return;
      if (k.minX < y.minX) y.minX = k.minX; if (k.minY < y.minY) y.minY = k.minY; if (k.maxX > y.maxX) y.maxX = k.maxX; if (k.maxY > y.maxY) y.maxY = k.maxY; });
    if (!isFinite(y.minX)) return b;
    const w = Math.max(y.maxX - y.minX, 1e-6), h = Math.max(y.maxY - y.minY, 1e-6);
    if ((b.maxX - b.minX) * (b.maxY - b.minY) < 50 * w * h) return b;            // aykırı yok: tam kapsam
    return { minX: y.minX - w * 0.05, maxX: y.maxX + w * 0.05, minY: y.minY - h * 0.05, maxY: y.maxY + h * 0.05 };
  }

  function sigdir() {
    const tam = M.project.getBounds && M.project.getBounds();
    const b = tam && isFinite(tam.minX) ? yogunKapsam(M.project, tam) : tam;
    if (b && isFinite(b.minX)) {
      const pad=M.crs==='EPSG:4326'?0.0001:10;
      if(b.maxX===b.minX){b.minX-=pad;b.maxX+=pad;}if(b.maxY===b.minY){b.minY-=pad;b.maxY+=pad;}
      M.viewport.fitToBounds(b, 40);
    }
    ciz();
  }

  /* ---------------------------------------------------------
     KATMANLAR
     --------------------------------------------------------- */
  function katmanListesi() {
    const kap = $('kat-liste');
    const L = M.project.layers;
    $('kat-ozet').textContent = L.length + ' katman';
    if (!L.length) { kap.innerHTML = '<div class="bos-not">Katman yok — önce çizim açın.</div>'; return; }
    kap.innerHTML = L.map((l, i) => `
      <div class="kat" data-i="${i}">
        <span class="renk" style="background:${/^#[0-9a-f]{3,8}$/i.test(l.color)?l.color:'#888'}"></span>
        <span class="ad">${(l.name || '').replace(/&/g, '&amp;').replace(/</g, '&lt;')}</span>
        <span class="say">${l.features.length}</span>
        <button class="goz ${l.visible === false ? '' : 'acik'}">${l.visible === false ? '✕' : '👁'}</button>
      </div>`).join('');
    kap.querySelectorAll('.kat').forEach(satir => {
      satir.querySelector('.goz').addEventListener('click', () => {
        const l = L[+satir.dataset.i];
        l.visible = l.visible === false;
        M.degisti=true;
        const g = satir.querySelector('.goz');
        g.classList.toggle('acik', l.visible !== false);
        g.textContent = l.visible === false ? '✕' : '👁';
        ciz();
      });
    });
  }

  /* ---------------------------------------------------------
     OBJE BİLGİSİ
     --------------------------------------------------------- */
  // Obje Bilgisi (1.3.0): Türkçe tür adı; teknik iç alanlar (ncz*, imza, sembol…) gösterilmez; bilinen alanlar Türkçe
  const TUR_AD={point:'Nokta',line:'Çizgi',polyline:'Çoklu doğru',polygon:'Alan',rectangle:'Dikdörtgen',circle:'Daire',arc:'Yay',text:'Yazı',image:'Resim',hatch:'Tarama',dimension:'Ölçü'};
  const ALAN_AD={code:'Kod',sahaNotu:'Saha notu',dogrulukMetre:'Yatay doğruluk (m)',konumKaynagi:'Konum kaynağı',kayitZamani:'Kayıt zamanı',zReferansi:'Z referansı',
    hatKmMetin:'Hat km',hatSapma:'Eksenden sapma (m)',hatAdi:'Hat',tasarimTaban:'Tasarım taban kotu',kaziFarki:'Kazı farkı (m)',izBaslangic:'İz başlangıcı',izBitis:'İz bitişi',
    noktaSayisi:'Nokta sayısı',uzunlukMetre:'Uzunluk (m)',ortalamaDogrulukMetre:'Ortalama doğruluk (m)',cbsTablo:'CBS katmanı',cbsId:'CBS kayıt no',ada:'Ada',parsel:'Parsel',
    mahalle:'Mahalle',ilce:'İlçe',tesisTuru:'Tesis',suKotu:'Su kotu',isale:'İsale',malzeme:'Malzeme',cap:'Çap',durum:'Durum',aciklama:'Açıklama',ad:'Ad'};
  const IC_ALAN=/^(ncz|sembol|cbs(?!Tablo$|Id$)|saha(Crs|Olcumu|Izi|Parsel)$|layer$|name$|text$|source$|visible$|selected$|.*Imza$|z(Modu|Duzeltmesi)$|konum(Zamani|Saglayici)$|paylasilanKonum$|telefonYuksekligi$|hamDuseyDogruluk$|mslYukseklik$|dogrulukSiniri$|yukseklikDogrulugu$|enlem$|boylam$|iz(Araligi|DogrulukSiniri)$|zDegerli$|enKotuDogrulukMetre$|kotKaynagi$|etiket$|grid$|atiksu|isaleHat$|localCBS|bilgi|hatKm$|rotation$|parca$|halka$|z$)/;
  function objeBilgisi(secim) {
    const f = secim.f, g = f.geometry || {}, o = f.properties || {};
    M.bilgiSecim = secim;
    const satir = (k, d) => `<div class="satir"><div class="k">${kac(k)}</div><div class="d">${kac(d)}</div></div>`;
    let h = satir('Tür', TUR_AD[f.type] || f.type) + satir('Katman', secim.l.name);
    if (o.name || f.name) h += satir('Ad', o.name || f.name);
    if (g.text) h += satir('Yazı', String(g.text));
    const uz = uzunluk(f);
    const unit=M.crs?'m':'birim';
    if (uz != null) h += satir(f.type==='polygon'?'Çevre':'Uzunluk', uz.toFixed(2) + ' '+unit);
    const al = alan(f);
    if (al != null) h += satir('Alan', al.toFixed(2) + ' '+unit+'²');
    const kose=noktalar(f);if(kose.length>2)h+=satir('Köşe sayısı',String(kose.length));
    if (f.type === 'point' || f.type === 'text') h += satir('Koordinat', `Y ${(+g.x).toFixed(3)}  X ${(+g.y).toFixed(3)}` + (Number.isFinite(g.z) && f.type==='point' ? `  Z ${(+g.z).toFixed(3)}` : ''));
    if (g.radius != null) h += satir('Yarıçap', (+g.radius).toFixed(2) + (M.crs==='EPSG:4326'?' °':' '+unit));
    if (o.boru && typeof o.boru === 'object') h += satir('Boru', ['Ø'+(o.boru.cap ?? '?'), o.boru.malzeme, o.boru.pn].filter(Boolean).join(' · '));
    for (const [k, v] of Object.entries(o)) {
      if (v == null || v === '' || typeof v === 'object' || IC_ALAN.test(k)) continue;
      h += satir(ALAN_AD[k] || k, typeof v === 'number' && !Number.isInteger(v) ? (+v.toFixed(3)).toString() : String(v));
    }
    const kart=M.envanter&&(M.project.cbsLocal?.cards||{})[M.envanter.anahtar(f)];
    if(kart)h+=satir('Envanter',[kart.status,kart.material,(kart.photos||[]).length?(kart.photos.length+' fotoğraf'):''].filter(Boolean).join(' · ')||'kart var');
    $('bilgi-govde').innerHTML = h;
    $('bilgi-apl').hidden = f.type === 'text';$('bilgi-env').hidden = f.type === 'text';$('bilgi-env').parentElement.parentElement.hidden = f.type === 'text';
    $('bilgi-apl').textContent = ['line','polyline'].includes(f.type) ? 'Hat aplikasyonu' : 'Aplikasyon';
    $('bilgi-env').textContent = kart ? 'Envanter kartı ✓' : 'Envanter kartı';
    sayfa('s-bilgi', true);
  }

  function uzunluk(f) {
    const p = noktalar(f);
    if (p.length < 2) return null;
    const kapali = f.type === 'polygon';
    const dizi = kapali ? p.concat([p[0]]) : p;
    let t = 0;
    for (let i = 1; i < dizi.length; i++) t += S.distance(dizi[i-1],dizi[i],M.crs);
    return t;
  }

  function alan(f) {
    if (f.type !== 'polygon') return null;
    const p = noktalar(f);
    if (p.length < 3) return null;
    return S.area(p,M.crs);
  }

  function noktalar(f) {
    const g = f.geometry || {};
    if (f.type === 'line') return [{ x: g.x1, y: g.y1 }, { x: g.x2, y: g.y2 }];
    if (f.type === 'polyline' || f.type === 'polygon') return (g.points || []).slice();
    return [];
  }

  /* ---------------------------------------------------------
     ÖLÇÜ
     --------------------------------------------------------- */
  function olcuDegistir() {
    if(M.parcel)M.parcel.cancelPick();
    M.kip = M.kip === 'olc' ? 'gez' : 'olc';
    M.olcuNoktalari = [];
    $('d-olc').classList.toggle('etkin', M.kip === 'olc');
    $('olcu-arac').hidden=M.kip!=='olc';
    $('gps-rozet').hidden=M.kip==='olc'||!M.gps;
    yaz(M.kip === 'olc'
      ? 'Ölçü: noktalara dokunun · düğmeye yine basınca kapanır'
      : 'Ölçü kapandı');
    ciz();
  }

  function olcuOzet() {
    const p = M.olcuNoktalari;
    if (p.length < 2) { yaz(p.length?'Ölçü: ilk nokta kondu, sıradakine dokunun':'Ölçü: başlangıç noktasına dokunun'); return; }
    let t = 0;
    for (let i = 1; i < p.length; i++) t += S.distance(p[i-1],p[i],M.crs);
    const son = S.distance(p[p.length-2],p[p.length-1],M.crs),unit=M.crs?'m':'birim';
    yaz(M.alanOlc&&p.length>=3?`Alan: <b>${S.area(p,M.crs).toFixed(2)} ${unit}²</b>`:`Son: <b>${son.toFixed(2)} ${unit}</b> · Toplam: <b>${t.toFixed(2)} ${unit}</b> (${p.length} nokta)`);
  }

  /* ---------------------------------------------------------
     GPS — WGS84'ten çizimin koordinat sistemine
     --------------------------------------------------------- */
  function projeCrs() {
    return M.crs;
  }

  function gpsDegistir(force=false) {
    if(!window.isSecureContext){gpsMesaj('Konum için uygulamayı HTTPS adresinden açın. Dosyadan açma bu telefonda desteklenmeyebilir.');return;}
    if(!projeCrs()&&!nesneSayisi(M.project)){
      M.crs='EPSG:4326';M.project.projectionCrs=M.crs;M.project.coordinateSystem=M.crs;$('gps-crs').value=M.crs;
    }
    if(M.tracker.id!=null&&force!==true)return;
    try{M.merkezBekliyor=true;M.suzgec.sifirla();M.tracker.start();$('d-gps').classList.add('etkin');gpsMesaj('GNSS konumu bekleniyor… İnternet olmadan da uydu konumu alınabilir.');}
    catch(e){gpsMesaj(e.message);}
  }

  /** Konuma git (konum düğmesine uzun basış yerine: konum varsa ortala). */
  M.konumaGit = function () {
    if(!M.crs&&!nesneSayisi(M.project))gpsDegistir();
    if (!M.crs){sayfa('s-gps',true);gpsMesaj('Çizimin koordinat sistemini seçin. Yerel mimari çizimlerde GPS doğrudan yerleştirilemez.');return false;}
    if (!M.gps || M.gps.x == null || !G.fresh(M.gps)){M.merkezBekliyor=true;gpsDegistir();return false;}
    M.viewport.centerX = M.gps.x; M.viewport.centerY = M.gps.y;
    const yakin=M.crs==='EPSG:4326'?100000:1;if(M.viewport.zoom<yakin*0.5)M.viewport.zoom=yakin*3;     // kullanıcının yakınlığı korunur
    $('bos').style.display='none';
    ciz();
    return true;
  };

  function gpsMesaj(text){$('gps-bilgi').textContent=text;yaz(kac(text));}
  function takipAyarla(value){M.takip=value;$('d-konumagit').classList.toggle('takipte',!!value);$('d-konumagit').setAttribute('aria-pressed',String(!!value));$('gps-takip').textContent='Beni takip et: '+(value?'açık':'kapalı');$('gps-takip').setAttribute('aria-pressed',String(value));}
  function gpsDurdur(){M.tracker.stop();M.merkezBekliyor=false;M.gps=null;takipAyarla(false);$('d-gps').classList.remove('etkin');$('gps-rozet').hidden=true;gpsMesaj('Konum kapalı');konumUst();ciz();}
  /** Üstteki konum çubuğuna dokunma: konumu haritada takip et / bırak */
  function takipDegistir(){
    if(M.takip){takipAyarla(false);konumUst();yaz('Takip kapalı — tekrar dokunarak açın');return;}
    takipAyarla(true);
    if(M.tracker.id==null)gpsDegistir();
    if(M.gps&&G.fresh(M.gps))M.konumaGit();else{M.merkezBekliyor=true;yaz('Takip açık — konum bekleniyor');}
    konumUst();
  }
  let ekranKilidi=null;
  async function ekranAcikTut(){
    const istek=$('gps-ekran').checked;
    try{if(window.HCLocation){HCLocation.keepScreen(istek);return;}
      if(istek&&navigator.wakeLock&&!document.hidden)ekranKilidi=await navigator.wakeLock.request('screen');
      else if(!istek&&ekranKilidi){await ekranKilidi.release();ekranKilidi=null;}}catch(_){}
  }
  const agKonumu=g=>g?.provider==='network';
  function sourceName(g){return agKonumu(g)?'AĞ KONUMU (yaklaşık)':g?.provider==='gps'?'Telefon GPS':'Telefon konumu';}
  /** Konum neden gelmiyor / neden yaklaşık: Android'in bildirdiği durumdan kısa açıklama */
  function bekleNedeni(){
    if(!window.HCLocation)return M.konumHata||'';
    try{
      const s=JSON.parse(HCLocation.snapshot()),d=s.diagnostics;
      if(s.position&&s.position.shared)return 'Sahte (mock) konum açık: konum paylaşan diğer uygulamayı kapatın';
      if(d){
        if(d.finePermission===false)return 'Hassas konum izni kapalı: Ayarlar > Uygulamalar > DYCAD > İzinler > Konum';
        const P=(d.providers||[]).filter(p=>p.provider!=='passive');
        if(P.length&&!P.some(p=>p.enabled))return 'Telefonun Konum ayarı kapalı — hızlı ayarlardan açın';
        if(s.active&&Number.isFinite(d.satellites))return 'Uydu: '+d.satellites+' görünüyor · '+d.usedSatellites+' kullanılıyor (açık alana çıkın)';
      }
      if(s.starting)return 'Konum başlatılıyor… İzin sorulursa izin verin';
      return s.message||M.konumHata||'';
    }catch(_){return M.konumHata||'';}
  }
  function zOptions(){return {mode:$('nokta-z-mod').value,manual:$('nokta-z-elle').value,offset:$('nokta-z-fark').value,limit:$('nokta-limit').value,source:$('gps-kaynak').value};}
  function gpsGeldi(position){
    try{
      const s=M.suzgec.isle(position);
      if(s.atla)return;
      if(s.red){M.konumHata=s.red;$('gps-bilgi').textContent=s.red;yaz(kac(s.red));konumUst();return;}
      M.konumHata='';
      position=s.position;M.konumAdet=s.adet;
      M.sonKonum=position;M.gps=S.projectPosition(position,projeCrs(),proj4);const g=M.gps;
      $('gps-bilgi').textContent=sourceName(g)+' · '+g.provider+'\nYatay ± '+G.precision(g.dog)+' · Düşey ± '+G.precision(g.altitudeAccuracy)+'\n'+g.lat.toFixed(8)+', '+g.lon.toFixed(8)+'\nHam Z: '+(Number.isFinite(g.altitude)?g.altitude.toFixed(3)+' m':'paylaşılmıyor')+'\nSaat: '+new Date(g.time).toLocaleTimeString('tr-TR')+(g.x==null?'\nÇizimde göstermek için koordinat sistemi seçin.':'\n'+M.crs+' · Y/Doğu '+g.x.toFixed(3)+' · X/Kuzey '+g.y.toFixed(3));
      $('gps-rozet').textContent='± '+G.precision(g.dog);$('gps-rozet').hidden=M.kip==='olc';
      if((M.takip||M.merkezBekliyor)&&g.x!=null&&G.fresh(g)){M.merkezBekliyor=false;M.konumaGit();}konumUst();olcumPanel();if(M.parcel)M.parcel.update();
      if(M.iz&&!agKonumu(g))M.iz.konum(g);if(M.hat){M.hat.otomatik();M.hat.update();}if(M.arac)M.arac.gpsDegisti();ciz();
    }catch(e){M.gps=null;gpsMesaj(e.message);}
  }
  function konumTani(){
    if(!$('gps-tani').open)return;
    try{$('gps-tani-bilgi').textContent=window.HCLocation?G.diagnostics(JSON.parse(HCLocation.snapshot())):'Kaynak tanısı Android APK içinde kullanılabilir.';}catch(_){$('gps-tani-bilgi').textContent='Kaynak bilgisi okunamadı.';}
  }
  function konumUst(){
    /* kısa gösterim: uydu yoksa yalnız "Uydu bekleniyor" */
    const g=M.gps,bar=$('konum-ust'),fresh=G.fresh(g);
    const bas=M.takip?'◉ TAKİP · ':'◎ ';
    let ok=true,t;
    const neden=()=>{const n=bekleNedeni();return n&&n!=='Konum durduruldu'&&!/^Uydu:/.test(n)?'\n'+n:'';};   // yalnız işe yarar neden (izin, ayar, mock) eklenir
    if(!g){ok=false;t=bas+(M.tracker?.id!=null?'Uydu bekleniyor':'Konum kapalı — açmak için dokunun')+(M.tracker?.id!=null?neden():(M.konumHata?'\n'+M.konumHata:''));}
    else if(agKonumu(g)||!fresh){ok=false;t=bas+'Uydu bekleniyor'+neden();}
    else{
      t=bas+sourceName(g)+' · ± '+G.precision(g.dog)+(M.konumAdet>1?' · '+M.konumAdet+' ölçü ort.':'')
        +(Number.isFinite(g.x)?'\nY '+g.x.toFixed(2)+'  X '+g.y.toFixed(2)+(Number.isFinite(g.altitude)?'  Z '+g.altitude.toFixed(1):''):'');
      if(!window.HCLocation&&Number.isFinite(g.dog)&&g.dog>30)t+='\nDoğruluk düşük';
    }
    bar.textContent=t;
    bar.classList.toggle('takipte',!!M.takip);$('d-konumagit').classList.toggle('takipte',!!M.takip);$('d-konumagit').setAttribute('aria-pressed',String(!!M.takip));
    bar.style.color=ok?'#58a6ff':'#f0c040';
  }
  function olcumPanel(){
    const mode=$('nokta-z-mod').value,g=M.gps;$('nokta-z-elle-alan').hidden=mode!=='manual';$('nokta-z-fark-alan').hidden=mode!=='offset';
    let z='—',error='';try{z=G.capture(g,zOptions()).z.toFixed(3)+' m';}catch(e){error=e.message;}
    $('nokta-canli').textContent=(g?sourceName(g)+' · ± '+G.precision(g.dog):'Konum bekleniyor')+'\nY / Doğu   '+(Number.isFinite(g?.x)?g.x.toFixed(3):'—')+'\nX / Kuzey  '+(Number.isFinite(g?.y)?g.y.toFixed(3):'—')+'\nZ / Kot    '+z+(error?'\n'+error:'');
    $('nokta-gps').disabled=!!error;return !error;
  }
  function nextName(){const used=new Set(M.project.layers.flatMap(l=>l.features.map(f=>f.properties?.name)));let i=1;while(used.has('S'+i))i++;return 'S'+i;}
  function noktaEkle(p,source,ek){
    let elevation;
    try{elevation=source==='GPS'?G.capture(M.gps,zOptions()):G.height(null,{mode:'manual',manual:$('nokta-z-elle').value});}
    catch(e){sayfa('s-nokta',true);if(source!=='GPS'){$('nokta-z-mod').value='manual';olcumPanel();}yaz(kac(e.message));$('kayit-sonuc').textContent=e.message;return false;}
    let layer=M.project.layers.find(l=>l.name==='SAHA_NOTLARI');
    if(layer?.locked){yaz('SAHA_NOTLARI katmanı kilitli');return false;}
    const name=$('nokta-ad').value.trim()||nextName();
    if(M.project.layers.some(l=>l.features.some(f=>f.type==='point'&&f.properties?.name===name))){$('kayit-sonuc').textContent='Bu nokta adı zaten var: '+name;yaz('Farklı bir nokta adı girin');return false;}
    if(!layer)layer=M.project.addLayer('SAHA_NOTLARI',{color:'#f0c040',pointSize:6});layer.visible=true;
    const props={layer:layer.name,name,code:$('nokta-kod').value.trim(),sahaOlcumu:true,sahaNotu:$('nokta-not').value.trim(),kayitZamani:new Date().toISOString(),konumKaynagi:source,z:elevation.z,zReferansi:elevation.reference,zModu:elevation.mode,zDuzeltmesi:elevation.offset,sahaCrs:M.crs||''};
    if(source==='GPS'){const g=M.gps;Object.assign(props,{enlem:g.lat,boylam:g.lon,dogrulukMetre:g.dog,konumZamani:new Date(g.time).toISOString(),telefonYuksekligi:g.altitude,yukseklikDogrulugu:elevation.accuracy,hamDuseyDogruluk:g.altitudeAccuracy,mslYukseklik:g.mslAltitude,konumSaglayici:g.provider,paylasilanKonum:g.shared,dogrulukSiniri:+$('nokta-limit').value});}
    if(ek)Object.assign(props,ek);
    const f=new H.Feature('point',{x:p.x,y:p.y,z:elevation.z},props);layer.addFeature(f);M.sahaEklenen.push({f,layer});M.degisti=true;
    $('bos').style.display='none';$('nokta-ad').value=nextName();$('nokta-not').value='';if(source!=='GPS')sayfa('s-nokta',false);katmanListesi();ciz();
    $('kayit-sonuc').textContent=name+' alındı · Z '+elevation.z.toFixed(3)+' m · Telefona kaydediliyor…';yaz(kac(name)+' alındı · Z '+elevation.z.toFixed(3)+' m');saveProject(true);return true;
  }
  function pointList(){
    const points=M.project.layers.flatMap(l=>l.features.filter(f=>f.type==='point'&&f.properties?.sahaOlcumu));
    $('nokta-kayit-sayi').textContent=points.length+' saha noktası';$('nokta-kayit-liste').innerHTML=points.map(f=>'<tr><td>'+kac(f.properties.name)+'</td><td>'+f.geometry.x.toFixed(3)+'</td><td>'+f.geometry.y.toFixed(3)+'</td><td>'+f.geometry.z.toFixed(3)+'</td><td>'+kac(G.precision(f.properties.dogrulukMetre))+'</td></tr>').join('');sayfa('s-noktalar',true);
  }
  function saveProject(automatic){
    const project=M.project,text=JSON.stringify(project.toJSON()),snapshot=JSON.parse(text),serial=++saveSerial;
    const job=saveQueue.catch(()=>{}).then(()=>S.store('save',snapshot));saveQueue=job;
    return job.then(()=>{if(M.project!==project||serial!==saveSerial)return;if(JSON.stringify(M.project.toJSON())===text)M.degisti=false;if(automatic)$('kayit-sonuc').textContent+='\nTelefona kaydedildi ✓';else yaz('Proje bu telefonda saklandı');},e=>{if(M.project===project){M.degisti=true;const message='Kaydedilemedi: '+e.message+' — Proje indir ile yedek alın';$('kayit-sonuc').textContent=message;yaz(kac(message));}});
  }
  function indir(content,filename,type){
    if(window.HCAndroid){S.androidExport(window.HCAndroid,content,filename,type).catch(e=>yaz('Kaydedilemedi: '+kac(e.message)));return;}
    const url=URL.createObjectURL(new Blob([content],{type})),a=document.createElement('a');a.href=url;a.download=filename;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
  }
  function sakla(){return saveProject(false);}
  async function devam(){
    if(M.degisti&&!window.confirm('Saklanmamış değişiklikleri bırakıp son kaydı açmak istiyor musunuz?'))return;
    try{await saveQueue.catch(()=>{});const json=await S.store('load');if(!json){yaz('Bu telefonda saklanmış proje yok');return;}projeyeYukle(hcadCoz(json),json.name||'Saha');sayfa('s-proje',false);}
    catch(e){yaz('Kayıt açılamadı: '+kac(e.message));}
  }
  function sahaBagla(){
    const click=(id,fn)=>$(id).addEventListener('click',fn);
    for(const [value,label]of S.CRS){const option=document.createElement('option');option.value=value;option.textContent=label;$('gps-crs').append(option);}
    const geo=window.HCLocation?new G.NativeGeo(HCLocation,()=>$('gps-kaynak').value):navigator.geolocation;
    M.tracker=new S.Tracker(geo,gpsGeldi,e=>{
      if(e.code===1||e.code===4){$('d-gps').classList.remove('etkin');M.gps=null;takipAyarla(false);$('gps-rozet').hidden=true;ciz();}
      M.konumHata=e.message||'';gpsMesaj(e.message||(e.code===1?'Konum izni kapalı. Telefonun tarayıcı/uygulama izinlerinden konumu açın.':e.code===3?'Konum zaman aşımı; açık alanda yeniden deneniyor.':'Konum belirlenemedi; yeniden deneniyor.'));olcumPanel();
    });
    // Konum yalnız telefondan: "Otomatik" uydu öncelikli, uydu yoksa ağ konumu; "Yalnız uydu" ağ konumuna geçmez
    $('gps-kaynak').value='auto';
    if(window.HCLocation){try{const k=localStorage.getItem('dm.kaynak');if(k==='gps')$('gps-kaynak').value=k;}catch(_){}}
    else $('gps-kaynak').disabled=true;
    $('gps-kaynak').addEventListener('change',()=>{try{localStorage.setItem('dm.kaynak',$('gps-kaynak').value);}catch(_){}
      if(M.tracker.id!=null){gpsDurdur();setTimeout(()=>gpsDegistir(),700);}});
    M.suzgec=new window.DMKonum.Suzgec();
    try{M.suzgec.ortalama=localStorage.getItem('dm.ortala')!=='0';}catch(_){}
    $('gps-ortala').checked=M.suzgec.ortalama;
    $('gps-ortala').addEventListener('change',()=>{M.suzgec.ortalama=$('gps-ortala').checked;M.suzgec.sifirla();try{localStorage.setItem('dm.ortala',M.suzgec.ortalama?'1':'0');}catch(_){}});
    $('gps-tani').addEventListener('toggle',konumTani);
    try{if(localStorage.getItem('dm.ekran')==='0')$('gps-ekran').checked=false;}catch(_){}
    $('gps-ekran').addEventListener('change',()=>{try{localStorage.setItem('dm.ekran',$('gps-ekran').checked?'1':'0');}catch(_){}ekranAcikTut();});
    // iPhone/iPad: dosya seçicide uzantı süzgeci .ncz/.dwg gibi türleri soluk gösterir; süzgeç kaldırılır
    if(/iPhone|iPad|iPod/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1)){$('dosya').removeAttribute('accept');$('guzergah-dosya').removeAttribute('accept');$('nokta-dosya').removeAttribute('accept');}
    ekranAcikTut();                                  // açılışta: ekran uyku moduna geçmesin (varsayılan açık)
    click('konum-ust',takipDegistir);$('konum-ust').addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();takipDegistir();}});
    for(const id of ['nokta-z-mod','nokta-z-elle','nokta-z-fark','nokta-limit'])$(id).addEventListener('input',olcumPanel);
    click('nokta-liste',pointList);click('nokta-csv',()=>{const out=G.csv(M.project);if(!out.count){yaz('Dışa aktarılacak saha ölçümü yok');return;}indir(out.text,'HaritaCAD-Saha-Noktalar.csv','text/csv');});
    click('d-proje',()=>sayfa('s-proje',true));click('d-nokta',()=>{gpsDegistir();sayfa('s-nokta',true);});click('d-konumagit',takipDegistir);
    click('proje-ac',()=>$('dosya').click());$('d-proje').addEventListener('click',()=>{guzListele();nokListele();sonListele();});click('guzergah-ekle',()=>{if(!nesneSayisi(M.project))yaz('Önce bir proje açın; güzergah onun üstüne eklenir. (Yine de güzergahı tek başına da açabilirsiniz.)');$('guzergah-dosya').click();});
    $('guzergah-dosya').addEventListener('change',e=>{if(e.target.files&&e.target.files.length)guzergahEkle(e.target.files);});
    $('nok-liste').addEventListener('click',e=>{const g=e.target.closest('.guz-goz'),a=e.target.closest('.son-ac'),s=e.target.closest('.son-sil');
      if(g)nokGoz(+g.dataset.i);else if(a)nokAc(+a.dataset.i).then(ok=>{if(ok)sayfa('s-proje',false);});else if(s)nokSil(+s.dataset.i);});nokListele();
    click('nokta-ekle',()=>$('nokta-dosya').click());
    $('nokta-dosya').addEventListener('change',async e=>{const L=Array.from(e.target.files||[]);for(const f of L)await dosyaAc(f,{ek:true});$('nokta-dosya').value='';});
    $('guz-liste').addEventListener('click',e=>{const g=e.target.closest('.guz-goz'),a=e.target.closest('.son-ac'),s=e.target.closest('.son-sil');
      if(g)guzGoz(+g.dataset.i);else if(a)guzAc(+a.dataset.i).then(ok=>{if(ok)sayfa('s-proje',false);});else if(s)guzSil(+s.dataset.i);});guzListele();
    $('son-liste').addEventListener('click',e=>{const a=e.target.closest('.son-ac'),s=e.target.closest('.son-sil');if(e.target.closest('.ana-goz'))anaGoz();else if(a)sonAc(+a.dataset.i);else if(s)sonSil(+s.dataset.i);});sonListele();click('proje-sakla',sakla);click('proje-devam',devam);
    click('proje-indir',()=>{indir(JSON.stringify(M.project.toJSON()),(M.project.name||'Saha').replace(/\.[^.]+$/,'')+'.hcad','application/json');yaz('Proje indirme isteği gönderildi');});
    click('proje-dxf',()=>{try{const text=H.DXFWriter.write(M.project);indir((H.NCZParser||window.NCZParser).encodeAnsi(text),'HaritaCAD-Saha.dxf','application/dxf');yaz('DXF indirme isteği gönderildi');}catch(e){yaz(kac(e.message)+(e.omitted?' · Tam proje için Proje indir (.hcad) kullanın.':''));}});
    click('gps-baslat',gpsDegistir);click('gps-durdur',gpsDurdur);
    click('gps-takip',takipDegistir);
    $('gps-crs').addEventListener('change',()=>{if(!$('gps-crs').value)$('gps-crs').value=sabitCrs();M.crs=$('gps-crs').value;$('crs-oneri').hidden=true;try{localStorage.setItem('dm.crs',M.crs);localStorage.setItem('hc.saha.sonCrs',M.crs);}catch(_){}M.suzgec.sifirla();M.project.projectionCrs=M.crs;M.project.coordinateSystem=M.crs||'Yerel';M.degisti=true;if(M.sonKonum&&M.tracker.id!=null)gpsGeldi(M.sonKonum);else{M.gps=null;ciz();}});
    click('nokta-gps',()=>{if(M.tracker.id==null||!M.gps||M.gps.x==null||!G.fresh(M.gps)){gpsDegistir();sayfa('s-gps',true);gpsMesaj('Önce koordinat sistemini seçip güncel konum alın');return;}if(noktaEkle(M.gps,'GPS'))M.konumaGit();});
    click('nokta-dokun',()=>{M.kip='nokta';$('bos').style.display='none';$('olcu-arac').hidden=true;$('d-olc').classList.remove('etkin');sayfa('s-nokta',false);yaz('Saha noktasının yerini çizime dokunarak seçin');});
    click('nokta-geri',()=>{const item=M.sahaEklenen.pop();if(!item){yaz('Geri alınacak saha noktası yok');return;}const i=item.layer.features.indexOf(item.f);if(i>=0)item.layer.features.splice(i,1);M.degisti=true;katmanListesi();ciz();$('kayit-sonuc').textContent='Son saha noktası geri alındı';saveProject(true);yaz('Son saha noktası geri alındı');});
    $('kat-ara').addEventListener('input',()=>{const q=$('kat-ara').value.toLocaleLowerCase('tr');document.querySelectorAll('#kat-liste .kat').forEach(row=>row.hidden=!row.querySelector('.ad').textContent.toLocaleLowerCase('tr').includes(q));});
    click('olcu-geri',()=>{M.olcuNoktalari.pop();olcuOzet();ciz();});click('olcu-temizle',()=>{M.olcuNoktalari=[];olcuOzet();ciz();});
    click('olcu-alan',()=>{M.alanOlc=!M.alanOlc;$('olcu-alan').classList.toggle('etkin',M.alanOlc);olcuOzet();ciz();});
    let arkada=false;
    document.addEventListener('visibilitychange',()=>{
      if(document.hidden){if(!window.HCAndroid&&M.tracker.id!=null){arkada=M.takip?'takip':'acik';gpsDurdur();}return;}
      ekranAcikTut();
      if(arkada){const t=arkada==='takip';arkada=false;gpsDegistir();if(t){takipAyarla(true);konumUst();}}
    });
    window.addEventListener('pagehide',()=>{if(!window.HCLocation)M.tracker.stop();});
    window.addEventListener('beforeunload',e=>{if(M.degisti){e.preventDefault();e.returnValue='';}});
    let installPrompt=null;
    if(window.HCAndroid){$('uygulama-kur').hidden=true;$('kurulum-bilgi').textContent='Android uygulaması · Çizim ve saha kayıtları çevrimdışı kullanılabilir.';}
    window.addEventListener('haritacad-export',e=>yaz(kac(e.detail.message)));
    window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();installPrompt=e;});
    click('uygulama-kur',async()=>{if(installPrompt){await installPrompt.prompt();installPrompt=null;}else $('kurulum-bilgi').textContent=location.protocol==='file:'?'Ana ekrana kurulum için HTTPS üzerinden sunulan Saha sürümünü açın.':'Android: tarayıcı menüsünden Uygulamayı yükle. iPhone: Safari → Paylaş → Ana Ekrana Ekle.';});
    if(!window.HCAndroid&&'serviceWorker'in navigator&&location.protocol!=='file:')navigator.serviceWorker.register('./mobil-sw.js').catch(()=>{$('kurulum-bilgi').textContent='Çevrimdışı uygulama hazırlanamadı; internet bağlantısını kontrol edin.';});
  }

  M.ciz = ciz;
  M.dosyaAc = dosyaAc;
  M.projeyeYukle = projeyeYukle;
  M.sigdir = sigdir;
  M.sakla=sakla;M.devam=devam;
  M.takipDegistir=takipDegistir;
  M.pauseLocation=()=>{if(!window.HCLocation&&M.tracker.id!=null)gpsDurdur();};
  // 1.3.0 modülleri için: hat km noktası, otomatik kayıt, katman listesi
  M.noktaAl=(ek)=>{if(M.tracker.id==null||!M.gps||M.gps.x==null||!G.fresh(M.gps)){yaz('Güncel konum bekleniyor');return false;}return noktaEkle(M.gps,'GPS',ek);};
  M.kaydetOtomatik=()=>saveProject(true);M.katmanlariTazele=()=>katmanListesi();
  M.heightOptions=zOptions;M.fieldHeight=()=>G.height(M.gps,zOptions());M.refreshMeasurement=olcumPanel;

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', kur);
  else kur();
})();
