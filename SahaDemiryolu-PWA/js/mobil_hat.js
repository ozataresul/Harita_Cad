/* HaritaCAD Saha — HAT APLİKASYONU ve KAZI KONTROLÜ (1.3.0, 21.11.2026)
   Seçilen hat (çizgi / çoklu doğru / alan kenarı) üzerinde güncel konumun kilometresi ve eksenden sağ / sol sapması.
   Tasarım kotları (öncelik sırasıyla):
     1. İçme suyu tasarımı — project.icmesuyu.tasarimlar[hatId].ist: arazi (z), boru ekseni (zb), hendek tabanı (zt)
     2. Kanalizasyon hesabı — project.atiksu: hattın bacalarının arazi ve taban (akış) kotları
     3. Hattın köşe kotları (Z)
   Ölçülen kot (Saha noktası panelindeki Z kaynağıyla) taban / eksen kotuyla karşılaştırılır: "0,12 m daha kazın". */
(function (root) {
  'use strict';

  /** Çizgi noktaları (çizgi, çoklu doğru, alan — alan kapalı halka) */
  function noktalar(f) {
    const g = f && f.geometry || {};
    if (f.type === 'line') return [{ x: g.x1, y: g.y1, z: g.z1 }, { x: g.x2, y: g.y2, z: g.z2 }];
    if (f.type === 'polyline') return (g.points || []).slice();
    if (f.type === 'polygon' || f.type === 'rectangle') { const p = (g.points || []).slice(); if (p.length > 2) p.push(p[0]); return p; }
    return [];
  }
  function uzunluk(p) { let t = 0; for (let i = 1; i < p.length; i++) t += Math.hypot(p[i].x - p[i - 1].x, p[i].y - p[i - 1].y); return t; }

  /**
   * Noktanın hat üzerindeki izdüşümü: s (baştan yatay mesafe), sapma (+ sağ, − sol; hattın yönüne bakarak),
   * ayak noktası, uzaklık; disarida: izdüşüm hattın başından önce / sonundan sonra.
   */
  function istasyon(p, q) {
    let en = null, kum = 0;
    for (let i = 1; i < p.length; i++) {
      const a = p[i - 1], b = p[i], dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy);
      if (!(L > 0)) continue;
      let t = ((q.x - a.x) * dx + (q.y - a.y) * dy) / (L * L);
      const ham = t; t = Math.max(0, Math.min(1, t));
      const fx = a.x + dx * t, fy = a.y + dy * t, d = Math.hypot(q.x - fx, q.y - fy);
      if (!en || d < en.uzaklik - 1e-9) {
        const capraz = (dx * (q.y - a.y) - dy * (q.x - a.x)) / L;      // + sol
        en = { s: kum + L * t, sapma: -capraz, uzaklik: d, ayak: { x: fx, y: fy }, i, disarida: (i === 1 && ham < 0) ? 'once' : (i === p.length - 1 && ham > 1) ? 'sonra' : '' };
      }
      kum += L;
    }
    if (en) en.toplam = kum;
    return en;
  }

  /** 1234.5 → "1+234.50" */
  function km(s) {
    if (!Number.isFinite(s)) return '—';
    const n = s < 0 ? '-' : '', c = Math.round(Math.abs(s) * 100), k = Math.floor(c / 100000);
    return n + k + '+' + ((c - k * 100000) / 100).toFixed(2).padStart(6, '0');
  }

  /** Doğrusal ara değer; aralık dışında null */
  function aradeger(satirlar, s, alan) {
    const r = satirlar.filter(o => Number.isFinite(o[alan]));
    if (!r.length || s < r[0].s - 1e-6 || s > r[r.length - 1].s + 1e-6) return null;
    for (let i = 1; i < r.length; i++) if (s <= r[i].s + 1e-9) {
      const a = r[i - 1], b = r[i], t = b.s > a.s ? (s - a.s) / (b.s - a.s) : 0;
      return a[alan] + (b[alan] - a[alan]) * Math.max(0, Math.min(1, t));
    }
    return r[r.length - 1][alan];
  }

  /** Hattın tasarım profili: { kaynak, satirlar:[{s, zemin, eksen, taban, cizgi}] } ya da null */
  function profil(P, f, p) {
    const sirala = (r) => r.filter(o => Number.isFinite(o.s)).sort((a, b) => a.s - b.s);
    // 1) İçme suyu tasarımı (istasyonlar çizim koordinatında; hatta izdüşürülür — ters yön de doğru eşleşir)
    const T = P && P.icmesuyu && P.icmesuyu.tasarimlar && (P.icmesuyu.tasarimlar[f.id] || P.icmesuyu.tasarimlar[String(f.id)]);
    if (T && Array.isArray(T.ist) && T.ist.length > 1) {
      const r = sirala(T.ist.filter(o => Number.isFinite(o.x) && Number.isFinite(o.y) && Number.isFinite(o.zb))
        .map(o => { const st = istasyon(p, o); return { s: st ? st.s : NaN, zemin: Number.isFinite(o.z) ? o.z : null, eksen: o.zb, taban: Number.isFinite(o.zt) ? o.zt : null }; }));
      if (r.length > 1) return { kaynak: 'İçme suyu tasarımı' + (T.ad ? ' · ' + T.ad : ''), tur: 'icmesuyu', satirlar: r, tabanVar: r.some(o => o.taban != null) };
    }
    // 2) Kanalizasyon hesabı: bu hattan üretilen boruların bacaları
    const A = P && P.atiksu, net = A && A.network;
    if (net && Array.isArray(net.pipes)) {
      const borular = net.pipes.filter(b => String(b.source) === String(f.id));
      if (borular.length) {
        const dugum = new Map((net.nodes || []).map(n => [n.id, n])), sonuc = new Map(((A.result && A.result.nodes) || []).map(n => [n.id, n]));
        const r = [], gorulen = new Set();
        for (const b of borular) for (const id of [b.from, b.to]) {
          if (gorulen.has(id)) continue; gorulen.add(id);
          const n = dugum.get(id); if (!n) continue;
          const sr = sonuc.get(id), taban = sr && Number.isFinite(sr.calculatedInvert) ? sr.calculatedInvert : Number.isFinite(n.invert) ? n.invert : null;
          const st = istasyon(p, n); r.push({ s: st ? st.s : NaN, zemin: Number.isFinite(n.ground) ? n.ground : null, taban, baca: id });
        }
        const rr = sirala(r);
        if (rr.length > 1 && rr.some(o => o.taban != null)) return { kaynak: 'Kanalizasyon hesabı (baca taban kotları)', tur: 'atiksu', satirlar: rr, tabanVar: true };
      }
    }
    // 3) Hattın köşe kotları
    if (p.some(o => Number.isFinite(o.z) && o.z !== 0)) {
      let s = 0; const r = p.map((o, i) => { if (i) s += Math.hypot(o.x - p[i - 1].x, o.y - p[i - 1].y); return { s, cizgi: Number.isFinite(o.z) ? o.z : null }; });
      return { kaynak: 'Hattın köşe kotları', tur: 'cizgi', satirlar: r, tabanVar: false };
    }
    return null;
  }

  /** Kazı yorumu: ölçülen − hedef; + ise kazılacak */
  function kaziYorum(olculen, hedef, tol) {
    if (!Number.isFinite(olculen) || !Number.isFinite(hedef)) return null;
    const d = olculen - hedef;
    if (Math.abs(d) <= tol) return { durum: 'tamam', d, metin: 'Taban kotunda ✓ (fark ' + (d * 100).toFixed(1) + ' cm)' };
    return d > 0 ? { durum: 'kaz', d, metin: d.toFixed(2) + ' m daha kazın' } : { durum: 'fazla', d, metin: (-d).toFixed(2) + ' m fazla kazılmış' };
  }

  function mount(M, ui) {
    const $ = id => document.getElementById(id);
    let aktif = null, adaylar = [];               // aktif: { f, p, profil, ters }
    const hatlar = () => {
      const r = [];
      for (const l of M.project.layers) if (l.visible !== false) for (const f of l.features)
        if (f.visible !== false && ['line', 'polyline', 'polygon', 'rectangle'].includes(f.type) && noktalar(f).length > 1) r.push({ f, l });
      return r;
    };
    function merkez() { return M.gps && Number.isFinite(M.gps.x) && root.HCGnss.fresh(M.gps) ? { x: M.gps.x, y: M.gps.y } : { x: M.viewport.centerX, y: M.viewport.centerY }; }
    function ad(o) {
      const p = o.f.properties || {}, isim = p.name || o.f.name || p.ad || (p.boru ? 'İçme suyu hattı' : p.atiksuId ? 'Kanalizasyon ' + p.atiksuId : '');
      return (isim ? isim + ' · ' : '') + o.l.name;
    }
    // Eşyükselti eğrileri, grid, pafta / antet çizgileri hat aplikasyonu için listelenmez (yalnız başka hat yoksa)
    const YARDIMCI = /^@|^(EĞRI|EGRI|EĞRİ|GRID|GRIDKOOR|KARELAJ|UCGEN|ÜÇGEN|PAFTA|ANTET|BASLIK|BAŞLIK|LEJANT|PLAN_LEJANT|CIZPEN|ÇİZPEN|DEGER)/i;
    function listele() {
      const q = merkez(), hepsi = hatlar(), asil = hepsi.filter(o => !YARDIMCI.test(o.l.name)), tum = asil.length ? asil : hepsi;
      for (const o of tum) { const st = istasyon(noktalar(o.f), q); o.uz = st ? st.uzaklik : Infinity; o.L = uzunluk(noktalar(o.f)); }
      tum.sort((a, b) => a.uz - b.uz);
      adaylar = tum.slice(0, 150);
      const s = $('hat-sec'); s.replaceChildren();
      for (const [i, o] of adaylar.entries()) { const op = document.createElement('option'); op.value = String(i); op.textContent = ad(o) + ' · ' + o.L.toFixed(1) + ' m · ' + (o.uz < 1e6 ? o.uz.toFixed(0) + ' m uzakta' : ''); s.append(op); }
      if (aktif) { const i = adaylar.findIndex(o => o.f === aktif.f); if (i >= 0) s.value = String(i); else s.selectedIndex = -1; }
      $('hat-say').textContent = tum.length ? tum.length + ' hat · en yakın ' + adaylar.length + ' listelendi' : 'Çizimde hat yok';
    }
    function sec(o) {
      if (!o) return false;
      const eksen = o.f.properties && o.f.properties.dmEksen || null;
      const p = noktalar(o.f), pr = eksen ? null : profil(M.project, o.f, p);
      aktif = { f: o.f, l: o.l, p, profil: pr, eksen };
      $('hat-km0').disabled = !!eksen; $('hat-ters').disabled = !!eksen; $('hat-kaldir').hidden = !eksen;
      $('hat-kaynak').textContent = eksen ? 'LandXML güzergah · ' + (eksen.profil ? 'kırmızı kot: ' + (eksen.profil.ad || 'boykesit') : 'boykesit yok') + (eksen.esitlik.length ? ' · ' + eksen.esitlik.length + ' istasyon eşitliği' : '') : pr ? 'Tasarım kotu: ' + pr.kaynak + (pr.tur === 'icmesuyu' && !pr.tabanVar ? ' (hendek tabanı yok — masaüstünde hattı yeniden tasarlayın)' : '') : 'Bu hatta tasarım kotu yok; yalnız km ve sapma gösterilir.';
      gecisListesi(); guncelle(); M.ciz(); return true;
    }
    function ayarlar() {
      const km0 = parseFloat(String($('hat-km0').value).replace(',', '.')), tol = parseFloat(String($('hat-tol').value).replace(',', '.'));
      return { km0: Number.isFinite(km0) ? km0 : 0, tol: Number.isFinite(tol) && tol > 0 ? tol / 100 : 0.05, ters: $('hat-ters').checked };
    }
    /** Güncel konumun hat bilgisi (test ve kayıt için de) */
    function olcum() {
      if (!aktif || !M.gps || !Number.isFinite(M.gps.x) || !root.HCGnss.fresh(M.gps)) return null;
      if (aktif.eksen) {
        const e = root.DMEksen.istasyon(aktif.eksen, M.gps); if (!e) return null;
        let z = null; try { z = M.fieldHeight().z; } catch (_) { z = null; }
        return { s: e.s, km: e.km, sapma: e.sapma, uzaklik: e.uzaklik, disarida: e.disarida, ayak: e.ayak, z, kot: e.kot, tur: e.tur, gecis: root.DMEksen.gecisDurum(aktif.eksen, e.s) };
      }
      const st = istasyon(aktif.p, M.gps); if (!st) return null;
      const a = ayarlar(), s = a.ters ? st.toplam - st.s : st.s, sapma = a.ters ? -st.sapma : st.sapma;
      const r = { s: st.s, km: a.km0 + s, sapma, uzaklik: st.uzaklik, disarida: st.disarida, ayak: st.ayak };
      let z = null; try { z = M.fieldHeight().z; } catch (_) { z = null; }
      r.z = z;
      if (aktif.profil) {
        const S = aktif.profil.satirlar;
        r.zemin = aradeger(S, st.s, 'zemin'); r.eksen = aradeger(S, st.s, 'eksen'); r.taban = aradeger(S, st.s, 'taban'); r.cizgi = aradeger(S, st.s, 'cizgi');
        r.kazi = kaziYorum(z, r.taban, a.tol);
        if (Number.isFinite(r.zemin) && Number.isFinite(r.taban)) r.derinlik = r.zemin - r.taban;
      }
      return r;
    }
    const m1 = (v) => (v < 0 ? '−' : '') + Math.abs(v).toFixed(v >= 100 || v <= -100 ? 0 : 1) + ' m';
    /** "Önceki / Sonraki PO-PF" ve parabol içindeysen kalan uzunluk */
    function gecisSatirlari(g, disarida) {
      const s = [], et = (n) => n.etiket + ' ' + km(n.km);
      if (g.icinde && !disarida) s.push(g.icinde.sepet ? 'Sepet kulpu parabolü içinde · çıkışa ' + m1(g.icinde.kalan) + ' kaldı'
        : 'Parabol içinde: ' + g.icinde.girisEt + ' → ' + g.icinde.cikisEt + ' · ' + g.icinde.cikisEt + "'ye " + m1(g.icinde.kalan) + ' kaldı');
      if (g.onceki) s.push('Önceki ' + et(g.onceki) + ' · ' + m1(-g.onceki.mesafe));
      if (g.sonraki) s.push('Sonraki ' + et(g.sonraki) + ' · +' + m1(g.sonraki.mesafe));
      return s;
    }
    /** Güzergahın tüm PO/PF noktaları: listeden dokununca haritada o noktaya gidilir */
    function gecisListesi() {
      const kutu = $('hat-gecis-kutu'), liste = $('hat-gecis-liste');
      liste.replaceChildren();
      const nk = aktif && aktif.eksen ? root.DMEksen.gecisNoktalari(aktif.eksen).noktalar : [];
      kutu.hidden = !nk.length;
      nk.forEach((n, i) => {
        const b = document.createElement('button'); b.className = 'dugme gecis-nokta'; b.dataset.i = String(i);
        b.textContent = n.etiket + '  ·  Km ' + km(n.km); liste.appendChild(b);
      });
    }
    function git(i) {
      const n = aktif && aktif.eksen && root.DMEksen.gecisNoktalari(aktif.eksen).noktalar[i]; if (!n) return;
      const q = root.DMEksen.nokta(aktif.eksen, n.s); if (ui.takipKapat) ui.takipKapat();
      M.viewport.centerX = q.x; M.viewport.centerY = q.y; if (M.viewport.zoom < 1.5) M.viewport.zoom = 1.5;
      ui.panel('s-aplikasyon', false); M.ciz(); ui.message(n.etiket + ' · Km ' + km(n.km));
    }
    function guncelle() {
      const kutu = $('hat-ozet');
      kutu.hidden = !aktif || !M.hatAcik;
      if (!aktif) { $('hat-bilgi').textContent = 'Listeden ya da ekrandan bir hat seçin.'; return; }
      if (!M.project.layers.some(l => l.features.includes(aktif.f)) || (aktif.l && aktif.l.visible === false)) { aktif = null; kutu.hidden = true; return; }
      const r = olcum(), ok = $('hat-ok');
      if (!r) {
        $('hat-km').textContent = 'Km —'; $('hat-sapma').textContent = M.crs ? 'Güncel konum bekleniyor' : 'Önce koordinat sistemi seçin';
        $('hat-z').textContent = ''; kutu.dataset.durum = 'bekle'; ok.textContent = '•';
        $('hat-bilgi').textContent = $('hat-sapma').textContent; return;
      }
      $('hat-km').textContent = 'Km ' + km(r.km) + (r.disarida === 'once' ? ' · hattın başından önce' : r.disarida === 'sonra' ? ' · hattın sonundan sonra' : '');
      const yan = Math.abs(r.sapma) < 0.005 ? 'eksende' : (r.sapma > 0 ? 'SAĞ' : 'SOL');
      $('hat-sapma').textContent = 'Ofset ' + Math.abs(r.sapma).toFixed(2) + ' m ' + yan + ' (±' + root.HCGnss.precision(M.gps.dog) + ')' + (M.gps.provider === 'network' ? ' · AĞ KONUMU, güvenilmez' : '');
      ok.textContent = Math.abs(r.sapma) < 0.005 ? '●' : r.sapma > 0 ? '⟵' : '⟶';     // eksene dönmek için gidilecek yön
      const satir = [];
      if (aktif.eksen) {
        satir.push(aktif.eksen.ad + ' · ' + ({ L: 'aliyman', C: 'kurp', S: 'geçiş eğrisi' })[r.tur]);
        if (Number.isFinite(r.kot)) satir.push('Kırmızı kot ' + r.kot.toFixed(3) + (Number.isFinite(r.z) ? ' · GPS Z farkı ' + (r.z - r.kot).toFixed(1) + ' m (yaklaşık)' : ''));
      } else if (Number.isFinite(r.z)) satir.push('Ölçülen Z ' + r.z.toFixed(3));
      if (Number.isFinite(r.zemin)) satir.push('Proje arazi ' + r.zemin.toFixed(3));
      if (Number.isFinite(r.eksen)) satir.push('Boru ekseni ' + r.eksen.toFixed(3));
      if (Number.isFinite(r.taban)) satir.push((aktif.profil.tur === 'atiksu' ? 'Boru akış (taban) ' : 'Hendek tabanı ') + r.taban.toFixed(3));
      if (Number.isFinite(r.derinlik)) satir.push('Tasarım derinliği ' + r.derinlik.toFixed(2) + ' m');
      if (Number.isFinite(r.cizgi)) satir.push('Hat kotu ' + r.cizgi.toFixed(3) + (Number.isFinite(r.z) ? ' · ΔZ ' + (r.z - r.cizgi).toFixed(3) : ''));
      const gs = r.gecis ? gecisSatirlari(r.gecis, r.disarida) : [];
      $('hat-gecis').textContent = gs.join('\n'); $('hat-gecis').hidden = !gs.length;
      $('hat-z').textContent = satir.join(' · ');
      $('hat-kazi').textContent = r.kazi ? r.kazi.metin : (Number.isFinite(r.taban) && !Number.isFinite(r.z) ? 'Ölçülen Z yok — Saha noktası panelinden Z kaynağını seçin' : '');
      kutu.dataset.durum = r.kazi ? r.kazi.durum : 'yol';
      $('hat-bilgi').textContent = $('hat-km').textContent + '\n' + $('hat-sapma').textContent + (gs.length ? '\n' + gs.join('\n') : '') + '\n' + satir.join('\n') + (r.kazi ? '\n' + r.kazi.metin : '');
    }
    function ciz() {
      if (!aktif || !M.hatAcik) return;
      const ctx = M.viewport.ctx, vp = M.viewport, T = root.HCTema, renk = T ? T.renk('#ff9f1a', '#c25e00') : '#ff9f1a';
      ctx.save(); ctx.setTransform(vp.dpr, 0, 0, vp.dpr, 0, 0);
      ctx.strokeStyle = renk; ctx.lineWidth = 5; ctx.globalAlpha = 0.55; ctx.beginPath();
      aktif.p.forEach((q, i) => { const s = vp.worldToScreen(q.x, q.y); if (i) ctx.lineTo(s.x, s.y); else ctx.moveTo(s.x, s.y); }); ctx.stroke();
      ctx.globalAlpha = 1; ctx.fillStyle = renk;
      if (!aktif.eksen) {
        const a = ayarlar(), bas = a.ters ? aktif.p[aktif.p.length - 1] : aktif.p[0], b0 = vp.worldToScreen(bas.x, bas.y);
        ctx.beginPath(); ctx.arc(b0.x, b0.y, 6, 0, 2 * Math.PI); ctx.fill();
        ctx.font = 'bold 12px sans-serif'; ctx.fillText('Km ' + km(a.km0), b0.x + 9, b0.y - 8);
      }
      const r = olcum();
      if (r) {
        const g = vp.worldToScreen(M.gps.x, M.gps.y), f = vp.worldToScreen(r.ayak.x, r.ayak.y);
        ctx.strokeStyle = renk; ctx.lineWidth = 2; ctx.setLineDash([6, 4]); ctx.beginPath(); ctx.moveTo(g.x, g.y); ctx.lineTo(f.x, f.y); ctx.stroke(); ctx.setLineDash([]);
        ctx.beginPath(); ctx.arc(f.x, f.y, 5, 0, 2 * Math.PI); ctx.fill();
      }
      ctx.restore();
    }
    let elleKapali = false;
    /** Konum geldikçe en yakın LandXML güzergahını seçer (2 m pay: yan yana hatlarda gidip gelmesin) */
    function otomatik() {
      if (elleKapali || !$('hat-oto').checked || !M.gps || !Number.isFinite(M.gps.x) || (aktif && !aktif.eksen && M.hatAcik)) return;
      const liste = hatlar().filter(o => o.f.properties && o.f.properties.dmEksen);
      if (!liste.length) return;
      let en = null;
      for (const o of liste) { const r = root.DMEksen.istasyon(o.f.properties.dmEksen, M.gps); if (r && (!en || r.uzaklik < en.u)) en = { o, u: r.uzaklik }; }
      if (!en) return;
      if (aktif && aktif.eksen && aktif.f !== en.o.f) { const r = root.DMEksen.istasyon(aktif.eksen, M.gps); if (r && r.uzaklik - en.u < 2) en = { o: { f: aktif.f, l: aktif.l } }; }
      if (!aktif || aktif.f !== en.o.f) { sec(en.o); listele(); }
      if (!M.hatAcik) { M.hatAcik = true; guncelle(); M.ciz(); }
    }
    function eksenYuklendi() {
      elleKapali = false; aktif = null; $('hat-oto').checked = true; listele(); mod('hat');
      const o = adaylar.find(a => a.f.properties && a.f.properties.dmEksen); if (!o) return;
      sec(o); M.hatAcik = true; otomatik(); guncelle(); M.ciz();
    }
    function ac() { elleKapali = false; M.hatAcik = true; const b = $('crs-oneri'); if (b && !b.dataset.crs) b.hidden = true; if (M.tracker && M.tracker.id == null) ui.startGPS(); guncelle(); M.ciz(); }
    function kapat() { M.hatAcik = false; aktif = null; elleKapali = true; gecisListesi(); guncelle(); M.ciz(); }
    function pick(yer) {
      if (M.kip !== 'hat') return;
      let en = null, enUz = 26;
      for (const o of hatlar()) { let u; try { u = o.f.distanceToScreenPoint(yer, M.viewport); } catch (_) { continue; } if (u != null && u < enUz) { enUz = u; en = o; } }
      if (!en) { $('hat-secim-mesaj').textContent = 'Yakında hat yok. Yakınlaştırıp hattın üzerine dokunun.'; return; }
      M.kip = 'gez'; $('hat-secim').hidden = true; $('hat-oto').checked = false; sec(en); listele(); ac(); ui.message('Hat seçildi: ' + ad(en));
    }
    // Arayüz
    $('apl-mod-nokta').onclick = () => mod('nokta');
    $('apl-mod-hat').onclick = () => mod('hat');
    function mod(m) {
      $('apl-nokta-alan').hidden = m !== 'nokta'; $('apl-hat-alan').hidden = m !== 'hat';
      $('apl-mod-nokta').classList.toggle('etkin', m === 'nokta'); $('apl-mod-hat').classList.toggle('etkin', m === 'hat');
      $('apl-mod-nokta').setAttribute('aria-pressed', String(m === 'nokta')); $('apl-mod-hat').setAttribute('aria-pressed', String(m === 'hat'));
      if (m === 'hat') listele();
    }
    $('hat-gecis-liste').addEventListener('click', e => { const b = e.target.closest('.gecis-nokta'); if (b) git(+b.dataset.i); });
    $('hat-sec').onchange = () => { $('hat-oto').checked = false; sec(adaylar[Number($('hat-sec').value)]); };
    $('hat-oto').onchange = () => { if ($('hat-oto').checked) { elleKapali = false; aktif = null; otomatik(); listele(); } };
    $('hat-kaldir').onclick = () => {
      if (!aktif || !aktif.eksen || !root.confirm(aktif.eksen.ad + ' güzergahı kaldırılsın mı?')) return;
      const l = M.project.layers.find(x => x.features.includes(aktif.f)); if (!l) return;
      l.features.splice(l.features.indexOf(aktif.f), 1); aktif = null; gecisListesi(); M.eksenSakla(); M.katmanlariTazele(); M.kaydetOtomatik(); listele(); guncelle(); M.ciz(); ui.message('Güzergah kaldırıldı');
    };
    $('hat-ekrandan').onclick = () => {
      if (!M.crs) { ui.panel('s-gps', true); ui.message('Önce çizimin koordinat sistemini seçin'); return; }
      M.kip = 'hat'; ui.panel('s-aplikasyon', false); $('hat-secim').hidden = false; $('hat-secim-mesaj').textContent = 'Hattın üzerine dokunun. Kaydırıp yakınlaştırabilirsiniz.';
    };
    $('hat-secim-iptal').onclick = () => { M.kip = 'gez'; $('hat-secim').hidden = true; };
    for (const id of ['hat-km0', 'hat-tol', 'hat-ters']) $(id).addEventListener('input', () => { guncelle(); M.ciz(); });
    $('hat-baslat').onclick = () => {
      if (!aktif && !sec(adaylar[Number($('hat-sec').value)])) { ui.message('Önce bir hat seçin'); return; }
      if (!M.crs) { ui.panel('s-gps', true); ui.message('Önce çizimin koordinat sistemini seçin'); return; }
      if (M.parcel) M.parcel.reset();
      ac(); ui.panel('s-aplikasyon', false); ui.message('Hat aplikasyonu: ' + ad(aktif));
    };
    $('hat-durdur').onclick = () => { kapat(); ui.panel('s-aplikasyon', false); ui.message('Hat aplikasyonu kapatıldı'); };
    $('hat-kapat-hizli').onclick = () => $('hat-durdur').click();
    $('hat-nokta').onclick = () => {
      const r = olcum(); if (!r) { ui.message('Güncel konum bekleniyor'); return; }
      const ek = { hatKm: +r.km.toFixed(3), hatKmMetin: km(r.km), hatSapma: +r.sapma.toFixed(3), hatAdi: ad({ f: aktif.f, l: aktif.l }) };
      if (Number.isFinite(r.taban)) Object.assign(ek, { tasarimTaban: +r.taban.toFixed(3), kaziFarki: r.kazi ? +r.kazi.d.toFixed(3) : null });
      if (M.noktaAl(ek)) ui.message('Km ' + km(r.km) + ' noktası alındı');
    };
    setInterval(guncelle, 1000);
    return { draw: ciz, pick, update: guncelle, olcum, sec: (f) => { const o = hatlar().find(x => x.f === f); if (o) $('hat-oto').checked = false; listele(); const ok = sec(o); if (ok) mod('hat'); return ok; }, otomatik, eksenYuklendi, listele, mod, kapat, aktif: () => aktif };
  }

  root.HCHat = { mount, istasyon, km, profil, aradeger, kaziYorum, noktalar };
})(window);
