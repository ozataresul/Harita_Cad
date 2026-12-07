/* SAHA DEMİRYOLU — GÜZERGAH (EKSEN) MOTORU ve LandXML OKUYUCU (28.11.2026)
   Koordinatlar çizim birimindedir: x = sağa (Y, doğu), y = yukarı (X, kuzey).
   Elemanlar: L doğru · C kurp (daire yayı) · S geçiş eğrisi (klotoid, bloss, sinüs, kosinüs).
   İstasyon: iç istasyon = alignment staStart + hat boyunca mesafe; gösterilen km = istasyon eşitlikleri uygulanmış değer.
   Sapma: istasyon artış yönüne bakarken + SAĞ, − SOL. */
(function (root) {
  'use strict';
  const TAU = 2 * Math.PI;
  const norm = (a) => ((a % TAU) + TAU) % TAU;
  const hyp = Math.hypot;

  /* ---------------- geçiş eğrisi ---------------- */
  // eğrilik: k(t) = k0 + (k1-k0)·f(t), t = s/L.   F = f'nin integrali.
  const EGRI = {
    clothoid: { F: t => t * t / 2 },
    bloss: { F: t => t * t * t - t * t * t * t / 2 },
    sinusoid: { F: t => t * t / 2 + (Math.cos(TAU * t) - 1) / (TAU * TAU) },
    cosine: { F: t => t / 2 - Math.sin(Math.PI * t) / TAU }
  };
  function egriTuru(ad) {
    const a = String(ad || 'clothoid').toLowerCase();
    if (a.includes('bloss')) return { tur: 'bloss', tam: true };
    if (a.includes('sinehalf') || a.includes('cosine')) return { tur: 'cosine', tam: true };
    if (a.includes('sinewave') || a.includes('japanese')) return { tur: 'cosine', tam: false };
    if (a.includes('sinus')) return { tur: 'sinusoid', tam: true };
    return { tur: 'clothoid', tam: a === 'clothoid' };
  }

  const onbellek = new WeakMap();
  /** Geçiş eğrisi örnekleri: [{s,x,y,a}] — başı ve sonu dosyadaki noktalara oturtulmuş. */
  function ornekle(e) {
    let r = onbellek.get(e);
    if (r) return r;
    const E = EGRI[e.tur] || EGRI.clothoid, L = e.Lad, dk = e.k1 - e.k0;
    const aci = (s) => L * (e.k0 * (s / L) + dk * E.F(s / L));
    const n = Math.min(6000, Math.max(60, Math.ceil(L / 0.5))), h = L / n;
    const yerel = [{ s: 0, x: 0, y: 0, a: 0 }];
    let x = 0, y = 0;
    for (let i = 1; i <= n; i++) {
      const s0 = (i - 1) * h, a0 = aci(s0), am = aci(s0 + h / 2), a1 = aci(s0 + h);
      x += h / 6 * (Math.cos(a0) + 4 * Math.cos(am) + Math.cos(a1));
      y += h / 6 * (Math.sin(a0) + 4 * Math.sin(am) + Math.sin(a1));
      yerel.push({ s: i * h, x, y, a: a1 });
    }
    const kirisY = hyp(x, y), kirisV = hyp(e.x1 - e.x0, e.y1 - e.y0);
    const don = Math.atan2(e.y1 - e.y0, e.x1 - e.x0) - Math.atan2(y, x), olc = kirisY > 0 ? kirisV / kirisY : 1;
    const c = Math.cos(don) * olc, sn = Math.sin(don) * olc;
    r = yerel.map(p => ({ s: p.s, x: e.x0 + p.x * c - p.y * sn, y: e.y0 + p.x * sn + p.y * c, a: p.a + don }));
    r.fark = Math.abs(kirisV - kirisY);
    onbellek.set(e, r);
    return r;
  }

  /* ---------------- eleman üzerinde nokta / izdüşüm ---------------- */
  function elemanNokta(e, s) {
    s = Math.max(0, Math.min(e.L, s));
    if (e.t === 'L') {
      const t = e.L > 0 ? s / e.L : 0, a = Math.atan2(e.y1 - e.y0, e.x1 - e.x0);
      return { x: e.x0 + (e.x1 - e.x0) * t, y: e.y0 + (e.y1 - e.y0) * t, a };
    }
    if (e.t === 'C') {
      const yon = Math.sign(e.sweep) || 1, q = e.a0 + yon * s / e.r;
      return { x: e.cx + e.r * Math.cos(q), y: e.cy + e.r * Math.sin(q), a: q + yon * Math.PI / 2 };
    }
    const p = ornekle(e), u = s / e.L * e.Lad, h = e.Lad / (p.length - 1);
    const i = Math.max(0, Math.min(p.length - 2, Math.floor(u / h))), t = (u - p[i].s) / h;
    return { x: p[i].x + (p[i + 1].x - p[i].x) * t, y: p[i].y + (p[i + 1].y - p[i].y) * t, a: p[i].a + (p[i + 1].a - p[i].a) * t };
  }

  function elemanIzdusum(e, q) {
    let s;
    if (e.t === 'L') {
      const dx = e.x1 - e.x0, dy = e.y1 - e.y0, L2 = dx * dx + dy * dy;
      s = L2 > 0 ? Math.max(0, Math.min(1, ((q.x - e.x0) * dx + (q.y - e.y0) * dy) / L2)) * e.L : 0;
    } else if (e.t === 'C') {
      const yon = Math.sign(e.sweep) || 1, d = norm(yon * (Math.atan2(q.y - e.cy, q.x - e.cx) - e.a0)), sw = Math.abs(e.sweep);
      if (d <= sw) s = d * e.r;
      else {
        const b = elemanNokta(e, 0), son = elemanNokta(e, e.L);
        s = hyp(q.x - b.x, q.y - b.y) <= hyp(q.x - son.x, q.y - son.y) ? 0 : e.L;
      }
    } else {
      const p = ornekle(e); let en = Infinity; s = 0;
      for (let i = 1; i < p.length; i++) {
        const a = p[i - 1], b = p[i], dx = b.x - a.x, dy = b.y - a.y, L2 = dx * dx + dy * dy;
        const t = L2 > 0 ? Math.max(0, Math.min(1, ((q.x - a.x) * dx + (q.y - a.y) * dy) / L2)) : 0;
        const d = hyp(q.x - a.x - dx * t, q.y - a.y - dy * t);
        if (d < en) { en = d; s = (a.s + (b.s - a.s) * t) / e.Lad * e.L; }
      }
      for (let i = 0; i < 4; i++) {              // gerçek teğete dik oturt (kiriş yaklaşıklığı büyük ofsette cm yapar)
        const f = elemanNokta(e, s);
        s = Math.max(0, Math.min(e.L, s + (q.x - f.x) * Math.cos(f.a) + (q.y - f.y) * Math.sin(f.a)));
      }
    }
    const f = elemanNokta(e, s);
    return { s, ayak: { x: f.x, y: f.y }, a: f.a, uzaklik: hyp(q.x - f.x, q.y - f.y) };
  }

  const toplamBoy = (def) => def.el.length ? def.el[def.el.length - 1].s0 + def.el[def.el.length - 1].L : 0;

  /** İç istasyon → gösterilen km (istasyon eşitlikleri) */
  function kmDegeri(def, ic) {
    let r = ic;
    for (const q of def.esitlik || []) if (ic >= q.ic - 1e-9) r = q.ileri + (q.azalan ? -1 : 1) * (ic - q.ic);
    return r;
  }

  /** Noktanın eksene göre durumu */
  function istasyon(def, q) {
    let en = null, no = -1;
    for (let i = 0; i < def.el.length; i++) {
      const r = elemanIzdusum(def.el[i], q);
      if (!en || r.uzaklik < en.uzaklik - 1e-7) { en = r; no = i; }
    }
    if (!en) return null;
    const e = def.el[no], s = e.s0 + en.s, toplam = toplamBoy(def);
    const tx = Math.cos(en.a), ty = Math.sin(en.a), dx = q.x - en.ayak.x, dy = q.y - en.ayak.y;
    const capraz = tx * dy - ty * dx, boyuna = tx * dx + ty * dy;           // + sol
    const disarida = (s <= 1e-6 && boyuna < -1e-4) ? 'once' : (s >= toplam - 1e-6 && boyuna > 1e-4) ? 'sonra' : '';
    const ic = def.bas + s;
    return { s, ic, km: kmDegeri(def, ic), sapma: -capraz, uzaklik: en.uzaklik, ayak: en.ayak, a: en.a, disarida, toplam, eleman: no, tur: e.t, kot: kot(def, ic) };
  }

  function nokta(def, s) {
    for (let i = 0; i < def.el.length; i++) {
      const e = def.el[i];
      if (s <= e.s0 + e.L + 1e-9 || i === def.el.length - 1) return elemanNokta(e, s - e.s0);
    }
    return null;
  }

  /** Boykesit (kırmızı kot) — iç istasyonda; kapsam dışında null */
  function kot(def, sta) {
    const P = def.profil && def.profil.pvi;
    if (!P || P.length < 2 || sta < P[0].s - 1e-6 || sta > P[P.length - 1].s + 1e-6) return null;
    const egim = (a, b) => (b.z - a.z) / (b.s - a.s);
    for (let i = 1; i < P.length - 1; i++) {                               // düşey kurplar (parabol)
      const v = P[i], L1 = v.L1 || 0, L2 = v.L2 || 0;
      if (!(L1 + L2 > 0) || sta < v.s - L1 || sta > v.s + L2) continue;
      const g1 = egim(P[i - 1], v), g2 = egim(v, P[i + 1]), A = g2 - g1;
      if (Math.abs(L1 - L2) < 1e-6) { const x = sta - (v.s - L1); return v.z - g1 * L1 + g1 * x + A * x * x / (2 * (L1 + L2)); }
      const e = A * L1 * L2 / (2 * (L1 + L2));
      if (sta <= v.s) { const x = sta - (v.s - L1); return v.z - g1 * L1 + g1 * x + e * (x / L1) ** 2; }
      const x = (v.s + L2) - sta; return v.z + g2 * L2 - g2 * x + e * (x / L2) ** 2;
    }
    for (let i = 1; i < P.length; i++) if (sta <= P[i].s + 1e-9) return P[i - 1].z + egim(P[i - 1], P[i]) * (sta - P[i - 1].s);
    return P[P.length - 1].z;
  }

  /** Çizim için köşe listesi */
  function koseler(def) {
    const r = [];
    const ekle = (x, y) => { const s = r[r.length - 1]; if (!s || hyp(s.x - x, s.y - y) > 1e-4) r.push({ x, y }); };
    for (const e of def.el) {
      let adim = e.L;
      if (e.t === 'C') adim = Math.min(5, e.r * 2 * Math.acos(Math.max(-1, 1 - 0.005 / e.r)));
      if (e.t === 'S') adim = 2;
      const n = Math.max(1, Math.ceil(e.L / Math.max(adim, 0.05)));
      for (let i = 0; i <= n; i++) { const p = elemanNokta(e, e.L * i / n); ekle(p.x, p.y); }
    }
    return r;
  }

  /* ---------------- LandXML ---------------- */
  const cocuklar = (el, ad) => Array.from(el.children).filter(c => !ad || c.localName === ad);
  const ilk = (el, ad) => cocuklar(el, ad)[0] || null;
  const hepsi = (el, ad) => Array.from(el.getElementsByTagNameNS('*', ad));
  const sayi = (v) => v == null || String(v).trim() === '' ? NaN : /^[+]?inf/i.test(String(v).trim()) ? Infinity : Number(v);

  function landxml(metin) {
    const doc = new root.DOMParser().parseFromString(metin.replace(/^﻿/, ''), 'application/xml');
    if (doc.getElementsByTagName('parsererror').length) throw Error('XML dosyası bozuk ya da eksik');
    const kok = doc.documentElement;
    if (!kok || kok.localName !== 'LandXML') throw Error('Bu bir LandXML dosyası değil');
    const uyari = [];
    const metrik = hepsi(kok, 'Metric')[0], imp = hepsi(kok, 'Imperial')[0];
    let kat = 1;
    if (!metrik && imp) { kat = /survey/i.test(imp.getAttribute('linearUnit') || '') ? 1200 / 3937 : 0.3048; uyari.push('Dosya İngiliz biriminde; metreye çevrildi'); }

    // Nokta başvuruları
    const adli = new Map(), noktalar = [];
    const koord = (t) => {
      const v = String(t || '').trim().split(/\s+/).map(Number);
      if (v.length < 2 || !Number.isFinite(v[0]) || !Number.isFinite(v[1])) return null;
      return { x: v[1] * kat, y: v[0] * kat, z: Number.isFinite(v[2]) ? v[2] * kat : null };     // dosyada: Kuzey Doğu [Kot]
    };
    for (const grup of hepsi(kok, 'CgPoints')) for (const c of cocuklar(grup, 'CgPoint')) {
      const p = koord(c.textContent); if (!p) continue;
      p.ad = c.getAttribute('name') || c.getAttribute('oID') || ''; p.kod = c.getAttribute('code') || c.getAttribute('desc') || '';
      if (p.ad) adli.set(p.ad, p);
      noktalar.push(p);
    }
    const noktaAl = (el, ad) => {
      const c = ilk(el, ad); if (!c) return null;
      const ref = c.getAttribute('pntRef');
      return koord(c.textContent) || (ref && adli.get(ref)) || null;
    };

    const eksenler = [];
    let sira = 0;
    for (const al of hepsi(kok, 'Alignment')) {
      sira++;
      const ad = al.getAttribute('name') || 'Eksen ' + sira, cg = ilk(al, 'CoordGeom');
      if (!cg) { uyari.push(ad + ': yatay geometri yok, atlandı'); continue; }
      const def = { ad, bas: (sayi(al.getAttribute('staStart')) || 0) * kat, el: [], esitlik: [], profil: null, uyari: [] };
      let s = 0, hata = null, onceki = null;
      for (const g of cocuklar(cg)) {
        const eklenecek = [];
        const bas = noktaAl(g, 'Start'), son = noktaAl(g, 'End');
        if (g.localName === 'Line') {
          if (!bas || !son) { hata = 'doğru elemanında nokta eksik'; break; }
          eklenecek.push({ t: 'L', x0: bas.x, y0: bas.y, x1: son.x, y1: son.y, L: hyp(son.x - bas.x, son.y - bas.y) });
        } else if (g.localName === 'IrregularLine' || g.localName === 'Chain') {
          const v = ((ilk(g, 'PntList2D') || ilk(g, 'PntList3D') || {}).textContent || '').trim().split(/\s+/).map(Number);
          const adim = ilk(g, 'PntList3D') ? 3 : 2, p = [];
          if (bas) p.push(bas);
          for (let i = 0; i + 1 < v.length; i += adim) p.push({ x: v[i + 1] * kat, y: v[i] * kat });
          if (son) p.push(son);
          for (let i = 1; i < p.length; i++) eklenecek.push({ t: 'L', x0: p[i - 1].x, y0: p[i - 1].y, x1: p[i].x, y1: p[i].y, L: hyp(p[i].x - p[i - 1].x, p[i].y - p[i - 1].y) });
        } else if (g.localName === 'Curve') {
          if (!bas || !son) { hata = 'kurp elemanında nokta eksik'; break; }
          const cw = (g.getAttribute('rot') || '').toLowerCase() === 'cw';
          let m = noktaAl(g, 'Center');
          if (!m) {
            const r = sayi(g.getAttribute('radius')) * kat, dx = son.x - bas.x, dy = son.y - bas.y, d = hyp(dx, dy);
            if (!(r > 0) || !(d > 0) || d > 2 * r + 0.01) { hata = 'kurp merkezi hesaplanamadı'; break; }
            let h = Math.sqrt(Math.max(0, r * r - d * d / 4)) * (cw ? -1 : 1);
            if (sayi(g.getAttribute('delta')) > 180) h = -h;
            m = { x: (bas.x + son.x) / 2 - dy / d * h, y: (bas.y + son.y) / 2 + dx / d * h };
          }
          const r = hyp(bas.x - m.x, bas.y - m.y), a0 = Math.atan2(bas.y - m.y, bas.x - m.x), a1 = Math.atan2(son.y - m.y, son.x - m.x);
          const sw = cw ? -norm(a0 - a1) : norm(a1 - a0);
          if (!(r > 0) || sw === 0) { hata = 'geçersiz kurp'; break; }
          const rf = Math.abs(hyp(son.x - m.x, son.y - m.y) - r);
          if (rf > 0.02) def.uyari.push('Bir kurpta başlangıç ve bitiş yarıçapı ' + rf.toFixed(3) + ' m farklı');
          eklenecek.push({ t: 'C', cx: m.x, cy: m.y, r, a0, sweep: sw, L: r * Math.abs(sw) });
        } else if (g.localName === 'Spiral') {
          if (!bas || !son) { hata = 'geçiş eğrisinde nokta eksik'; break; }
          const L = sayi(g.getAttribute('length')) * kat, r0 = sayi(g.getAttribute('radiusStart')) * kat, r1 = sayi(g.getAttribute('radiusEnd')) * kat;
          const yon = (g.getAttribute('rot') || '').toLowerCase() === 'cw' ? -1 : 1;
          if (!(L > 0) || Number.isNaN(r0) || Number.isNaN(r1)) { hata = 'geçiş eğrisinde boy / yarıçap eksik'; break; }
          const k = (r) => (r > 0 && Number.isFinite(r)) ? yon / r : 0;
          const tur = egriTuru(g.getAttribute('spiType'));
          const e = { t: 'S', x0: bas.x, y0: bas.y, x1: son.x, y1: son.y, L, Lad: L, k0: k(r0), k1: k(r1), tur: tur.tur };
          const fark = ornekle(e).fark;
          if (!tur.tam) def.uyari.push('"' + g.getAttribute('spiType') + '" geçiş eğrisi yaklaşık hesaplandı (uç farkı ' + fark.toFixed(3) + ' m)');
          else if (fark > 0.02) def.uyari.push('Bir geçiş eğrisinde uç noktası ' + fark.toFixed(3) + ' m tutmuyor');
          eklenecek.push(e);
        } else if (g.localName === 'Feature') continue;
        else { hata = 'desteklenmeyen eleman: ' + g.localName; break; }
        for (const e of eklenecek) {
          if (!(e.L > 1e-6)) continue;
          const b = e.t === 'C' ? { x: e.cx + e.r * Math.cos(e.a0), y: e.cy + e.r * Math.sin(e.a0) } : { x: e.x0, y: e.y0 };
          if (onceki && hyp(b.x - onceki.x, b.y - onceki.y) > 0.05) def.uyari.push('Km ' + (def.bas + s).toFixed(1) + ' civarında elemanlar arasında ' + hyp(b.x - onceki.x, b.y - onceki.y).toFixed(3) + ' m boşluk');
          e.s0 = s; s += e.L; def.el.push(e);
          const u = elemanNokta(e, e.L); onceki = { x: u.x, y: u.y };
        }
      }
      if (hata || !def.el.length) { uyari.push(ad + ': ' + (hata || 'eleman yok') + ' — eksen açılmadı'); continue; }
      const boy = sayi(al.getAttribute('length')) * kat;
      if (Number.isFinite(boy) && Math.abs(boy - s) > 0.05) def.uyari.push('Dosyadaki boy ' + boy.toFixed(3) + ' m, hesaplanan ' + s.toFixed(3) + ' m');

      for (const q of cocuklar(al, 'StaEquation')) {
        const ileri = sayi(q.getAttribute('staAhead')) * kat;
        let ic = sayi(q.getAttribute('staInternal')) * kat;
        if (!Number.isFinite(ic)) {                    // iç istasyon yoksa geri km'den
          const geri = sayi(q.getAttribute('staBack')) * kat, onc = def.esitlik[def.esitlik.length - 1];
          ic = onc ? onc.ic + (geri - onc.ileri) * (onc.azalan ? -1 : 1) : geri;
        }
        if (Number.isFinite(ic) && Number.isFinite(ileri)) def.esitlik.push({ ic, ileri, azalan: (q.getAttribute('staIncrement') || '') === 'decreasing' });
      }
      def.esitlik.sort((a, b) => a.ic - b.ic);

      const pa = hepsi(al, 'ProfAlign')[0];
      if (pa) {
        const pvi = [];
        for (const v of cocuklar(pa)) {
          if (!['PVI', 'ParaCurve', 'CircCurve', 'UnsymParaCurve'].includes(v.localName)) continue;
          const t = v.textContent.trim().split(/\s+/).map(Number);
          if (!Number.isFinite(t[0]) || !Number.isFinite(t[1])) continue;
          const L = sayi(v.getAttribute('length')) * kat;
          const o = { s: t[0] * kat, z: t[1] * kat };
          if (v.localName === 'UnsymParaCurve') { o.L1 = sayi(v.getAttribute('lengthIn')) * kat || 0; o.L2 = sayi(v.getAttribute('lengthOut')) * kat || 0; }
          else if (L > 0) { o.L1 = o.L2 = L / 2; }       // dairesel düşey kurp parabolle hesaplanır (büyük yarıçapta fark milimetre altı)
          pvi.push(o);
        }
        pvi.sort((a, b) => a.s - b.s);
        const tekil = pvi.filter((o, i) => !i || o.s - pvi[i - 1].s > 1e-6);
        if (tekil.length > 1) def.profil = { ad: pa.getAttribute('name') || '', pvi: tekil };
        if (hepsi(al, 'ProfAlign').length > 1) def.uyari.push('Birden çok boykesit var; ilki kullanıldı (' + (pa.getAttribute('name') || 'adsız') + ')');
      }
      eksenler.push(def);
    }

    // Doğu / kuzey ters yazılmış dosya
    const orta = eksenler.length ? nokta(eksenler[0], 0) : noktalar[0];
    if (orta && orta.x > 3500000 && orta.x < 4900000 && orta.y > 100000 && orta.y < 900000)
      throw Error('Dosyada Doğu / Kuzey sırası ters görünüyor (LandXML sırası: Kuzey Doğu). Dosyayı üreten programdan yeniden dışa aktarın.');
    return { eksenler, noktalar, uyari, yuzey: hepsi(kok, 'Surface').length };
  }

  /* ---------------- PARABOL (GEÇİŞ EĞRİSİ) NOKTALARI: PO / PF ----------------
     Km artış yönünde, her geçiş eğrisinin girişi ve çıkışı işaretlenir. PO = parabolün sıfır eğrilikli (küçük eğrilikli) ucu,
     PF = büyük eğrilikli ucu; yani eğrilik ARTIYORSA giriş PO, çıkış PF; AZALIYORSA giriş PF, çıkış PO.
       aliymandan kurba          : PO … PF
       yay sonrası aliymana      : PF … PO
       sepet kulpu (kurp→kurp)   : arada kalan parabolün İKİ ucuna da PO-PF yazılır
       S kurbu (peş peşe)        : PF, PO-PO, PF   (aynı noktadaki iki etiket "-" ile birleşir) */
  function gecisNoktalari(def) {
    if (def._gecis) return def._gecis;
    const ham = [], araliklar = [];
    def.el.forEach((e, no) => {
      if (e.t !== 'S') return;
      const a0 = Math.abs(e.k0), a1 = Math.abs(e.k1), azalan = a1 < a0 - 1e-9;
      const sepet = a0 > 1e-12 && a1 > 1e-12;               // iki ucu da kurp: arada kalan parabol (sepet kulpu)
      const giris = sepet ? 'PO-PF' : azalan ? 'PF' : 'PO', cikis = sepet ? 'PO-PF' : azalan ? 'PO' : 'PF';
      ham.push({ s: e.s0, et: giris }); ham.push({ s: e.s0 + e.L, et: cikis });
      araliklar.push({ no, s0: e.s0, s1: e.s0 + e.L, giris, cikis, azalan, sepet });
    });
    ham.sort((a, b) => a.s - b.s);                       // kararlı sıralama: aynı noktada önce çıkış, sonra giriş
    const nk = [];
    for (const h of ham) {
      const son = nk[nk.length - 1];
      if (son && Math.abs(h.s - son.s) < 0.05) { son.etiket += '-' + h.et; son.birlesik = true; }
      else nk.push({ s: h.s, etiket: h.et });
    }
    for (const n of nk) { n.ic = def.bas + n.s; n.km = kmDegeri(def, n.ic); }
    for (const a of araliklar) {
      a.girisNokta = nk.find(n => Math.abs(n.s - a.s0) < 0.05);
      a.cikisNokta = nk.find(n => Math.abs(n.s - a.s1) < 0.05);
    }
    return (def._gecis = { noktalar: nk, araliklar });
  }

  /** s (hat boyunca mesafe) için: bir önceki / bir sonraki PO-PF noktası ve parabolün içinde olup olmadığı */
  function gecisDurum(def, s) {
    const { noktalar, araliklar } = gecisNoktalari(def);
    let onceki = null, sonraki = null;
    for (const n of noktalar) { if (n.s <= s + 1e-6) onceki = n; else { sonraki = n; break; } }
    const a = araliklar.find(x => s >= x.s0 - 1e-6 && s < x.s1 - 1e-6) || araliklar.find(x => s >= x.s0 - 1e-6 && s <= x.s1 + 1e-6) || null;
    return {
      onceki: onceki && { etiket: onceki.etiket, km: onceki.km, mesafe: s - onceki.s },
      sonraki: sonraki && { etiket: sonraki.etiket, km: sonraki.km, mesafe: sonraki.s - s },
      icinde: a && { sepet: a.sepet, girisEt: a.giris, cikisEt: a.cikis, giris: a.girisNokta, cikis: a.cikisNokta, kalan: a.s1 - s, gecen: s - a.s0 }
    };
  }

  /* ---------------- çizim üstü km işaretleri ---------------- */
  function kmYaz(v) {
    if (!Number.isFinite(v)) return '—';
    const n = v < 0 ? '-' : '', c = Math.round(Math.abs(v) * 100), k = Math.floor(c / 100000);
    return n + k + '+' + ((c - k * 100000) / 100).toFixed(2).padStart(6, '0');
  }

  function ciz(ctx, vp, def, renk) {
    const aralik = [20, 50, 100, 200, 500, 1000, 5000, 10000].find(a => a * vp.zoom >= 70) || 10000;
    const L = toplamBoy(def), g = vp.getVisibleBounds(), pay = 80 / vp.zoom;
    ctx.save(); ctx.setTransform(vp.dpr, 0, 0, vp.dpr, 0, 0);
    ctx.strokeStyle = renk; ctx.fillStyle = renk; ctx.lineWidth = 1.5; ctx.font = 'bold 11px sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    const parcalar = [{ s0: 0, k0: def.bas, yon: 1 }].concat((def.esitlik || []).map(q => ({ s0: q.ic - def.bas, k0: q.ileri, yon: q.azalan ? -1 : 1 })));
    let n = 0;
    parcalar.forEach((p, i) => {
      const s0 = Math.max(0, p.s0), s1 = Math.min(L, i + 1 < parcalar.length ? parcalar[i + 1].s0 : L);
      if (s1 < s0) return;
      const ka = p.k0 + p.yon * (s0 - p.s0), kb = p.k0 + p.yon * (s1 - p.s0);
      for (let k = Math.ceil(Math.min(ka, kb) / aralik - 1e-9) * aralik; k <= Math.max(ka, kb) + 1e-9 && n < 3000; k += aralik) {
        const s = p.s0 + p.yon * (k - p.k0), q = nokta(def, s); n++;
        if (q.x < g.minX - pay || q.x > g.maxX + pay || q.y < g.minY - pay || q.y > g.maxY + pay) continue;
        const e = vp.worldToScreen(q.x, q.y), nx = Math.sin(q.a), ny = Math.cos(q.a);       // ekranda sağ normal
        ctx.beginPath(); ctx.moveTo(e.x - nx * 6, e.y - ny * 6); ctx.lineTo(e.x + nx * 6, e.y + ny * 6); ctx.stroke();
        const t = kmYaz(k).replace(/\.00$/, ''), x = e.x + nx * 10 - (nx < -0.3 ? ctx.measureText(t).width : 0), y = e.y + ny * 12;
        ctx.save(); ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,.75)'; ctx.strokeText(t, x, y); ctx.restore(); ctx.fillText(t, x, y);
      }
    });
    // PO / PF işaretleri: eksenin SOLUNA, km etiketlerinin tersi yöne yazılır
    let sonEt = null;
    if (vp.zoom >= 0.05) for (const p of gecisNoktalari(def).noktalar) {          // çok uzaklaşınca (1 px > 20 m) hiç çizilmez
      const q = nokta(def, p.s);
      if (q.x < g.minX - pay || q.x > g.maxX + pay || q.y < g.minY - pay || q.y > g.maxY + pay) continue;
      const e = vp.worldToScreen(q.x, q.y), nx = Math.sin(q.a), ny = Math.cos(q.a);
      ctx.save(); ctx.fillStyle = '#ffd400'; ctx.strokeStyle = 'rgba(0,0,0,.85)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(e.x, e.y, 4.5, 0, TAU); ctx.fill(); ctx.stroke(); ctx.restore();
      if (sonEt && Math.hypot(e.x - sonEt.x, e.y - sonEt.y) < 70) continue;          // yazılar üst üste binmesin (nokta çizildi, yazı atlandı)
      sonEt = e;
      const t = p.etiket + ' ' + kmYaz(p.km), w = ctx.measureText(t).width, x = e.x - nx * 10 - (nx > 0.3 ? w : 0), y = e.y - ny * 12;
      ctx.save(); ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,.85)'; ctx.strokeText(t, x, y); ctx.fillStyle = '#ffd400'; ctx.fillText(t, x, y); ctx.restore();
    }
    ctx.restore();
  }

  root.DMEksen = { landxml, istasyon, nokta, elemanNokta, elemanIzdusum, ornekle, kot, kmDegeri, koseler, toplamBoy, kmYaz, ciz, gecisNoktalari, gecisDurum };
})(typeof window === 'undefined' ? globalThis : window);
