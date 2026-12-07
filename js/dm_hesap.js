/* Saha Demiryolu — Manuel dever çözücüsü ve tekayyüdat kayıp zaman hesabı.
   Formüller BBIS_V2_yeniarayuz_v3zd.py içindeki ManuelDeverModulu ve KayipZamanModulu ile birebirdir;
   birini değiştirirseniz ötekini de değiştirin. */
(function (root) {
  'use strict';
  /** Python f"{x:.nf}" ile aynı yuvarlama: tam yarım değerler çifte yuvarlanır (toFixed yukarı yuvarlar). */
  function pyF(x, n) {
    const y = x * Math.pow(2, n + 1);
    if (Number.isInteger(y) && Math.abs(y % 2) === 1) {
      const k = Math.pow(10, n); let a = Math.floor(Math.abs(x) * k);
      if (a % 2 === 1) a += 1;
      return (x < 0 ? '-' : '') + (a / k).toFixed(n);
    }
    const s = x.toFixed(n);
    return Object.is(x, -0) ? '-' + s : s;
  }
  const sinirla = (v, a, b) => Math.min(b, Math.max(a, v));
  const ALAN = { R: [10, 10000, 400], L: [0, 1000, 90], V: [10, 300, 60], D: [0, 200, 110],
    vl: [10, 250, 120], vt: [5, 250, 30], mesafe: [10, 100000, 500] };
  const LIMITLER = [['Kurbda yanal ivme', '0.53'], ['Dever rampası değişim oranı', '28'],
    ['Geçiş eğrisinde yanal ivme değişim oranı', '0.17'], ['Geçiş eğrisinde eksik dever değişim oranı', '25'], ['Dever fazlası', '50']];
  const PARAMETRE = ['İzin Verilen Maks. Hız (km/s)', 'İzin Verilen Min. Hız (km/s)', 'a (m/s2)',
    'hd (mm/sn) dever rampası', 'hd (mm/sn) eksik dever', 'ad (m/s3)'];

  /** g: { R, L, V, d, bilinenR, bilinenV, bilinenD } */
  function dever(g) {
    let R = g.R, V = g.V, d = g.d; const L = g.L, kR = g.bilinenR, kV = g.bilinenV, kd = g.bilinenD;
    const R0 = R, V0 = V, d0 = d, alan = {};
    let tcdd, f118;
    if (kR && kV && !kd) {
      d = R > 0 ? (8 * V ** 2) / R : 0; alan.D = d;
      tcdd = { tur: 'd', metin: '🔍 Bilinmeyen (d) Bulundu:\n\nGereken Dever = ' + pyF(d, 0) + ' mm' };
    } else if (kR && kd && !kV) {
      V = R > 0 ? Math.sqrt((d * R) / 8) : 0; alan.V = V;
      tcdd = { tur: 'V', metin: '🔍 Bilinmeyen (V) Bulundu:\n\nMaks. Güvenli Hız = ' + pyF(V, 0) + ' km/s' };
    } else if (kV && kd && !kR) {
      R = d > 0 ? (8 * V ** 2) / d : 0; alan.R = R;
      tcdd = { tur: 'R', metin: '🔍 Bilinmeyen (R) Bulundu:\n\nMin. Yarıçap = ' + pyF(R, 0) + ' m' };
    } else {
      const td = R > 0 ? (8 * V ** 2) / R : 0, tv = R > 0 ? Math.sqrt((d * R) / 8) : 0;
      tcdd = { tur: '', metin: 'Gereken Dever: ' + pyF(td, 0) + ' mm\n\nMaks. Hız: ' + pyF(tv, 0) + ' km/s' };
    }
    if (R0 > 0 && V0 > 0 && kR && kV && !kd) {
      f118 = { tur: 'd', metin: '🔍 Bilinmeyen (d) Bulundu:\n\nGereken Dever = ' + pyF(11.8 * V0 ** 2 / R0, 0) + ' mm' };
    } else if (R0 > 0 && kR && kd && !kV) {
      f118 = { tur: 'V', metin: '🔍 Bilinmeyen (V) Bulundu:\n\nMaks. Güvenli Hız = ' + pyF(Math.sqrt((d0 * R0) / 11.8), 0) + ' km/s' };
    } else if (kV && kd && !kR && d0 > 0) {
      f118 = { tur: 'R', metin: '🔍 Bilinmeyen (R) Bulundu:\n\nMin. Yarıçap = ' + pyF(11.8 * V0 ** 2 / d0, 0) + ' m' };
    } else if (R > 0) {
      const h = 11.8 * V ** 2 / R, v = Math.sqrt((d * R) / 11.8), fark = h - d;   // + eksik dever, − dever fazlası
      const durum = fark > 0.5 ? 'Eksik dever: ' + pyF(fark, 0) + ' mm' : fark < -0.5 ? 'Dever fazlası: ' + pyF(-fark, 0) + ' mm' : 'Eksik/fazla dever: 0 mm';
      f118 = { tur: '', metin: 'Gereken Dever: ' + pyF(h, 0) + ' mm\n\nMaks. Hız: ' + pyF(v, 0) + ' km/s\n\n' + durum };
    } else f118 = { tur: '', metin: 'Hesaplanamadı' };
    return { tcdd, f118, alan, R, V, d, matris: R <= 0 || L <= 0 ? null : matris(R, L, V) };
  }

  function matris(R, L, V) {
    const merkez = Math.trunc(V / 5) * 5, ust = Math.max(145, merkez + 40), hizlar = [], bloklar = [];
    for (let v = 40; v < ust; v += 5) hizlar.push(v);
    for (let d = 5; d < 135; d += 5) {
      const vmax = Math.sqrt(((d + 81.09) * R) / 11.8), vmin = Math.sqrt((Math.max(0, d - 50) * R) / 11.8);
      const sutunlar = hizlar.map(v => {
        const a = ((11.8 * v ** 2 / R) - d) / 153, hd = (d / L) * (v / 3.6),
          hi = (((11.8 * v ** 2 / R) - d) / L) * (v / 3.6), ad = (a * v / 3.6) / L;
        const asim = [false, false, Math.abs(a) > 0.53, Math.abs(hd) > 28, Math.abs(hi) > 25, Math.abs(ad) > 0.17];
        return { degerler: [pyF(vmax, 0), pyF(vmin, 0), pyF(a, 2), pyF(hd, 2), pyF(hi, 2), pyF(ad, 2)], asim, hata: asim.some(Boolean) };
      });
      bloklar.push({ d, sutunlar });
    }
    return { hizlar, merkez, bloklar };
  }

  /** g: { vl, vt (km/s), L (m), tip: 'yolcu' | 'yuk', durus: bool } */
  function kayip(g) {
    if (g.vt >= g.vl) return { hata: 'Tekayyüdat hızı, livre hızından küçük olmalıdır.' };
    const a = g.tip === 'yuk' ? 0.15 : 0.40, b = g.tip === 'yuk' ? 0.30 : 0.60;     // ivmelenme / frenleme (m/s²)
    const vl = g.vl / 3.6, vt = g.vt / 3.6, L = g.L;
    let fren, ivme, durus = 0;
    const seyir = (L / vt) - (L / vl);
    if (g.durus) { fren = vl / (2 * b); ivme = vl / (2 * a); durus = 60; }          // 1 dk sabit duruş
    else { fren = ((vl - vt) ** 2) / (2 * b * vl); ivme = ((vl - vt) ** 2) / (2 * a * vl); }
    const toplam = fren + ivme + seyir + durus;
    const dk = Math.trunc(Math.floor(toplam / 60)), sn = Math.trunc(toplam % 60);
    let x, y, bolge;
    if (g.durus) {
      const x1 = (vl ** 2) / (2 * b), x2 = x1 + (vt ** 2) / (2 * a), x3 = x2 + L, x4 = x3 + (vl ** 2 - vt ** 2) / (2 * a);
      x = [0, x1, x1, x2, x3, x4, x4 + 1000]; y = [g.vl, 0, 0, g.vt, g.vt, g.vl, g.vl]; bolge = [x1, x3];
    } else {
      const x1 = (vl ** 2 - vt ** 2) / (2 * b), x2 = x1 + L, x3 = x2 + (vl ** 2 - vt ** 2) / (2 * a);
      x = [0, x1, x2, x3, x3 + 1000]; y = [g.vl, g.vt, g.vt, g.vl, g.vl]; bolge = [x1, x2];
    }
    return { fren, ivme, seyir, durus, toplam, x, y, bolge,
      metin: { fren: pyF(fren, 1) + ' sn', ivme: pyF(ivme, 1) + ' sn', seyir: pyF(seyir, 1) + ' sn',
        toplam: dk + ' dk ' + sn + ' sn' + (g.durus ? ' (+1 dk duruş dahil)' : '') } };
  }

  /* ---------------- Ekran ---------------- */
  function mount() {
    const $ = id => document.getElementById(id);
    if (!$('s-dever') || !$('s-kayip')) return null;
    const sakli = k => { try { return JSON.parse(localStorage.getItem(k)) || {}; } catch (_) { return {}; } };
    const sakla = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) { /* yalnız bu oturum */ } };
    /** Alanı oku; sınır dışındaysa sınıra çek ve alana geri yaz. */
    function oku(id, ad, hane) {
      const el = $(id); let v = Number(String(el.value).trim().replace(',', '.'));
      if (String(el.value).trim() === '' || !Number.isFinite(v)) v = ALAN[ad][2];
      v = sinirla(Number(v.toFixed(hane)), ALAN[ad][0], ALAN[ad][1]); el.value = String(v); return v;
    }
    const DA = [['dv-r', 'R', 'dv-kr'], ['dv-l', 'L', 'dv-kl'], ['dv-v', 'V', 'dv-kv'], ['dv-d', 'D', 'dv-kd']];
    const KISA = ['Maks. hız', 'Min. hız', 'a (m/s²)', 'hd rampa', 'hd eksik d.', 'ad (m/s³)'];
    function deverHesapla() {
      const g = {};
      DA.forEach(([id, ad, k]) => { g[ad] = oku(id, ad, 2); $(id).disabled = !$(k).checked; });
      const r = dever({ R: g.R, L: g.L, V: g.V, d: g.D, bilinenR: $('dv-kr').checked, bilinenV: $('dv-kv').checked, bilinenD: $('dv-kd').checked });
      DA.forEach(([id, ad]) => { if (r.alan[ad] !== undefined) $(id).value = String(sinirla(Number(r.alan[ad].toFixed(2)), ALAN[ad][0], ALAN[ad][1])); });
      $('dv-tcdd').textContent = r.tcdd.metin; $('dv-tcdd').dataset.tur = r.tcdd.tur;
      $('dv-118').textContent = r.f118.metin; $('dv-118').dataset.tur = r.f118.tur;
      sakla('dm.dever', { R: $('dv-r').value, L: $('dv-l').value, V: $('dv-v').value, D: $('dv-d').value,
        k: DA.map(a => $(a[2]).checked) });
      tablo(r);
    }
    function tablo(r) {
      const m = r.matris, kap = $('dv-tablo');
      if (!m) { kap.innerHTML = ''; $('dv-tablo-bilgi').textContent = 'Hız matrisi için yarıçap ve parabol boyu sıfırdan büyük olmalı.'; return; }
      const dYakin = sinirla(Math.round(r.d / 5) * 5, 5, 130);
      const h = ['<table class="dv-matris"><thead><tr><th class="s1">d (mm)</th><th class="s2">Parametre</th>'];
      m.hizlar.forEach(v => h.push('<th' + (v === m.merkez ? ' class="secili"' : '') + '>' + v + '</th>'));
      h.push('</tr></thead>');
      m.bloklar.forEach(b => {
        h.push('<tbody data-d="' + b.d + '"' + (b.d === dYakin ? ' class="secili"' : '') + '>');
        for (let i = 0; i < 6; i++) {
          h.push('<tr>');
          if (!i) h.push('<th class="s1" rowspan="6">' + b.d + '</th>');
          h.push('<th class="s2" title="' + PARAMETRE[i] + '">' + KISA[i] + '</th>');
          b.sutunlar.forEach((s, j) => h.push('<td class="' + (s.hata ? 'er' : 'ok') + (s.asim[i] ? ' asim' : '') + (m.hizlar[j] === m.merkez ? ' secili' : '') + '">' + s.degerler[i] + '</td>'));
          h.push('</tr>');
        }
        h.push('</tbody>');
      });
      h.push('</table>');
      kap.innerHTML = h.join('');
      $('dv-tablo-bilgi').textContent = 'R = ' + pyF(r.R, 0) + ' m · L = ' + pyF(Number($('dv-l').value), 0) + ' m için. Yeşil: sınır içinde · kırmızı: sınır aşıldı (kalın = aşan değer).';
      konumla(dYakin, m.merkez);
    }
    /** Matrisi hesaplanan devere ve girilen hıza kaydır */
    function konumla(d, v) {
      const kap = $('dv-tablo'), blok = kap.querySelector('tbody[data-d="' + d + '"]'), bas = kap.querySelector('thead th.secili');
      if (!blok || !kap.clientHeight) return;
      kap.scrollTop = Math.max(0, blok.offsetTop - kap.querySelector('thead').offsetHeight);
      if (bas) { const sol = kap.querySelector('thead .s2'); kap.scrollLeft = Math.max(0, bas.offsetLeft - (sol.offsetLeft + sol.offsetWidth) - bas.offsetWidth); }
    }

    function kayipHesapla() {
      const g = { vl: oku('kz-vl', 'vl', 0), vt: oku('kz-vt', 'vt', 0), L: oku('kz-l', 'mesafe', 0), tip: $('kz-tip').value, durus: $('kz-durus').checked };
      sakla('dm.kayip', g);
      const r = kayip(g);
      $('kz-uyari').hidden = !r.hata; $('kz-uyari').textContent = r.hata || '';
      ['fren', 'seyir', 'ivme', 'toplam'].forEach(k => { $('kz-' + k).textContent = r.hata ? '—' : r.metin[k]; });
      $('kz-grafik').innerHTML = r.hata ? '' : grafik(r, g);
    }
    function grafik(r, g) {
      const W = 340, H = 200, sol = 34, alt = 30, ust = 8, sag = 8, xm = r.x[r.x.length - 1], ym = g.vl + 20;
      const X = v => (sol + v / xm * (W - sol - sag)).toFixed(1), Y = v => (H - alt - v / ym * (H - alt - ust)).toFixed(1);
      const s = ['<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Tren hız profili">'];
      s.push('<rect class="bolge" x="' + X(r.bolge[0]) + '" y="' + ust + '" width="' + Math.max(1, X(r.bolge[1]) - X(r.bolge[0])).toFixed(1) + '" height="' + (H - alt - ust) + '"/>');
      const adim = ym > 150 ? 50 : ym > 60 ? 20 : 10;
      for (let v = 0; v <= ym; v += adim) s.push('<line class="izgara" x1="' + sol + '" x2="' + (W - sag) + '" y1="' + Y(v) + '" y2="' + Y(v) + '"/><text x="' + (sol - 4) + '" y="' + Y(v) + '" text-anchor="end" dy="3">' + v + '</text>');
      [0, 0.5, 1].forEach((o, i) => s.push('<text x="' + X(xm * o) + '" y="' + (H - 17) + '" text-anchor="' + ['start', 'middle', 'end'][i] + '">' + Math.round(xm * o) + '</text>'));
      s.push('<text x="' + (W / 2) + '" y="' + (H - 4) + '" text-anchor="middle">Mesafe (m) · Hız (km/s)</text>');
      s.push('<line class="ideal" x1="' + X(0) + '" y1="' + Y(g.vl) + '" x2="' + X(xm) + '" y2="' + Y(g.vl) + '"/>');
      s.push('<polyline class="gercek" points="' + r.x.map((v, i) => X(v) + ',' + Y(r.y[i])).join(' ') + '"/></svg>');
      return s.join('');
    }

    const d0 = sakli('dm.dever'), k0 = sakli('dm.kayip');
    DA.forEach(([id, ad, k], i) => { if (d0[ad] !== undefined) $(id).value = d0[ad]; if (d0.k) $(k).checked = !!d0.k[i]; });
    if (k0.vl) { $('kz-vl').value = k0.vl; $('kz-vt').value = k0.vt; $('kz-l').value = k0.L; $('kz-tip').value = k0.tip; $('kz-durus').checked = !!k0.durus; }
    DA.forEach(([id, , k]) => { $(id).addEventListener('change', deverHesapla); $(k).addEventListener('change', deverHesapla); });
    ['kz-vl', 'kz-vt', 'kz-l', 'kz-tip', 'kz-durus'].forEach(id => $(id).addEventListener('change', kayipHesapla));
    $('dv-coz').onclick = deverHesapla; $('kz-coz').onclick = kayipHesapla;
    $('dv-limit').innerHTML = LIMITLER.map(([a, v]) => '<tr><td>' + a + '</td><th>' + v + '</th></tr>').join('');
    return { dever: deverHesapla, kayip: kayipHesapla };
  }

  root.DMHesap = { pyF, dever, matris, kayip, mount, LIMITLER, ALAN };
})(typeof window === 'undefined' ? globalThis : window);
