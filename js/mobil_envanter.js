/* HaritaCAD Saha — SAHA ENVANTERİ ve FOTOĞRAF (1.3.0, 21.11.2026)
   Haritada bir objeye (vana, baca, hat, parsel…) dokunun → envanter kartı: ad, malzeme, yapım yılı, işletme durumu,
   sorumlu, not, bakım geçmişi ve fotoğraflar (kamera ya da galeri; 1600 px JPEG'e küçültülür, en çok 8).
   Masaüstü Bilgi Kartı ile AYNI kayıt: project.cbsLocal.cards[anahtar] (anahtar: js/cbs_local_core.js key()).
   Proje masaüstünde açılınca Bilgi Kartı'nda görünür; CBS kaydına bağlı objeler "CBS'e Gönder ▸ Envanteri Gönder"
   ile CBS'e yazılır. */
(function (root) {
  'use strict';
  const EN_COK = 8, BOYUT = 1600, KALITE = 0.82;
  const kac = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const TUR = { point: 'Nokta', line: 'Çizgi', polyline: 'Çoklu doğru', polygon: 'Alan', rectangle: 'Dikdörtgen', circle: 'Daire', arc: 'Yay', text: 'Yazı' };

  /** Masaüstü LocalCBSCore.key ile aynı */
  function anahtar(P, f) {
    const p = f.properties || {};
    if (p.atiksuRole === 'plan' && p.atiksuId) return 'sewer:' + ((P.atiksu && P.atiksu.network && P.atiksu.network.uid) || 'legacy') + ':' + p.atiksuId;
    if (p.cbsId != null && p.cbsTablo) return 'remote:' + p.cbsTablo + ':' + p.cbsId + ':' + (p.cbsParca || 0);
    return 'feature:' + f.id;
  }
  /** Fotoğrafı en çok 1600 px JPEG'e küçültür → data URL */
  async function kucult(dosya) {
    if (!dosya || !/^image\//.test(dosya.type || 'image/jpeg')) throw Error('Yalnız fotoğraf eklenebilir');
    let kaynak, w, h;
    if (root.createImageBitmap) { try { kaynak = await createImageBitmap(dosya, { imageOrientation: 'from-image' }); } catch (_) { kaynak = null; } }
    if (!kaynak) {
      const url = URL.createObjectURL(dosya);
      try { kaynak = await new Promise((ok, hata) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => hata(Error('Fotoğraf okunamadı')); i.src = url; }); }
      finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
    }
    w = kaynak.width || kaynak.naturalWidth; h = kaynak.height || kaynak.naturalHeight;
    if (!(w > 0 && h > 0)) throw Error('Fotoğraf okunamadı');
    const k = Math.min(1, BOYUT / Math.max(w, h)), c = document.createElement('canvas');
    c.width = Math.round(w * k); c.height = Math.round(h * k);
    c.getContext('2d').drawImage(kaynak, 0, 0, c.width, c.height);
    if (kaynak.close) kaynak.close();
    return c.toDataURL('image/jpeg', KALITE);
  }

  function mount(M, ui) {
    const $ = id => document.getElementById(id);
    let secili = null, taslak = null;                // secili: { f, l, key }
    const kartlar = () => (M.project.cbsLocal && M.project.cbsLocal.cards) || {};
    function objeAdi(o) {
      const p = o.f.properties || {};
      return p.name || o.f.name || p.ad || (p.cbsTablo ? p.cbsTablo + ' #' + p.cbsId : '') || (TUR[o.f.type] || o.f.type);
    }
    function liste() {
      const K = kartlar(), satir = [];
      for (const l of M.project.layers) for (const f of l.features) {
        const k = anahtar(M.project, f), c = K[k]; if (!c) continue;
        satir.push(`<button class="env-satir" data-env="${kac(f.id)}"><b>${kac(c.name || objeAdi({ f, l }))}</b><small>${kac(l.name)}${c.status ? ' · ' + kac(c.status) : ''}${(c.photos || []).length ? ' · ' + c.photos.length + ' fotoğraf' : ''}</small></button>`);
      }
      $('env-liste').innerHTML = satir.length ? satir.join('') : '<div class="mini-not">Bu projede henüz envanter kartı yok.</div>';
      $('env-sayi').textContent = satir.length ? satir.length + ' kart' : '';
    }
    function form() {
      const var_ = !!secili;
      $('env-form').hidden = !var_; $('env-bos').hidden = var_; $('env-alt-cubuk').hidden = !var_;
      if (!var_) { liste(); return; }
      const p = secili.f.properties || {};
      $('env-baslik').textContent = objeAdi(secili);
      $('env-alt').textContent = (TUR[secili.f.type] || secili.f.type) + ' · ' + secili.l.name + (p.cbsTablo ? ' · CBS ' + p.cbsTablo + ' #' + p.cbsId : ' · CBS kaydı değil (masaüstünde "CBS\'e Gönder" ile eklenebilir)');
      for (const k of ['name', 'material', 'year', 'status', 'owner', 'notes']) $('env-' + k).value = taslak[k] == null ? '' : taslak[k];
      fotolar(); bakimlar();
    }
    function fotolar() {
      const P = taslak.photos || [];
      $('env-fotolar').innerHTML = P.map((f, i) => `<figure><img src="${kac(f.data)}" alt="${kac(f.name)}"><button class="env-sil" data-foto="${i}" aria-label="Fotoğrafı kaldır">✕</button></figure>`).join('');
      $('env-foto-not').textContent = P.length + ' / ' + EN_COK + ' fotoğraf';
      $('env-kamera').disabled = $('env-galeri').disabled = P.length >= EN_COK;
    }
    function bakimlar() {
      $('env-bakim-liste').innerHTML = (taslak.maintenance || []).map((m, i) => `<li><b>${kac(m.date)}</b> ${kac(m.note)} <button class="env-sil" data-bakim="${i}" aria-label="Kaldır">✕</button></li>`).join('');
    }
    function oku() { for (const k of ['name', 'material', 'year', 'status', 'owner', 'notes']) taslak[k] = $('env-' + k).value; }
    function ac(o) {
      if (!o) return;
      const key = anahtar(M.project, o.f), eski = kartlar()[key];
      secili = { f: o.f, l: o.l, key };
      taslak = JSON.parse(JSON.stringify(Object.assign({ name: objeAdi(o), material: '', year: '', status: '', owner: '', notes: '', photos: [], maintenance: [] }, eski || {})));
      M.kip = 'gez'; $('env-secim').hidden = true;
      form(); ui.panel('s-envanter', true);
    }
    function kaydet() {
      if (!secili) return false;
      oku();
      const P = M.project; P.cbsLocal = P.cbsLocal || {}; P.cbsLocal.cards = P.cbsLocal.cards || {};
      const kart = Object.assign({}, taslak, { year: taslak.year === '' ? '' : taslak.year, updated: new Date().toISOString(), sahadan: true });
      P.cbsLocal.cards[secili.key] = kart;
      M.degisti = true; if (M.kaydetOtomatik) M.kaydetOtomatik();
      ui.message('Envanter kartı kaydedildi: ' + (kart.name || '') + ((kart.photos || []).length ? ' · ' + kart.photos.length + ' fotoğraf' : ''));
      return true;
    }
    async function fotoEkle(dosyalar) {
      for (const d of Array.from(dosyalar || [])) {
        if ((taslak.photos || []).length >= EN_COK) { ui.message('Kartta en çok ' + EN_COK + ' fotoğraf olabilir'); break; }
        try {
          $('env-foto-not').textContent = 'Fotoğraf hazırlanıyor…';
          const data = await kucult(d);
          taslak.photos.push({ name: (d.name && !/^image\.\w+$/.test(d.name) ? d.name.replace(/\.[^.]+$/, '') : 'Saha ' + new Date().toLocaleString('tr-TR').replace(/[/:]/g, '.')) + '.jpg', data, date: new Date().toISOString() });
        } catch (e) { ui.message(e.message); }
      }
      fotolar();
    }
    // Arayüz
    $('d-envanter').onclick = () => { if (!secili) liste(); form(); ui.panel('s-envanter', true); };
    $('env-sec').onclick = () => { M.kip = 'envanter'; ui.panel('s-envanter', false); $('env-secim').hidden = false; };
    $('env-secim-iptal').onclick = () => { M.kip = 'gez'; $('env-secim').hidden = true; };
    $('env-kaydet').onclick = () => { if (kaydet()) { secili = null; taslak = null; form(); } };
    $('env-vazgec').onclick = () => { secili = null; taslak = null; form(); };
    $('env-kamera').onclick = () => $('env-kamera-dosya').click();
    $('env-galeri').onclick = () => $('env-galeri-dosya').click();
    for (const id of ['env-kamera-dosya', 'env-galeri-dosya']) $(id).onchange = async (e) => { await fotoEkle(e.target.files); e.target.value = ''; };
    $('env-fotolar').onclick = (e) => { const b = e.target.closest('[data-foto]'); if (!b) return; taslak.photos.splice(Number(b.dataset.foto), 1); fotolar(); };
    $('env-bakim-ekle').onclick = () => { const n = $('env-bakim-not').value.trim(); if (!n) { ui.message('Bakım notunu yazın'); return; } (taslak.maintenance = taslak.maintenance || []).unshift({ date: $('env-bakim-tarih').value || new Date().toISOString().slice(0, 10), note: n }); $('env-bakim-not').value = ''; bakimlar(); };
    $('env-bakim-liste').onclick = (e) => { const b = e.target.closest('[data-bakim]'); if (!b) return; taslak.maintenance.splice(Number(b.dataset.bakim), 1); bakimlar(); };
    $('env-liste').onclick = (e) => { const b = e.target.closest('[data-env]'); if (!b) return; for (const l of M.project.layers) { const f = l.features.find(x => String(x.id) === b.dataset.env); if (f) { ac({ f, l }); break; } } };
    $('env-bakim-tarih').value = new Date().toISOString().slice(0, 10);
    form();
    return { ac, kaydet, fotoEkle, secili: () => secili, sifirla: () => { secili = null; taslak = null; form(); }, anahtar: (f) => anahtar(M.project, f) };
  }

  root.HCEnvanter = { mount, anahtar, kucult };
})(window);
