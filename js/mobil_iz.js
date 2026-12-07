/* HaritaCAD Saha — YÜRÜYEREK İZ KAYDI (1.3.0, 21.11.2026)
   GNSS konumu belirlenen aralıkta (ör. 1 m) ve doğruluk sınırında hatta eklenir: yol kenarı, dere, mevcut hat, sınır.
   Duraklat / sürdür, köşeyi elle ekle, son noktayı geri al. Bitince SAHA_IZ tabakasına çoklu doğru (ya da kapalı alan)
   olarak eklenir ve telefona kaydedilir. Yarım iz taslak olarak saklanır (uygulama kapanırsa "Kaldığı yerden sürdür").
   Not: ekran kapalıyken WebView çalışmayabilir; uzun izlerde Konum ▸ "Sahada ekranı açık tut" önerilir. */
(function (root) {
  'use strict';
  const TASLAK = 'hc.saha.izTaslak';

  /** Yeni konum ize eklenmeli mi? (aralık ve doğruluk) */
  function eklenmeli(son, g, ayar) {
    if (!g || !Number.isFinite(g.x) || !Number.isFinite(g.y)) return { ok: false, neden: 'konum yok' };
    if (g.provider === 'network') return { ok: false, neden: 'ağ konumu — uydu bekleniyor' };
    if (ayar.dogruluk > 0 && !(g.dog <= ayar.dogruluk)) return { ok: false, neden: 'doğruluk ± ' + (g.dog * 100).toFixed(1) + ' cm > sınır' };
    if (son && Math.hypot(g.x - son.x, g.y - son.y) < ayar.aralik) return { ok: false, neden: 'aralık' };
    return { ok: true };
  }
  function uzunluk(p) { let t = 0; for (let i = 1; i < p.length; i++) t += Math.hypot(p[i].x - p[i - 1].x, p[i].y - p[i - 1].y); return t; }

  function mount(M, ui) {
    const $ = id => document.getElementById(id);
    let iz = null;                      // { noktalar:[{x,y,z,dog,t}], basla, durak:false, sonFix }
    const ayar = () => ({ aralik: +$('iz-aralik').value || 1, dogruluk: +$('iz-dogruluk').value || 0, kapali: $('iz-kapali').checked });
    function taslakYaz() { try { if (iz && iz.noktalar.length) localStorage.setItem(TASLAK, JSON.stringify({ ...iz, ad: $('iz-ad').value, kod: $('iz-kod').value, crs: M.crs, dosya: M.dosyaAdi })); else localStorage.removeItem(TASLAK); } catch (_) {} }
    function taslakOku() { try { return JSON.parse(localStorage.getItem(TASLAK) || 'null'); } catch (_) { return null; } }
    function zAl() { try { return M.fieldHeight().z; } catch (_) { return null; } }
    function durum() {
      const n = iz ? iz.noktalar.length : 0, L = iz ? uzunluk(iz.noktalar) : 0;
      $('iz-durum').textContent = !iz ? 'Kayıt kapalı' : (iz.durak ? 'Duraklatıldı' : 'Kaydediliyor') + ' · ' + n + ' nokta · ' + L.toFixed(1) + ' m' + (iz.sonNeden ? ' · bekleniyor: ' + iz.sonNeden : '');
      $('iz-baslat').hidden = !!iz; $('iz-duraklat').hidden = !iz || iz.durak; $('iz-surdur').hidden = !iz || !iz.durak;
      $('iz-bitir').disabled = !iz || n < 2; $('iz-kose').disabled = !iz; $('iz-geri').disabled = !n; $('iz-vazgec').hidden = !iz;
      const t = taslakOku(); $('iz-taslak').hidden = !!iz || !t || !t.noktalar || !t.noktalar.length;
      if (t && !iz) $('iz-taslak').textContent = 'Yarım iz var (' + t.noktalar.length + ' nokta) — kaldığı yerden sürdür';
      $('d-iz').classList.toggle('kayit', !!iz && !iz.durak);
      const rozet = $('iz-rozet'); rozet.hidden = !iz; rozet.textContent = iz ? (iz.durak ? '⏸ İz ' : '● İz ') + n + ' nokta · ' + L.toFixed(1) + ' m' : '';
    }
    function nokta(g, zorla) {
      if (!iz || iz.durak) return false;
      const son = iz.noktalar[iz.noktalar.length - 1];
      const k = zorla ? { ok: Number.isFinite(g && g.x) } : eklenmeli(son, g, ayar());
      if (!k.ok) { const n = k.neden === 'aralık' ? '' : k.neden; if (n !== iz.sonNeden) { iz.sonNeden = n; durum(); } return false; }
      if (!zorla && g.fixId && g.fixId === iz.sonFix) return false;
      iz.sonFix = g.fixId || g.time; iz.sonNeden = '';
      iz.noktalar.push({ x: g.x, y: g.y, z: zAl(), dog: g.dog, t: g.time || Date.now() });
      if (iz.noktalar.length % 5 === 0) taslakYaz();
      durum(); M.ciz(); return true;
    }
    /** Her güncel konumda (mobil.js gpsGeldi) */
    function konum(g) { if (iz && !iz.durak && root.HCGnss.fresh(g)) nokta(g, false); }
    function basla(devam) {
      if (!M.crs) { ui.panel('s-gps', true); ui.message('İz kaydı için önce çizimin koordinat sistemini seçin'); return; }
      iz = devam || { noktalar: [], basla: new Date().toISOString(), durak: false };
      if (M.tracker && M.tracker.id == null) ui.startGPS();
      if (root.HCGnss.fresh(M.gps)) nokta(M.gps, false);
      durum(); taslakYaz(); ui.message('İz kaydı başladı — yürüyün; ' + ayar().aralik + ' m aralıkla nokta eklenir');
    }
    function bitir() {
      if (!iz || iz.noktalar.length < 2) return false;
      const a = ayar(), P = M.project, p = iz.noktalar.map(o => ({ x: o.x, y: o.y, z: Number.isFinite(o.z) ? o.z : 0 }));
      let layer = P.layers.find(l => l.name === 'SAHA_IZ');
      if (layer && layer.locked) { ui.message('SAHA_IZ katmanı kilitli'); return false; }
      if (!layer) layer = P.addLayer('SAHA_IZ', { color: '#ff7a00', lineWidth: 2 });
      layer.visible = true;
      const dog = iz.noktalar.map(o => o.dog).filter(Number.isFinite), kapali = a.kapali && p.length >= 3;
      const ad = $('iz-ad').value.trim() || 'İz ' + (layer.features.length + 1);
      const props = { layer: layer.name, name: ad, code: $('iz-kod').value.trim(), sahaIzi: true, izBaslangic: iz.basla, izBitis: new Date().toISOString(),
        noktaSayisi: p.length, uzunlukMetre: +uzunluk(kapali ? p.concat([p[0]]) : p).toFixed(3), ortalamaDogrulukMetre: dog.length ? +(dog.reduce((s, v) => s + v, 0) / dog.length).toFixed(3) : null,
        enKotuDogrulukMetre: dog.length ? Math.max(...dog) : null, izAraligi: a.aralik, izDogrulukSiniri: a.dogruluk, sahaCrs: M.crs || '', zDegerli: iz.noktalar.every(o => Number.isFinite(o.z)) };
      const f = new HaritaCAD.Feature(kapali ? 'polygon' : 'polyline', { points: p }, props);
      layer.addFeature(f); M.degisti = true; iz = null; taslakYaz();
      $('iz-ad').value = ''; durum(); M.ciz(); if (M.katmanlariTazele) M.katmanlariTazele(); if (M.kaydetOtomatik) M.kaydetOtomatik();
      ui.message(ad + ' kaydedildi · ' + p.length + ' nokta · ' + props.uzunlukMetre.toFixed(1) + ' m (SAHA_IZ)');
      return f;
    }
    function ciz() {
      if (!iz || !iz.noktalar.length) return;
      const ctx = M.viewport.ctx, vp = M.viewport, T = root.HCTema, renk = T ? T.renk('#ff7a00', '#c25e00') : '#ff7a00';
      ctx.save(); ctx.setTransform(vp.dpr, 0, 0, vp.dpr, 0, 0); ctx.strokeStyle = renk; ctx.fillStyle = renk; ctx.lineWidth = 3;
      ctx.beginPath(); iz.noktalar.forEach((o, i) => { const s = vp.worldToScreen(o.x, o.y); if (i) ctx.lineTo(s.x, s.y); else ctx.moveTo(s.x, s.y); });
      if (M.gps && Number.isFinite(M.gps.x) && !iz.durak) { const s = vp.worldToScreen(M.gps.x, M.gps.y); ctx.setLineDash([5, 5]); ctx.lineTo(s.x, s.y); }
      ctx.stroke(); ctx.setLineDash([]);
      for (const o of iz.noktalar) { const s = vp.worldToScreen(o.x, o.y); ctx.beginPath(); ctx.arc(s.x, s.y, 2.5, 0, 2 * Math.PI); ctx.fill(); }
      ctx.restore();
    }
    $('iz-baslat').onclick = () => basla(null);
    $('iz-duraklat').onclick = () => { if (iz) { iz.durak = true; taslakYaz(); durum(); M.ciz(); } };
    $('iz-surdur').onclick = () => { if (iz) { iz.durak = false; durum(); if (root.HCGnss.fresh(M.gps)) nokta(M.gps, false); } };
    $('iz-kose').onclick = () => { if (!iz) return; if (!root.HCGnss.fresh(M.gps)) { ui.message('Güncel konum yok'); return; } const d = iz.durak; iz.durak = false; nokta(M.gps, true); iz.durak = d; taslakYaz(); ui.message('Köşe eklendi'); };
    $('iz-geri').onclick = () => { if (iz && iz.noktalar.length) { iz.noktalar.pop(); taslakYaz(); durum(); M.ciz(); } };
    $('iz-bitir').onclick = () => { if (bitir()) ui.panel('s-iz', false); };
    $('iz-vazgec').onclick = () => { if (!iz) return; if (iz.noktalar.length > 1 && !root.confirm('Kaydedilmemiş iz silinsin mi?')) return; iz = null; taslakYaz(); durum(); M.ciz(); ui.message('İz kaydı iptal edildi'); };
    $('iz-taslak').onclick = () => { const t = taslakOku(); if (!t) return; if (t.crs && M.crs && t.crs !== M.crs) { ui.message('Yarım iz başka koordinat sisteminde (' + t.crs + ')'); return; } if (t.ad) $('iz-ad').value = t.ad; if (t.kod) $('iz-kod').value = t.kod; basla({ noktalar: t.noktalar, basla: t.basla, durak: true }); };
    $('d-iz').onclick = () => { durum(); ui.panel('s-iz', true); };
    $('iz-rozet').onclick = () => $('d-iz').click();
    for (const id of ['iz-aralik', 'iz-dogruluk']) $(id).addEventListener('change', () => { try { localStorage.setItem('hc.saha.' + id, $(id).value); } catch (_) {} });
    try { for (const id of ['iz-aralik', 'iz-dogruluk']) { const v = localStorage.getItem('hc.saha.' + id); if (v && [...$(id).options].some(o => o.value === v)) $(id).value = v; } } catch (_) {}
    durum();
    return { konum, draw: ciz, bitir, basla, durum, aktif: () => iz };
  }

  root.HCIz = { mount, eklenmeli, uzunluk };
})(window);
