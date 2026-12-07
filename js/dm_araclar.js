/* SAHA DEMİRYOLU — ÖLÇME ve ÇİZİM ARAÇLARI, BÜYÜTEÇ (28.11.2026)
   Araç açıkken: parmağı basılı tutup sürükleyin → yuvarlak büyüteç açılır, yakalama simgesi görünür; parmağı
   kaldırınca nokta konur. İki parmak her zaman kaydırır / yakınlaştırır.
   Açılar: grad (g) ve derece. Semt: kuzeyden saat yönünde. */
(function (root) {
  'use strict';
  const TAU = 2 * Math.PI;
  const GRUP = {
    olc: [['mesafe', 'Mesafe'], ['alan', 'Alan'], ['aci', 'Açı'], ['dikinme', 'Dik iniş'], ['koordinat', 'Koordinat / km']],
    ciz: [['nokta', 'Nokta'], ['cizgi', 'Çizgi'], ['coklu', 'Çoklu doğru'], ['daire', 'Daire'], ['yay', 'Yay'], ['dikdortgen', 'Dikdörtgen'], ['sil', 'Sil']]
  };
  const IPUCU = {
    mesafe: 'Noktaları sırayla verin', alan: 'Alanın köşelerini sırayla verin', aci: '1/3: birinci kol üzerinde nokta',
    dikinme: '1/2: dik indirilecek noktayı verin', koordinat: 'Koordinatı istenen noktayı verin',
    nokta: 'Noktanın yerini verin', cizgi: 'Başlangıç noktasını verin', coklu: 'İlk köşeyi verin', daire: 'Merkezi verin',
    yay: '1/3: yayın başlangıcı', dikdortgen: 'İlk köşeyi verin', sil: 'Silinecek çizime dokunun (yalnız bu telefonda çizilenler)'
  };
  const SIMGE = {
    kose: '<rect x="5" y="5" width="14" height="14"/>', orta: '<path d="M12 4l8 16H4z"/>', kesisim: '<path d="M5 5l14 14M19 5L5 19"/>',
    dik: '<path d="M6 4v16h14M6 13h6v7"/>', merkez: '<circle cx="12" cy="12" r="8"/><path d="M9 12h6M12 9v6"/>', yakin: '<path d="M5 5h14L5 19h14z"/>'
  };
  const KATMAN = 'SAHA_CIZIM', ANAHTAR = 'dm.yakalama';

  const grad = (rad) => (((rad % TAU) + TAU) % TAU) * 200 / Math.PI;
  /** a→b semti (radyan, kuzeyden saat yönünde) */
  const semt = (a, b) => (Math.atan2(b.x - a.x, b.y - a.y) + TAU) % TAU;
  const gradYaz = (g) => g.toFixed(4) + ' g';

  /** Üç noktadan yay: { cx, cy, radius, startAngle, endAngle, counterClockwise } */
  function ucNoktaYay(a, b, c) {
    const bx = b.x - a.x, by = b.y - a.y, cx = c.x - a.x, cy = c.y - a.y, d = 2 * (bx * cy - by * cx);
    if (Math.abs(d) < 1e-9 * Math.max(1, bx * bx + by * by, cx * cx + cy * cy)) return null;
    const ux = (cy * (bx * bx + by * by) - by * (cx * cx + cy * cy)) / d, uy = (bx * (cx * cx + cy * cy) - cx * (bx * bx + by * by)) / d;
    const m = { x: a.x + ux, y: a.y + uy };
    return { cx: m.x, cy: m.y, radius: Math.hypot(ux, uy), startAngle: Math.atan2(a.y - m.y, a.x - m.x),
      endAngle: Math.atan2(c.y - m.y, c.x - m.x), counterClockwise: d > 0 };
  }

  /** P noktasından a→b doğrusuna dik: ayak, dik boy (+ sağ), dik ayak (a'dan) */
  function dikInis(p, a, b) {
    const dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy);
    if (!(L > 0)) return null;
    const u = ((p.x - a.x) * dx + (p.y - a.y) * dy) / L, boy = -(dx * (p.y - a.y) - dy * (p.x - a.x)) / L;
    return { ayak: { x: a.x + dx / L * u, y: a.y + dy / L * u }, boy, mesafe: u, L };
  }

  function mount(M, ui) {
    const $ = (id) => document.getElementById(id), H = root.HaritaCAD, S = root.HCSaha, Y = root.DMYakala;
    let grup = null, arac = null, pts = [], sonuc = null, prims = null, imlec = null, geri = [], buyutme = 4, buyutecIstendi = false;
    let acik = { kose: true, orta: true, kesisim: true, dik: true, merkez: true, yakin: false };
    try { const v = JSON.parse(localStorage.getItem(ANAHTAR) || 'null'); if (v) acik = Object.assign(acik, v); } catch (_) {}
    try { buyutme = +localStorage.getItem('dm.buyutme') || 4; } catch (_) {}

    const uzak = (a, b) => S.distance(a, b, M.crs);
    const m3 = (v) => v.toFixed(3) + ' m';

    /* ---------- arayüz ---------- */
    for (const [tur, ad] of Y.TURLER) {
      const b = document.createElement('button');
      b.className = 'dm-snap'; b.dataset.snap = tur; b.title = ad; b.setAttribute('aria-label', ad + ' yakalama');
      b.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">' + SIMGE[tur] + '</svg><small>' + ad + '</small>';
      b.onclick = () => { acik[tur] = !acik[tur]; try { localStorage.setItem(ANAHTAR, JSON.stringify(acik)); } catch (_) {} snapTazele(); };
      $('dm-yakala').append(b);
    }
    $('dm-yakala').append($('dm-buyutme'));
    function snapTazele() {
      for (const b of $('dm-yakala').querySelectorAll('[data-snap]')) { const v = !!acik[b.dataset.snap]; b.classList.toggle('etkin', v); b.setAttribute('aria-pressed', String(v)); }
      $('dm-buyutme').textContent = buyutme + '×';
    }
    $('dm-buyutme').onclick = () => { buyutme = buyutme === 2 ? 4 : buyutme === 4 ? 8 : 2; try { localStorage.setItem('dm.buyutme', buyutme); } catch (_) {} snapTazele(); };

    function ac(g) {
      if (grup === g) { kapat(); return; }
      if (M.parcel) M.parcel.cancelPick();
      document.querySelectorAll('.sayfa.acik').forEach(e => e.classList.remove('acik'));
      $('hat-secim').hidden = true; $('env-secim').hidden = true;
      grup = g; M.kip = 'dm'; $('bos').style.display = 'none';
      $('dm-arac').hidden = $('dm-yakala').hidden = $('dm-alt').hidden = false;
      $('tuval-kap').classList.add('dm-acik');
      $('d-olc').classList.toggle('etkin', g === 'olc'); $('d-ciz').classList.toggle('etkin', g === 'ciz');
      const kap = $('dm-arac'); kap.replaceChildren();
      for (const [id, ad] of GRUP[g]) { const b = document.createElement('button'); b.className = 'dugme'; b.dataset.arac = id; b.textContent = ad; b.onclick = () => sec(id); kap.append(b); }
      sec(g === 'ciz' ? 'cizgi' : 'mesafe'); snapTazele();
    }
    function sec(id) {
      arac = id; pts = []; sonuc = null; imlecKaldir();
      for (const b of $('dm-arac').children) b.classList.toggle('etkin', b.dataset.arac === id);
      yaz(IPUCU[id] + (id === 'sil' ? '' : ' — basılı tutup sürükleyin, bırakınca nokta konur.')); dugmeler(); M.ciz();
    }
    function kapat() {
      if (!grup) return;
      grup = null; arac = null; pts = []; sonuc = null; imlecKaldir();
      $('dm-arac').hidden = $('dm-yakala').hidden = $('dm-alt').hidden = true;
      $('tuval-kap').classList.remove('dm-acik');
      $('d-olc').classList.remove('etkin'); $('d-ciz').classList.remove('etkin');
      if (M.kip === 'dm') M.kip = 'gez';
      M.ciz();
    }
    function yaz(t) { $('dm-sonuc').textContent = t; }
    function dugmeler() {
      $('dm-bitir').hidden = !((arac === 'coklu' && pts.length >= 2) || (arac === 'cizgi' && pts.length >= 1) || (['mesafe', 'alan'].includes(arac) && pts.length >= 2));
      $('dm-kapat-alan').hidden = !(arac === 'coklu' && pts.length >= 3);
      $('dm-yaricap').hidden = !(arac === 'daire' && pts.length === 1);
      $('dm-gps-nokta').hidden = arac === 'sil' || !(M.gps && Number.isFinite(M.gps.x));
      $('dm-geri').disabled = !(pts.length || sonuc || (grup === 'ciz' && geri.length));
    }

    /* ---------- imleç ve büyüteç ---------- */
    function gpsAday() { return M.gps && Number.isFinite(M.gps.x) ? [{ x: M.gps.x, y: M.gps.y }] : []; }
    function hazirla() {
      const b = M.viewport.getVisibleBounds(), p = (b.maxX - b.minX) * 0.1;
      prims = Y.topla(M.project, { minX: b.minX - p, maxX: b.maxX + p, minY: b.minY - p, maxY: b.maxY + p }, gpsAday());
      // çizilmekte olan noktalar da yakalanır (ör. alanı ilk köşede kapatmak)
      for (const q of pts.slice(0, -1)) prims.kose.push({ x: q.x, y: q.y });
    }
    function yakala(yer) {
      const q = M.viewport.screenToWorld(yer.x, yer.y), tol = 22 / M.viewport.zoom;
      const ref = pts.length ? pts[pts.length - 1] : null;
      const s = arac === 'sil' || !prims ? null : Y.bul(prims, q, tol, acik, ref);
      return { yer, ham: q, x: s ? s.x : q.x, y: s ? s.y : q.y, tur: s ? s.tur : null };
    }
    function basla(yer) { if (!arac) return; hazirla(); imlec = yakala(yer); M.ciz(); buyutecCiz(); }
    function hareket(yer) { if (!imlec) return; imlec = yakala(yer); M.ciz(); buyutecCiz(); }
    function birak(yer) { if (!imlec) return; const p = yakala(yer); imlecKaldir(); ver(p); }
    function iptal() { if (imlec) { imlecKaldir(); M.ciz(); } }
    function imlecKaldir() { imlec = null; const b = $('dm-buyutec'); if (b) b.hidden = true; }

    function buyutecCiz() {
      if (buyutecIstendi) return; buyutecIstendi = true;
      requestAnimationFrame(() => {
        buyutecIstendi = false; if (!imlec) return;
        const c = $('dm-buyutec'), vp = M.viewport, R = Math.min(190, Math.round(vp.width * 0.48)), dpr = vp.dpr;
        c.hidden = false;
        const piksel = Math.round(R * dpr);
        if (c.width !== piksel) { c.width = c.height = piksel; c.style.width = c.style.height = R + 'px'; }
        // Parmağın üstünde; yer yoksa karşı üst köşede
        let sol = imlec.yer.x - R / 2, ust = imlec.yer.y - R - 55;
        if (ust < 4) { ust = 4; sol = imlec.yer.x < vp.width / 2 ? vp.width - R - 4 : 4; }
        c.style.left = Math.max(4, Math.min(vp.width - R - 4, sol)) + 'px'; c.style.top = ust + 'px';
        const lv = Object.create(H.Viewport.prototype);
        Object.assign(lv, { canvas: c, ctx: c.getContext('2d'), width: R, height: R, dpr, zoom: vp.zoom * buyutme, centerX: imlec.ham.x, centerY: imlec.ham.y, minZoom: 1e-9 });
        Object.defineProperty(lv, 'maxZoom', { value: 1e12, writable: true });
        const r = new H.Renderer(lv, { draw() {} });
        r.bgColor = M.renderer.bgColor;
        r.render(M.project, { wmsTiles: M.basemap ? M.basemap.tiles() : [], viewOptions: {} });
        if (root.DMEksen) for (const d of M.eksenler()) root.DMEksen.ciz(lv.ctx, lv, d, '#ffb020');
        ustCiz(lv, false);
        const x = lv.ctx; x.setTransform(dpr, 0, 0, dpr, 0, 0);
        const orta = R / 2;
        x.lineWidth = 3; x.strokeStyle = 'rgba(0,0,0,.6)'; arti(x, orta, orta); x.lineWidth = 1; x.strokeStyle = '#fff'; arti(x, orta, orta);
        if (imlec.tur) {
          const s = lv.worldToScreen(imlec.x, imlec.y);
          x.lineWidth = 5; x.strokeStyle = 'rgba(0,0,0,.7)'; Y.isaret(x, s.x, s.y, imlec.tur, 10);
          x.lineWidth = 2.5; x.strokeStyle = '#39ff6a'; Y.isaret(x, s.x, s.y, imlec.tur, 10);
          const ad = Y.TURLER.find(t => t[0] === imlec.tur)[1];
          x.font = 'bold 12px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; const w = x.measureText(ad).width + 12;
          x.fillStyle = 'rgba(0,0,0,.75)'; x.fillRect(orta - w / 2, R - 32, w, 18); x.fillStyle = '#39ff6a'; x.fillText(ad, orta, R - 23);
        }
      });
    }
    function arti(x, cx, cy) { x.beginPath(); x.moveTo(cx - 18, cy); x.lineTo(cx - 3, cy); x.moveTo(cx + 3, cy); x.lineTo(cx + 18, cy); x.moveTo(cx, cy - 18); x.lineTo(cx, cy - 3); x.moveTo(cx, cy + 3); x.lineTo(cx, cy + 18); x.stroke(); }

    /* ---------- nokta verildi ---------- */
    function ver(p) {
      const q = { x: p.x, y: p.y, tur: p.tur };
      const ek = p.tur ? ' [' + Y.TURLER.find(t => t[0] === p.tur)[1] + ']' : '';
      if (arac === 'sil') { sil(p.yer); return; }
      if (arac === 'koordinat') { pts = [q]; koordinatYaz(q, ek); }
      else if (arac === 'mesafe') { pts.push(q); mesafeYaz(ek); }
      else if (arac === 'alan') { pts.push(q); alanYaz(ek); }
      else if (arac === 'aci') {
        if (pts.length >= 3) { pts = []; sonuc = null; }
        pts.push(q);
        if (pts.length === 1) yaz('2/3: açının köşe (durulan) noktası' + ek);
        else if (pts.length === 2) yaz('3/3: ikinci kol üzerinde nokta' + ek);
        else aciYaz();
      } else if (arac === 'dikinme') dikVer(q, p);
      else if (arac === 'nokta') ekle('point', { x: q.x, y: q.y, z: 0 }, 'Nokta kondu · Y ' + q.x.toFixed(3) + '  X ' + q.y.toFixed(3) + ek, { name: yeniAd() });
      else if (arac === 'cizgi') {
        pts.push(q);
        if (pts.length >= 2) {
          const a = pts[pts.length - 2];
          if (uzak(a, q) < 1e-6) { pts.pop(); return; }
          ekle('line', { x1: a.x, y1: a.y, x2: q.x, y2: q.y }, 'Çizgi ' + m3(uzak(a, q)) + ' · semt ' + gradYaz(grad(semt(a, q))) + ek + '\nSonraki noktayı verin ya da Bitir');
          pts = [q];
        } else yaz('Bitiş noktasını verin' + ek);
      } else if (arac === 'coklu') {
        pts.push(q);
        yaz(pts.length + ' köşe · ' + m3(boy(pts)) + ek + (pts.length >= 2 ? '\nBitir ya da Kapat (alan)' : ''));
      } else if (arac === 'daire') {
        if (!pts.length) { pts = [q]; yaz('Çember üzerinde nokta verin ya da yarıçapı yazın' + ek); }
        else daireEkle(Math.hypot(q.x - pts[0].x, q.y - pts[0].y));
      } else if (arac === 'dikdortgen') {
        if (!pts.length) { pts = [q]; yaz('Karşı köşeyi verin' + ek); }
        else {
          const a = pts[0], w = Math.abs(q.x - a.x), h = Math.abs(q.y - a.y);
          if (w > 0 && h > 0) { ekle('rectangle', { x: Math.min(a.x, q.x), y: Math.min(a.y, q.y), width: w, height: h }, 'Dikdörtgen ' + w.toFixed(3) + ' × ' + h.toFixed(3) + ' m'); pts = []; }
        }
      } else if (arac === 'yay') {
        pts.push(q);
        if (pts.length === 1) yaz('2/3: yay üzerinde bir nokta' + ek);
        else if (pts.length === 2) yaz('3/3: yayın bitişi' + ek);
        else {
          const y = ucNoktaYay(pts[0], pts[1], pts[2]);
          if (!y) { pts.pop(); yaz('Üç nokta aynı doğru üzerinde; bitiş noktasını yeniden verin'); }
          else { const sw = Math.abs(Y.yayCevir(y).sw); ekle('arc', y, 'Yay · R ' + m3(y.radius) + ' · boy ' + m3(y.radius * sw) + ' · merkez açı ' + gradYaz(sw * 200 / Math.PI)); pts = []; }
        }
      }
      dugmeler(); M.ciz();
    }

    const boy = (p) => p.reduce((t, q, i) => i ? t + uzak(p[i - 1], q) : 0, 0);
    function koordinatYaz(q, ek) {
      const s = ['Y (sağa)  ' + q.x.toFixed(3), 'X (yukarı) ' + q.y.toFixed(3)];
      if (M.crs && M.crs !== 'EPSG:4326') { try { const g = root.proj4(M.crs, 'EPSG:4326', [q.x, q.y]); s.push('Enlem ' + g[1].toFixed(7) + ' · Boylam ' + g[0].toFixed(7)); } catch (_) {} }
      const e = M.enYakinEksen(q);
      if (e) s.push(eksenMetni(e));
      if (M.gps && Number.isFinite(M.gps.x)) s.push('Konumumdan ' + m3(uzak(M.gps, q)) + ' · semt ' + gradYaz(grad(semt(M.gps, q))));
      sonuc = null; yaz(s.join('\n') + ek);
    }
    function eksenMetni(e) {
      const r = e.r, yan = Math.abs(r.sapma) < 0.005 ? 'eksende' : (r.sapma > 0 ? 'SAĞ' : 'SOL');
      return e.def.ad + ' · Km ' + root.DMEksen.kmYaz(r.km) + ' · ofset ' + Math.abs(r.sapma).toFixed(3) + ' m ' + yan + (r.kot != null ? ' · kırmızı kot ' + r.kot.toFixed(3) : '') + (r.disarida ? ' (eksen dışında)' : '');
    }
    function mesafeYaz(ek) {
      const n = pts.length;
      if (n < 2) { yaz('İkinci noktayı verin' + ek); return; }
      const a = pts[n - 2], b = pts[n - 1];
      yaz('Son: ' + m3(uzak(a, b)) + ' · semt ' + gradYaz(grad(semt(a, b))) + ek + '\nΔY ' + (b.x - a.x).toFixed(3) + ' · ΔX ' + (b.y - a.y).toFixed(3) + '\nToplam: ' + m3(boy(pts)) + ' (' + n + ' nokta)');
    }
    function alanYaz(ek) {
      if (pts.length < 3) { yaz((pts.length + 1) + '. köşeyi verin' + ek); return; }
      const a = S.area(pts, M.crs);
      yaz('Alan: ' + a.toFixed(2) + ' m² (' + (a / 1000).toFixed(3) + ' dönüm)' + ek + '\nÇevre: ' + m3(boy(pts.concat([pts[0]]))) + ' · ' + pts.length + ' köşe');
    }
    function aciYaz() {
      const [a, k, b] = pts, s1 = semt(k, a), s2 = semt(k, b), sag = (s2 - s1 + TAU) % TAU, ic = sag > Math.PI ? TAU - sag : sag;
      sonuc = { tur: 'aci' };
      yaz('Açı: ' + gradYaz(ic * 200 / Math.PI) + ' = ' + (ic * 180 / Math.PI).toFixed(4) + '°\nSağa açı (1→2 saat yönü): ' + gradYaz(grad(sag)) +
        '\nKol 1: ' + m3(uzak(k, a)) + ', semt ' + gradYaz(grad(s1)) + '\nKol 2: ' + m3(uzak(k, b)) + ', semt ' + gradYaz(grad(s2)));
    }
    function dikVer(q, p) {
      if (!pts.length || sonuc) { pts = [q]; sonuc = null; yaz('2/2: dik indirilecek çizgiye / eksene dokunun'); return; }
      const P = pts[0], tol = 26 / M.viewport.zoom, raw = p.ham;
      // Güzergaha dokunulduysa km ve ofset (geçiş eğrisi ve kurpta gerçek dik)
      const e = M.enYakinEksen(raw);
      if (e && e.r.uzaklik <= tol) {
        const r = root.DMEksen.istasyon(e.def, P);
        sonuc = { tur: 'dik', ayak: r.ayak };
        yaz('Dik boy: ' + m3(Math.abs(r.sapma)) + (r.sapma >= 0 ? ' SAĞ' : ' SOL') + (r.disarida ? ' (eksen dışında)' : '') + '\n' + eksenMetni({ def: e.def, r })); return;
      }
      const G = prims, aday = [];
      for (const s of G.seg) { const n = Y.segYakin(s, raw), d = Math.hypot(n.x - raw.x, n.y - raw.y); if (d <= tol) aday.push({ d, s }); }
      for (const y of G.yay) { const n = Y.yayYakin(y, raw), d = Math.hypot(n.x - raw.x, n.y - raw.y); if (d <= tol) aday.push({ d, y }); }
      aday.sort((a, b) => a.d - b.d);
      if (!aday.length) { yaz('Burada çizgi yok. Dik indirilecek çizginin üzerine dokunun.'); return; }
      const h = aday[0];
      if (h.s) {
        const r = dikInis(P, h.s.a, h.s.b);
        sonuc = { tur: 'dik', ayak: r.ayak, taban: h.s };
        yaz('Dik boy: ' + m3(Math.abs(r.boy)) + (r.boy >= 0 ? ' SAĞ' : ' SOL') + '\nDik ayak (çizgi başından): ' + m3(r.mesafe) + ' / ' + m3(r.L) + (r.mesafe < 0 || r.mesafe > r.L ? '\nAyak çizginin uzantısında' : ''));
      } else {
        const a = Math.atan2(P.y - h.y.cy, P.x - h.y.cx), ayak = { x: h.y.cx + h.y.r * Math.cos(a), y: h.y.cy + h.y.r * Math.sin(a) };
        sonuc = { tur: 'dik', ayak };
        yaz('Yaya dik boy: ' + m3(Math.abs(Math.hypot(P.x - h.y.cx, P.y - h.y.cy) - h.y.r)) + ' · R ' + m3(h.y.r) + (Y.yayda(h.y, a) ? '' : '\nAyak yayın uzantısında'));
      }
    }

    /* ---------- çizim ---------- */
    function katman() {
      let l = M.project.layers.find(l => l.name === KATMAN);
      if (!l) l = M.project.addLayer(KATMAN, { color: '#ff4dff', lineWidth: 2, pointSize: 6 });
      return l;
    }
    function yeniAd() { const u = new Set(M.project.layers.flatMap(l => l.features.map(f => f.properties && f.properties.name))); let i = 1; while (u.has('C' + i)) i++; return 'C' + i; }
    function ekle(tur, g, mesaj, ozellik) {
      const l = katman();
      if (l.locked) { yaz(KATMAN + ' katmanı kilitli'); return false; }
      l.visible = true;
      const f = new H.Feature(tur, g, Object.assign({ layer: KATMAN, sahaCizim: true, kayitZamani: new Date().toISOString() }, ozellik));
      l.addFeature(f); geri.push({ ekle: true, f, l }); degisti(); yaz(mesaj); return true;
    }
    function degisti() { M.degisti = true; prims = null; M.katmanlariTazele(); M.kaydetOtomatik(); M.ciz(); }
    function daireEkle(r) {
      if (!(r > 0)) { yaz('Yarıçap sıfırdan büyük olmalı'); return; }
      ekle('circle', { cx: pts[0].x, cy: pts[0].y, radius: r }, 'Daire · R ' + m3(r) + ' · alan ' + (Math.PI * r * r).toFixed(2) + ' m²'); pts = []; dugmeler();
    }
    function sil(yer) {
      const l = M.project.layers.find(l => l.name === KATMAN);
      let en = null, enU = 26;
      if (l && !l.locked) for (const f of l.features) { let u; try { u = f.distanceToScreenPoint(yer, M.viewport); } catch (_) { continue; } if (u != null && u < enU) { en = f; enU = u; } }
      if (!en) { yaz('Burada bu telefonda çizilmiş obje yok'); return; }
      const i = l.features.indexOf(en); l.features.splice(i, 1); geri.push({ ekle: false, f: en, l, i }); degisti(); yaz('Silindi — Geri al ile geri gelir'); dugmeler();
    }
    function geriAl() {
      if (pts.length) { pts.pop(); sonuc = null; yaz(pts.length ? 'Son nokta geri alındı (' + pts.length + ' nokta)' : IPUCU[arac]); if (arac === 'mesafe' && pts.length >= 2) mesafeYaz(''); if (arac === 'alan' && pts.length >= 3) alanYaz(''); }
      else if (sonuc) { sonuc = null; yaz(IPUCU[arac]); }
      else if (geri.length) {
        const g = geri.pop();
        if (g.ekle) { const i = g.l.features.indexOf(g.f); if (i >= 0) g.l.features.splice(i, 1); } else g.l.features.splice(g.i, 0, g.f);
        degisti(); yaz('Geri alındı');
      }
      dugmeler(); M.ciz();
    }
    function bitir(kapali) {
      if (arac === 'coklu' && pts.length >= 2) {
        const p = pts.map(q => ({ x: q.x, y: q.y }));
        if (kapali && p.length >= 3) ekle('polygon', { points: p }, 'Alan kaydedildi · ' + S.area(p, M.crs).toFixed(2) + ' m²');
        else ekle('polyline', { points: p }, 'Çoklu doğru kaydedildi · ' + m3(boy(p)));
        pts = [];
      } else { const son = $('dm-sonuc').textContent; pts = []; sonuc = null; yaz(arac === 'cizgi' ? IPUCU.cizgi : 'Ölçü bitti.\n' + son); }
      dugmeler(); M.ciz();
    }
    $('dm-geri').onclick = geriAl;
    $('dm-bitir').onclick = () => bitir(false);
    $('dm-kapat-alan').onclick = () => bitir(true);
    $('dm-cik').onclick = kapat;
    $('dm-yaricap-ekle').onclick = () => { const r = Number(String($('dm-r').value).replace(',', '.')); if (arac === 'daire' && pts.length === 1) { daireEkle(r); $('dm-r').value = ''; M.ciz(); } };
    $('dm-gps-nokta').onclick = () => {
      if (!M.gps || !Number.isFinite(M.gps.x) || !root.HCGnss.fresh(M.gps)) { yaz('Güncel konum bekleniyor'); return; }
      if (arac === 'sil') return;
      if (M.gps.provider === 'network') { yaz('Ağ konumu yaklaşıktır; uydu (GPS) konumunu bekleyin'); return; }
      hazirla(); const s = M.viewport.worldToScreen(M.gps.x, M.gps.y);
      ver({ x: M.gps.x, y: M.gps.y, ham: { x: M.gps.x, y: M.gps.y }, yer: s, tur: null });
    };

    /* ---------- üst çizim ---------- */
    function ustCiz(vp, etiket) {
      if (!arac) return;
      const x = vp.ctx; x.save(); x.setTransform(vp.dpr, 0, 0, vp.dpr, 0, 0);
      const renk = grup === 'olc' ? '#ffe14d' : '#ff4dff';
      const E = (q) => vp.worldToScreen(q.x, q.y);
      const yol = pts.slice();
      if (imlec && etiket !== false && ['mesafe', 'alan', 'cizgi', 'coklu', 'aci'].includes(arac) && pts.length && pts.length < (arac === 'aci' ? 3 : 1e9)) yol.push(imlec);
      x.strokeStyle = renk; x.fillStyle = renk; x.lineWidth = 2;
      if (yol.length > 1 && ['mesafe', 'alan', 'cizgi', 'coklu', 'aci'].includes(arac)) {
        x.beginPath(); yol.forEach((q, i) => { const s = E(q); if (i) x.lineTo(s.x, s.y); else x.moveTo(s.x, s.y); });
        if (arac === 'alan' && yol.length > 2) { x.closePath(); x.save(); x.globalAlpha = 0.18; x.fill(); x.restore(); }
        x.stroke();
        if (etiket !== false && arac !== 'aci') for (let i = 1; i < yol.length; i++) {
          const a = E(yol[i - 1]), b = E(yol[i]); kutu(x, uzak(yol[i - 1], yol[i]).toFixed(2) + ' m', (a.x + b.x) / 2, (a.y + b.y) / 2, renk);
        }
      }
      if (imlec && pts.length) {
        const a = pts[pts.length - 1];
        if (arac === 'daire') { const s = E(a), r = Math.hypot(imlec.x - a.x, imlec.y - a.y); x.beginPath(); x.arc(s.x, s.y, r * vp.zoom, 0, TAU); x.stroke(); if (etiket !== false) kutu(x, 'R ' + r.toFixed(2), s.x, s.y, renk); }
        if (arac === 'dikdortgen') { const s = E(a), t = E(imlec); x.strokeRect(s.x, s.y, t.x - s.x, t.y - s.y); }
        if (arac === 'yay') {
          const y = pts.length === 2 ? ucNoktaYay(pts[0], pts[1], imlec) : null;
          x.beginPath();
          if (y) { const m = E({ x: y.cx, y: y.cy }); x.arc(m.x, m.y, y.radius * vp.zoom, -y.startAngle, -y.endAngle, y.counterClockwise); }
          else { const s = E(a), t = E(imlec); x.moveTo(s.x, s.y); x.lineTo(t.x, t.y); }
          x.stroke();
        }
      }
      if (sonuc && sonuc.tur === 'dik' && pts[0]) {
        const a = E(pts[0]), b = E(sonuc.ayak); x.setLineDash([6, 4]); x.beginPath(); x.moveTo(a.x, a.y); x.lineTo(b.x, b.y); x.stroke();
        if (sonuc.taban) { const t = E(sonuc.taban.a); x.beginPath(); x.moveTo(t.x, t.y); x.lineTo(b.x, b.y); x.stroke(); }
        x.setLineDash([]); Y.isaret(x, b.x, b.y, 'dik', 8);
        if (etiket !== false) kutu(x, uzak(pts[0], sonuc.ayak).toFixed(3) + ' m', (a.x + b.x) / 2, (a.y + b.y) / 2, renk);
      }
      for (const q of pts) { const s = E(q); x.beginPath(); x.arc(s.x, s.y, 4, 0, TAU); x.fill(); }
      x.restore();
    }
    function kutu(x, t, cx, cy, renk) {
      x.save(); x.font = '600 13px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
      const w = x.measureText(t).width + 8; x.fillStyle = 'rgba(0,0,0,.75)'; x.fillRect(cx - w / 2, cy - 9, w, 18);
      x.fillStyle = renk; x.fillText(t, cx, cy); x.restore();
    }
    function ciz() {
      ustCiz(M.viewport, true);
      if (imlec && imlec.tur) { const x = M.viewport.ctx, s = M.viewport.worldToScreen(imlec.x, imlec.y); x.save(); x.setTransform(M.viewport.dpr, 0, 0, M.viewport.dpr, 0, 0); x.lineWidth = 2.5; x.strokeStyle = '#39ff6a'; Y.isaret(x, s.x, s.y, imlec.tur, 11); x.restore(); }
    }

    return {
      ac, kapat, sec, basla, hareket, birak, iptal, ciz,
      etkin: () => !!grup && M.kip === 'dm',
      sifirla: () => { geri = []; kapat(); },
      gpsDegisti: () => { if (grup) $('dm-gps-nokta').hidden = arac === 'sil' || !(M.gps && Number.isFinite(M.gps.x)); },
      durum: () => ({ grup, arac, pts: pts.map(p => ({ ...p })), imlec: imlec && { ...imlec } })
    };
  }

  root.DMAraclar = { mount, ucNoktaYay, dikInis, semt, grad };
})(typeof window === 'undefined' ? globalThis : window);
