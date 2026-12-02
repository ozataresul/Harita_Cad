/* ============================================================
   HaritaCAD — SEMBOLOJİ (Netcad 8.6 sol kenar ▸ Semboloji, 14.09.2026)

   Netcad'de panel iki listedir:
     · ÜSTTE çizgi tipleri (DUZ, TARLA, TOPRAKYOL, ÇİT-1, TEL-1, DUVAR-1,
       ŞEV-1, BORUUST, 1HAT-1BOŞ, BSINIRI, NAZIMPL…) önizlemeleriyle; üstünde
       süzgeç kutusu. Tıklanan tip GEÇERLİ ÇİZGİ TİPİ olur, durum çubuğunda
       yazar ("DUZ" → "TARLA"); yeni çizilen objeler bu tiple çizilir.
     · ALTTA yazı tipleri (F1, ARIAL, COURIER) kendi yazı tipleriyle.
   23.09.2026: Netcad'in gömülü çizgi tipi tablosu ÇÖZÜLDÜ (NCZParser.hatTipleri).
   Bir NCZ açıldığında desenler dosyadan alınır (METRE cinsinden: pozitif = çizgi,
   negatif = boşluk, ≥1000 = sembol kodu) ve çizim bu desene göre ölçeklenir —
   ör. KANALIZAS 12,5 m'de bir akış oku. Dosyadan desen gelmeyen tiplerde
   aşağıdaki YAKLAŞIK piksel desenleri kullanılır (Netcad önizlemelerine bakılarak
   çizilmişti). Sembol şekilleri hâlâ yaklaşıktır: gerçek şekiller sembol
   kütüphanesinde (PLAN.NCS / F2.NCS), o biçim çözülmedi.

   HaritaCAD'e özgü: sağ tık / alttaki düğmeyle "Seçili Objelere Uygula"
   (tek geri alma adımı).

   Kullanım: feature.style.lineStyle = 'ÇİT-1' (ya da tabaka lineStyle);
   canvas.js _drawFeature → Semboloji.hazirla() + susle(). Eski adlar
   (solid/dashed/dotted/dashdot/center) aynen çalışmaya devam eder.
   ============================================================ */
window.HaritaCAD = window.HaritaCAD || {};

(function () {
  // dash: kesik deseni (px) · kal: kalınlık çarpanı · sus: işaret {tur, aralik, boy}
  // cift: iki paralel çizgi arası yarı mesafe (px) · bant: çift çizginin arası dolu
  // yok: ana çizgi çizilmez (yalnız işaretler) · dalga: {genlik, boy} · yay: yarım daire dizisi
  const T = (ad, tanim = {}) => Object.assign({ ad }, tanim);
  const CIZGI_TIPLERI = [
    T('DUZ'),
    T('TARLA', { dash: [1, 2.5] }),
    T('TOPRAKYOL', { dash: [5, 3] }),
    T('ÇİT-1', { sus: { tur: 'v', aralik: 22, boy: 3 } }),
    T('ÇİT-2', { sus: { tur: 'vv', aralik: 10, boy: 3 } }),
    T('TEL-1', { sus: { tur: 'x', aralik: 22, boy: 2.5 } }),
    T('TEL-2', { sus: { tur: 'x', aralik: 10, boy: 2.5 } }),
    T('PARMAKL-1', { sus: { tur: 'dik1', aralik: 20, boy: 3 } }),
    T('PARMAKL-2', { sus: { tur: 'dik2', aralik: 10, boy: 3 } }),
    T('ISTINAT', { cift: 1.8, sus: { tur: 'ic', aralik: 8, boy: 1.8 } }),
    T('KALINDUZ', { kal: 2.2 }),
    T('DUVAR-1', { cift: 1.8, sus: { tur: 'dolu', aralik: 12, boy: 1 } }),
    T('DUVAR-2', { cift: 2.2, bant: true }),
    T('PARALEL', { cift: 2 }),
    T('TONÇ-1', { sus: { tur: 'dik2', aralik: 24, boy: 2 } }),
    T('TONÇ-2', { sus: { tur: 'kare', aralik: 24, boy: 2 } }),
    T('YOL(INS)', { dash: [8, 4] }),
    T('PATİKA', { dash: [4, 4] }),
    T('İRTİFAK', { yok: true, dalga: { genlik: 2.5, boy: 8 } }),
    T('ORMAN', { dash: [10, 3, 2, 3] }),
    T('TELTOPUST', { sus: { tur: 'dik1', aralik: 26, boy: 3 } }),
    T('TELTOPALT', { sus: { tur: 'dik1a', aralik: 26, boy: 3 } }),
    T('BORUUST', { sus: { tur: 'daire', aralik: 30, boy: 2.5 } }),
    T('BORUALT', { dash: [12, 4], sus: { tur: 'daire', aralik: 30, boy: 2.5 } }),
    T('KANALIZAS', { dash: [9, 3], sus: { tur: 'dolu', aralik: 12, boy: 1.6 } }),
    T('YÇİT(SIĞA)', { yok: true, yay: { cap: 4 } }),
    T('YÇİT(SĞMY)', { yok: true, dalga: { genlik: 2, boy: 10 } }),
    T('ŞERİTLİNAK', { sus: { tur: 'dik2', aralik: 30, boy: 2.5 } }),
    T('DİKŞEV', { sus: { tur: 'dik1', aralik: 4, boy: 4 } }),
    T('ŞEV-1', { sus: { tur: 'sev', aralik: 4, boy: 5 } }),
    T('ŞEV-2', { dash: [6, 3] }),
    T('1HAT-1BOŞ', { dash: [2, 2] }),
    T('2HAT-1BOŞ', { dash: [4, 2] }),
    T('3HAT-1BOŞ', { dash: [6, 2] }),
    T('4HAT-1BOŞ', { dash: [8, 2] }),
    T('5HAT-1BOŞ', { dash: [10, 2] }),
    T('6HAT-1BOŞ', { dash: [12, 2] }),
    T('1HAT-.5BO', { dash: [2, 1] }),
    T('D4', { kal: 1.6 }),
    T('D5', { cift: 1.5, bant: true }),
    T('D6', { cift: 2, bant: true }),
    T('D7', { cift: 2.5, bant: true }),
    T('PASIF(X)', { sus: { tur: 'x', aralik: 18, boy: 2.5 } }),
    T('3HAT-2BOŞ', { dash: [6, 4] }),
    T('6HAT-2BOŞ', { dash: [12, 4] }),
    T('PARKES', { dash: [6, 4] }),
    T('BSINIRI', { yok: true, sus: { tur: 'dolu', aralik: 10, boy: 2.2 } }),
    T('MÜCAVİR', { yok: true, sus: { tur: 'uclu', aralik: 30, boy: 1.8 } }),
    T('NAZIMPL', { yok: true, sus: { tur: 'daire', aralik: 10, boy: 2.5 } }),
    T('UYİMAR', { yok: true, sus: { tur: 'daireDolu', aralik: 10, boy: 2.5 } }),
    T('SİTSINIRI', { sus: { tur: 'dik1', aralik: 6, boy: 1.5 } }),
    T('TURİZM', { yok: true, sus: { tur: 'turizm', aralik: 18, boy: 3 } }),
    T('GECEKONDU', { yok: true, sus: { tur: 'arti', aralik: 9, boy: 2.5 } }),
    T('DEV', { sus: { tur: 'daire', aralik: 60, boy: 3 } }),
    T('YAPIYAK', { dash: [10, 4, 4, 4] }),
    T('ÖNCEPL', { dash: [10, 6] }),
    T('JEO', { dash: [1, 4] })
  ];
  // Eski HaritaCAD adları (Tabaka/Obje Özellikleri) — deseni korunur
  const ESKI = { solid: T('DUZ'), dashed: T('KESIK', { dash: [8, 4] }), dotted: T('NOKTALI', { dash: [2, 4] }),
                 dashdot: T('KESIK-NOKTA', { dash: [12, 4, 3, 4] }), center: T('EKSEN', { dash: [16, 4, 4, 4] }) };

  // Netcad'in çizime gömülü yazı tipleri + Windows'ta yaygın olanlar
  const YAZI_TIPLERI = [
    { ad: 'F1', css: "'Arial Narrow', 'Segoe UI Light', sans-serif", agirlik: 300 },
    { ad: 'ARIAL', css: 'Arial, sans-serif' },
    { ad: 'COURIER', css: "'Courier New', Courier, monospace" },
    { ad: 'TIMES NEW ROMAN', css: "'Times New Roman', serif" },
    { ad: 'TAHOMA', css: 'Tahoma, sans-serif' },
    { ad: 'VERDANA', css: 'Verdana, sans-serif' },
    { ad: 'CONSOLAS', css: 'Consolas, monospace' }
  ];

  const buyuk = (s) => String(s || '').toLocaleUpperCase('tr');
  const DIZIN = new Map(CIZGI_TIPLERI.map(t => [buyuk(t.ad), t]));

  const S = HaritaCAD.Semboloji = {
    CIZGI_TIPLERI, YAZI_TIPLERI,

    /** Ad → tanım (bilinmeyen ya da boş → null = düz çizgi). */
    tip(ad) {
      if (!ad) return null;
      return ESKI[String(ad).toLowerCase()] || DIZIN.get(buyuk(ad)) || null;
    },

    /** Tabaka/Obje Özellikleri <select> seçenekleri: [[değer, etiket]] */
    secenekler() {
      const liste = [['solid', 'DUZ'], ['dashed', 'KESIK'], ['dotted', 'NOKTALI'], ['dashdot', 'KESIK-NOKTA'], ['center', 'EKSEN'],
                     ...CIZGI_TIPLERI.filter(t => t.ad !== 'DUZ').map(t => [t.ad, t.ad])];
      // Açık çizimden (NCZ) gelen, yerleşik listede olmayan Netcad tipleri de seçilebilsin
      const var_ = new Set(liste.map(([k]) => buyuk(k)));
      for (const ad of S.METRIK.keys()) if (!var_.has(ad)) liste.push([ad, ad]);
      return liste;
    },

    yaziCss(ad) {
      if (!ad) return null;
      const t = YAZI_TIPLERI.find(y => y.ad === buyuk(ad));
      return t ? t.css : `'${String(ad).replace(/'/g, '')}', sans-serif`;
    },

    // ---------------------------------------------------------------
    //  NETCAD'İN KENDİ DESENLERİ (23.09.2026'da NCZ'den çözüldü)
    //  Çizim dosyasındaki gömülü çizgi tipi tablosu okunuyor
    //  (NCZParser.hatTipleri): desen METRE cinsindendir —
    //  pozitif = çizgi, negatif = boşluk, ≥1000 = sembol kodu.
    //  Böylece kesik boyları yakınlaştırmayla değil ÇİZİMLE ölçeklenir,
    //  yani Netcad'deki gibi (ör. KANALIZAS: 12,5 m'de bir ok).
    //  Sembolün gerçek şekli kurulu Netcad'in PLAN.NCS/F2.NCS kütüphanesinden
    //  çizilir (js/ncs.js, _cizgiGlifi); Netcad yoksa yaklaşık işaret.
    // ---------------------------------------------------------------
    METRIK: new Map(),
    /* Nc32.INI [LINE_SYMBOL_REF] (Netcad 8.6 kurulumu): sembollerini F2.NCS yerine PLANET
       (PLAN.NCS) ya da MSPLAN kütüphanesinden alan çizgi tipleri. Ötekiler F2.NCS. */
    PLANET_HATLARI: new Set(['1._DOGAL_S', 'AFET10', 'AFET30', 'PSİTKORU', 'JEOSIN1', 'JEOSIN2', 'JEOSIN3',
      'JEOSIN4', 'TUXIZM', 'AFET20', 'MECLIS_GEC', 'YERALTI_SE', 'PARALELY', 'YUZEYSEL_Y', '5SİTSIN',
      'ORMANALAN', 'KÖYYERLEŞ', 'YOLKENKOR', 'PİMARUYG', 'YÖNMERK']),
    MSPLAN_HATLARI: new Set(['TOPSTUSUMS', 'ISTINAT-MS', 'RADTV-MS', 'GECIT-MS', 'ORMAN-MS', 'DINS-MS',
      'DLGKRMENDR', 'HENDEK-MS', 'KUMKIR-MS', 'SEVSAR-MS', 'BAGIL-MS', 'YONLEME-MS', 'TOPLTISUMS',
      'HTBRTALTMS', 'YONLEMEMS', 'HNDEK1-MS', 'THTPRD1-MS', 'THTPRD2-MS', 'SIRAKAYA1', 'EKALE2-MS',
      'EKALE1-MS', 'HARAP1-MS', 'BETBENT-MS', 'SIRAGAC-MS', 'KIYIKENARM', 'HTBRTSTMS', 'KOPRU1-MS', 'MLRKSNR-MS']),
    olcek: 0,                                  // piksel / çizim birimi (canvas her karede yazar)
    /* OKUNURLUK EŞİĞİ KATSAYISI (canvas.js her karede yazar; bkz. Renderer._esikCarpani).
       Ölçülen boy bununla ÇARPILIP aşağıdaki yerleşik eşiklerle karşılaştırılır.
       Ekranda cihaz pikseli oranı (dpr), ÇIKTIDA kâğıt ölçüsünden gelen katsayı —
       böylece raster ve vektör çıktı yolları aynı davranır. Bu katsayı olmadan
       kâğıda basılabilecek kesikler ve çizgi tipi sembolleri (KANALİZAS oku vb.)
       çıktıda kayboluyordu. */
    esikCarpani: 1,
    /* KÂĞIT KALEMİ KATSAYISI (canvas.js her karede yazar; bkz. Renderer.ciktiKalemMm).
       Ekranda 1; çıktıda kalınlıklar bununla ölçeklenir. */
    kalemCarpani: 1,

    /** NCZ'den gelen [{ad, desen}] listesini kaydeder. */
    netcadDesenleri(liste) {
      if (!Array.isArray(liste)) return 0;
      let n = 0;
      for (const t of liste) {
        if (!t || !t.ad || !Array.isArray(t.desen) || !t.desen.length) continue;
        const cizgi = [];                       // [açık, kapalı, açık, …] metre
        const semboller = [];                   // {konum (m), kod}
        let konum = 0, acik = true, birikim = 0;
        const bitir = () => { cizgi.push(+birikim.toFixed(4)); birikim = 0; };
        for (const v of t.desen) {
          // SEMBOL: |v| ≥ 1000 → binler basamağı kütüphane (1 PLAN.NCS, 2 F2.NCS),
          // kalan glif no; EKSİ işaret = sembol 180° çevrik (ÇİT-2: 1144 / −1144).
          // Sembol uzunluk tutmaz. (Eskiden eksi kodlar 1000 m'lik boşluk sanılıyordu.)
          if (!t.sembolsuz && Math.abs(v) >= 1000) {         // DWG deseninde sembol kodu yok
            const a = Math.round(Math.abs(v));
            semboller.push({ konum: +konum.toFixed(4), kod: a, kut: Math.floor(a / 1000), glif: a % 1000, ters: v < 0 });
            continue;
          }
          const uzun = Math.abs(v), bu = v > 0;
          if (bu !== acik) { bitir(); acik = bu; }
          birikim += uzun; konum += uzun;
        }
        bitir();
        if (acik === false && cizgi.length % 2 === 1) cizgi.push(0);   // boşlukla bitti
        // DWG karmaşık çizgi tipinin yazı/şekil öğeleri (dwg_parser _dwgHatTipleri)
        const ekler = Array.isArray(t.dwgEkleri) ? t.dwgEkleri : [];
        // UÇ SEMBOLLERİ (NCZParser.hatTipleri): kod = boy × 1000 + glif (F2.NCS). Ör. YENIHAT
        // başta 5212 (1,25 m daire), sonda 1254 (daire + ok), son boşluk 4,583 m (okun tabanı).
        const uc = (kod) => (kod >= 1000 && kod % 1000) ? { kod, boy: Math.floor(kod / 1000), glif: kod % 1000 } : null;
        const uclar = (uc(t.basUc) || uc(t.sonUc))
          ? { bas: uc(t.basUc), son: uc(t.sonUc), sonBosluk: t.sonBosluk > 0 ? +t.sonBosluk : 0 } : null;
        if (cizgi.length === 1 && !semboller.length && !ekler.length && !uclar) { S.METRIK.set(buyuk(t.ad), null); n++; continue; }  // DUZ
        S.METRIK.set(buyuk(t.ad), { cizgi, semboller, boy: +konum.toFixed(4), ekler, tabanAd: t.tabanAd || t.ad, uclar });
        n++;
      }
      return n;
    },

    /**
     * Çizimden önce: kesik desenini ve kalınlığı ayarlar. Döner: tanım
     * (işaret/çift çizgi gerekiyorsa susle() çağrılmalı) ya da null.
     */
    hazirla(ctx, ad, carpan) {
      // Önce dosyadan gelen GERÇEK Netcad / DWG deseni. `carpan`: nesnenin kendi çizgi
      // tipi ölçeği (DWG CELTSCALE / lineTypeScale), yoksa 1.
      const m = ad ? S.METRIK.get(buyuk(ad)) : undefined;
      const k = (carpan > 0 && Number.isFinite(carpan)) ? carpan : 1;
      if (m !== undefined && S.olcek > 0) {
        if (!m) { ctx.setLineDash([]); return null; }             // DUZ
        const px = m.cizgi.map(v => v * S.olcek * k);
        const enKucuk = Math.max(...px);
        // Eşik CİHAZ pikselinde: baskıda (dpr = dpi/96) kesikli çizgiler düz çıkıyordu
        if (enKucuk * (S.esikCarpani || 1) < 1.2) { ctx.setLineDash([]); return null; }   // çok uzakta: düz çiz
        // Tek parçalı (düz) desende kesik yok; yalnız ekleri olabilir (TRACKS)
        ctx.setLineDash(px.length === 1 ? [] : px);
        return (m.semboller.length || (m.ekler && m.ekler.length) || m.uclar) ? { ad, metrik: m, carpan: k } : null;
      }
      const t = S.tip(ad);
      if (!t) { ctx.setLineDash([]); return null; }
      if (t.kal) ctx.lineWidth *= t.kal;
      if (t.yok || t.cift) ctx.setLineDash([0.01, 1e7]);        // ana çizgi görünmez
      else ctx.setLineDash(t.dash || []);
      return (t.sus || t.cift || t.dalga || t.yay) ? t : null;
    },

    /** Ekran noktaları boyunca işaretleri / çift çizgiyi / dalgayı çizer. */
    susle(ctx, noktalar, t, kapali) {
      if (!t || !noktalar || noktalar.length < 2) return;
      const p = kapali ? [...noktalar, noktalar[0]] : noktalar;
      if (t.metrik) { S._metrikIsaret(ctx, p, t.metrik, t.carpan); return; }
      ctx.save();
      ctx.setLineDash(t.cift ? (t.dash || []) : []);
      const lw = ctx.lineWidth;
      if (t.cift) {
        const a = S._otele(p, t.cift), b = S._otele(p, -t.cift);
        if (t.bant) {
          ctx.beginPath();
          a.forEach((q, i) => i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y));
          for (let i = b.length - 1; i >= 0; i--) ctx.lineTo(b[i].x, b[i].y);
          ctx.closePath();
          ctx.fillStyle = ctx.strokeStyle; ctx.fill();
        } else {
          for (const k of [a, b]) {
            ctx.beginPath();
            k.forEach((q, i) => i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y));
            ctx.stroke();
          }
        }
      }
      // Taban kalınlık çıktıda kâğıt kalemine iner (bkz. Renderer.ciktiKalemMm);
      // sabit 1 bırakılırsa çizgi tipi süslemeleri çıktıda hattan kalın kalıyordu.
      ctx.lineWidth = Math.max(1 * (S.kalemCarpani || 1), lw * 0.8);
      ctx.setLineDash([]);
      if (t.dalga || t.yay) S._dalga(ctx, p, t);
      if (t.sus) S._isaretler(ctx, p, t.sus);
      ctx.restore();
    },

    _otele(p, d) {
      const n = p.length, cik = [];
      const normal = (a, b) => { const dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy) || 1; return { x: -dy / L, y: dx / L }; };
      for (let i = 0; i < n; i++) {
        const n1 = i > 0 ? normal(p[i - 1], p[i]) : null, n2 = i < n - 1 ? normal(p[i], p[i + 1]) : null;
        let nx = (n1 ? n1.x : 0) + (n2 ? n2.x : 0), ny = (n1 ? n1.y : 0) + (n2 ? n2.y : 0);
        const L = Math.hypot(nx, ny) || 1; nx /= L; ny /= L;
        // Köşede kalınlık korunsun (sınırlı miter)
        const cos = n1 && n2 ? Math.max(0.35, nx * n1.x + ny * n1.y) : 1;
        cik.push({ x: p[i].x + nx * d / cos, y: p[i].y + ny * d / cos });
      }
      return cik;
    },

    /** Yol boyunca her `aralik` px'te fn(x, y, açı, sıra) çağırır. */
    _yuru(p, aralik, bas, fn, sinir = 3000) {
      let kalan = bas, sira = 0;
      for (let i = 0; i < p.length - 1; i++) {
        const a = p[i], b = p[i + 1], dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy);
        if (L < 1e-6) continue;
        const aci = Math.atan2(dy, dx);
        let s = kalan;
        while (s <= L) {
          fn(a.x + dx * s / L, a.y + dy * s / L, aci, sira++);
          if (sira > sinir) return;
          s += aralik;
        }
        kalan = s - L;
      }
    },

    /**
     * Netcad deseninin sembol işaretleri: desen boyunca her tekrarda
     * kendi konumuna basılır. Şekil Netcad'in .NCS glifidir; kütüphane
     * yoksa yaklaşık işaret (132 ok · 141/129 daire · ötekiler çentik).
     */
    /**
     * Çizgi tipi sembolünün glifi. KÜTÜPHANE (04.11.2026): Netcad çizgi tipi sembollerini
     * varsayılan olarak F2.NCS'ten alır; yalnız Nc32.INI [LINE_SYMBOL_REF]'te adı geçen tipler
     * PLANET (→ PLAN.NCS) ya da MSPLAN kütüphanesini kullanır. NETPLOT.ncpml ile sınandı: F2
     * 30 tipin hepsinde birebir; eskiden önce bakılan PLAN.NCS 141 / 212 / 131 / 191'de yanlış
     * boy veriyordu (ör. SIRAAGAC1 yarı boy). Binler basamağı (s.kut) kütüphane DEĞİLDİR —
     * 2117 / 2132 de F2'de boy 1 ile birebir. Kütüphane yüklenmemişse yükleme başlatılır.
     */
    _cizgiGlifi(s, hatAdi) {
      const NCS = HaritaCAD.NCS;
      const hat = buyuk(hatAdi);
      const sira = S.PLANET_HATLARI.has(hat) ? ['PLAN.NCS', 'F2.NCS']
        : S.MSPLAN_HATLARI.has(hat) ? ['MSPLAN.NCS', 'F2.NCS']
        : ['F2.NCS', 'PLAN.NCS', 'MSPLAN.NCS'];
      return S._kutuphanedenGlif(sira, s.glif);
    },

    /** Sıradaki ilk kütüphaneden glif; yüklenmemiş kütüphane yükletilir (o karede null). */
    _kutuphanedenGlif(sira, no) {
      const NCS = HaritaCAD.NCS;
      if (!NCS) return null;
      for (const ad of sira) {
        const k = NCS.kutuphaneler.get(ad);
        if (k === undefined) { NCS.yukle(ad); return null; }
        const g = NCS.glif(ad, no);
        if (g) return g;
        if (k === 'yukleniyor') return null;
      }
      return null;
    },

    /**
     * Çizgi tipinin SON BOŞLUĞU kadar kısaltılmış ekran noktaları (YENIHAT: çizgi okun
     * tabanında, bitişten 4,583 m önce biter). Uç tanımı yoksa noktalar aynen döner.
     */
    sonuKirp(noktalar, t) {
      const u = t && t.metrik && t.metrik.uclar;
      if (!u || !(u.sonBosluk > 0) || !noktalar || noktalar.length < 2) return noktalar;
      let kalan = u.sonBosluk * (S.olcek || 1) * (t.carpan > 0 ? t.carpan : 1);
      const p = noktalar.slice();
      while (p.length >= 2) {
        const b = p[p.length - 1], a = p[p.length - 2], L = Math.hypot(b.x - a.x, b.y - a.y);
        if (L > kalan) { p[p.length - 1] = { x: b.x + (a.x - b.x) * kalan / L, y: b.y + (a.y - b.y) * kalan / L }; return p; }
        kalan -= L; p.pop();
      }
      return p;                                          // hat boşluktan kısa: yalnız uçlar görünür
    },

    /**
     * BAŞLANGIÇ / BİTİŞ UCU SEMBOLLERİ (Netcad StartCap / EndCap). Glif F2.NCS'ten, boyu kodun
     * binler basamağı (metre / glif birimi = boy × genislik / 32). Netcad uç sembolünü çizgi
     * yönünün TERSİNE döndürür (NETPLOT "…,180"): glifin +Y'si hattın dışına / gerisine bakar —
     * F2:254'te daire bitiş noktasında, ok onun gerisinde ve ucu daireye değer; F2:253'te daire
     * başlangıçta, çentik 2,25 m ileride (BASHAT'ın başlangıç boşluğu).
     */
    uclariCiz(ctx, noktalar, t) {
      const u = t && t.metrik && t.metrik.uclar;
      if (!u || !noktalar || noktalar.length < 2) return;
      const olcek = (S.olcek || 1) * (t.carpan > 0 ? t.carpan : 1);
      const yon = (a, b) => (Math.hypot(b.x - a.x, b.y - a.y) > 1e-6 ? Math.atan2(b.y - a.y, b.x - a.x) : null);
      let basA = null, sonA = null;
      for (let i = 1; i < noktalar.length && basA == null; i++) basA = yon(noktalar[0], noktalar[i]);
      for (let i = noktalar.length - 2; i >= 0 && sonA == null; i--) sonA = yon(noktalar[i], noktalar[noktalar.length - 1]);
      if (basA == null || sonA == null) return;
      const ciz = (uc, nokta, a) => {
        if (!uc) return;
        const glif = S._kutuphanedenGlif(['F2.NCS', 'PLAN.NCS'], uc.glif);
        if (!glif) return;
        const birim = uc.boy * glif.genislik / 32 * olcek;   // piksel / glif birimi
        if (birim * 32 * (S.esikCarpani || 1) < 3) return;
        const c = Math.cos(a), sn = Math.sin(a);
        const ekran = (gx, gy) => {
          const ileri = -(gy - glif.oy) * birim, sol = (gx - glif.ox) * birim;
          return { x: nokta.x + ileri * c - sol * sn, y: nokta.y + ileri * sn + sol * c };
        };
        ctx.beginPath();
        for (const q of glif.parcalar) {
          if (q.daire) { const m = ekran(q.x, q.y); ctx.moveTo(m.x + q.r * birim, m.y); ctx.arc(m.x, m.y, q.r * birim, 0, Math.PI * 2); }
          else { const A = ekran(q.x1, q.y1), B = ekran(q.x2, q.y2); ctx.moveTo(A.x, A.y); ctx.lineTo(B.x, B.y); }
        }
        ctx.stroke();
      };
      ctx.save();
      ctx.setLineDash([]);
      ciz(u.bas, noktalar[0], basA);
      ciz(u.son, noktalar[noktalar.length - 1], sonA);
      ctx.restore();
    },

    _metrikIsaret(ctx, p, m, carpan) {
      const olcek = (S.olcek || 1) * (carpan > 0 ? carpan : 1);
      const boyPx = m.boy * olcek;
      if (!(boyPx > 3)) return;
      ctx.save();
      ctx.setLineDash([]);
      const renk = ctx.strokeStyle;
      ctx.fillStyle = renk;
      // İşaret boyu desenin boyuna oranlı (Netcad'de KANALIZAS'ın oku ≈ 1,5 m,
      // desen boyu 12,5 m → %12; 25.09.2026'da Netcad ekranından ölçüldü)
      const k = Math.max(2.5, Math.min(26, m.boy * 0.12 * olcek));
      // GERÇEK GLİF (kurulu Netcad'in .NCS kütüphanesinden). 26.09.2026'da Netcad'in
      // kendi LTYPES\NETPLOT.ncpml geometrileriyle doğrulandı (132, 134, 135, 129,
      // 143, 147 ve F2'den 117 birebir):
      //   metre / glif birimi = glif.genislik / 32
      //   çizgi boyunca = (gy − oy)·s     çizginin SOLUNA = (gx − ox)·s
      const NCS = HaritaCAD.NCS;
      for (const s of m.semboller) {
        const glif = NCS ? S._cizgiGlifi(s, m.tabanAd) : null;
        const birim = glif ? glif.genislik / 32 * olcek : 0;   // piksel / glif birimi
        // CİHAZ pikselinde: baskıda KANALİZAS okları vb. çizgi tipi sembolleri kayboluyordu
        if (glif && birim * 32 * (S.esikCarpani || 1) < 3) continue;   // gerçekten 3 pikselden küçük
        if (glif) {
          const yon = s.ters ? -1 : 1;
          S._yuru(p, boyPx, s.konum * olcek, (x, y, a) => {
            // Ekran y aşağı: çizginin solu ekranda (sin a, −cos a) yönünde
            const c = Math.cos(a), sn = Math.sin(a);
            const ekran = (gx, gy) => {
              const u = yon * (gy - glif.oy) * birim, v = -yon * (gx - glif.ox) * birim;
              return { x: x + u * c - v * sn, y: y + u * sn + v * c };
            };
            ctx.beginPath();
            for (const q of glif.parcalar) {
              if (q.daire) { const mm = ekran(q.x, q.y); ctx.moveTo(mm.x + q.r * birim, mm.y); ctx.arc(mm.x, mm.y, q.r * birim, 0, Math.PI * 2); }
              else { const A = ekran(q.x1, q.y1), B = ekran(q.x2, q.y2); ctx.moveTo(A.x, A.y); ctx.lineTo(B.x, B.y); }
            }
            ctx.stroke();
          }, 4000);
          continue;
        }
        // Netcad kütüphanesi yoksa (Netcad kurulu değil): yaklaşık işaret
        S._yuru(p, boyPx, s.konum * olcek, (x, y, a) => {
          if (s.ters) a += Math.PI;
          const c = Math.cos(a), sn = Math.sin(a);
          const P = (u, v) => ({ x: x + u * c - v * sn, y: y + u * sn + v * c });
          ctx.beginPath();
          if (s.glif === 132) {
            // AKIŞ OKU — Netcad'de içi BOŞ ok başı (uç ileride, iki kanat geride)
            const A = P(k * 0.55, 0), B = P(-k * 0.45, -k * 0.42), C = P(-k * 0.45, k * 0.42);
            ctx.moveTo(B.x, B.y); ctx.lineTo(A.x, A.y); ctx.lineTo(C.x, C.y); ctx.closePath(); ctx.stroke();
          } else if (s.glif === 141 || s.glif === 129) {           // boru / kanalet: küçük daire
            ctx.arc(x, y, k * 0.35, 0, Math.PI * 2); ctx.stroke();
          } else {                                                 // çit / tel / istinat: dik çentik
            const A = P(0, -k * 0.45), B = P(0, k * 0.45);
            ctx.moveTo(A.x, A.y); ctx.lineTo(B.x, B.y); ctx.stroke();
          }
        }, 4000);
      }
      // DWG karmaşık çizgi tipi öğeleri (yazı / şekil)
      for (const e of (m.ekler || [])) S._dwgEki(ctx, p, boyPx, olcek, e, m.tabanAd);
      ctx.restore();
    },

    /**
     * DWG KARMAŞIK ÇİZGİ TİPİ ÖĞESİ (27.09.2026). Yazı öğesi dosyadaki metinle çizilir.
     * Şekil öğesinin tanımı .SHX dosyasındadır (DWG'de yok): AutoCAD'in standart
     * ltypeshp şekillerine göre YAKLAŞIK çizilir — FENCELINE1 çember (CIRC1),
     * FENCELINE2 kare (BOX), ZIGZAG zikzak (ZIG), TRACKS travers (TRACK1), BATTING
     * dalga (BAT); tanınmayan şekil küçük çember. Öğenin ölçeği s (çizim birimi).
     */
    _dwgEki(ctx, p, boyPx, olcek, e, tabanAd) {
      const s = (e.olcek || 1) * olcek;                       // piksel
      if (!(s >= 1.5)) return;
      const ad = String(tabanAd || '').toUpperCase();
      S._yuru(p, boyPx, e.konum * olcek, (x, y, a) => {
        const aci = e.mutlak ? -(e.aci || 0) : a - (e.aci || 0);   // ekran y aşağı: açı ters
        const c = Math.cos(aci), sn = Math.sin(aci);
        const v0 = -(e.dy || 0) * olcek;                      // dünyada sola = ekranda −v
        const P = (u, v) => ({ x: x + u * c - (v + v0) * sn, y: y + u * sn + (v + v0) * c });
        if (e.metin) {
          ctx.save();
          const q = P(0, 0);
          ctx.translate(q.x, q.y); ctx.rotate(aci);
          ctx.font = s.toFixed(1) + "px 'Inter', sans-serif";
          ctx.textBaseline = 'alphabetic';
          ctx.fillText(e.metin, 0, 0);
          ctx.restore();
          return;
        }
        if (e.sekil == null) return;
        ctx.beginPath();
        const cz = (pts) => { pts.forEach(([u, v], i) => { const q = P(u, v); if (i) ctx.lineTo(q.x, q.y); else ctx.moveTo(q.x, q.y); }); };
        if (/FENCELINE2/.test(ad)) cz([[0, -s], [2 * s, -s], [2 * s, s], [0, s], [0, -s]]);
        else if (/ZIGZAG/.test(ad)) cz([[0, 0], [0.5 * s, -s], [1.5 * s, s], [2 * s, 0]]);
        else if (/TRACK/.test(ad)) cz([[0, -s], [0, s]]);
        else if (/BATTING/.test(ad)) { const q = P(s, 0); ctx.moveTo(q.x + s, q.y); ctx.arc(q.x, q.y, s, 0, Math.PI * 2); }
        else { const r = /FENCELINE1/.test(ad) ? s : s * 0.5; const q = P(r, 0); ctx.moveTo(q.x + r, q.y); ctx.arc(q.x, q.y, r, 0, Math.PI * 2); }
        ctx.stroke();
      }, 4000);
    },

    _isaretler(ctx, p, sus) {
      const k = sus.boy, fill = ctx.strokeStyle;
      ctx.beginPath();
      const dolgular = [];
      S._yuru(p, sus.aralik, sus.aralik / 2, (x, y, a, i) => {
        const c = Math.cos(a), s = Math.sin(a);
        const P = (u, v) => ({ x: x + u * c - v * s, y: y + u * s + v * c });   // u: yol boyu, v: yana
        const cz = (u1, v1, u2, v2) => { const A = P(u1, v1), B = P(u2, v2); ctx.moveTo(A.x, A.y); ctx.lineTo(B.x, B.y); };
        switch (sus.tur) {
          case 'v': cz(-k, 0, 0, -k); cz(0, -k, k, 0); break;
          case 'vv': { const y2 = i % 2 ? k : -k; cz(-k, 0, 0, y2); cz(0, y2, k, 0); break; }
          case 'x': cz(-k, -k, k, k); cz(-k, k, k, -k); break;
          case 'dik1': cz(0, 0, 0, -k); break;
          case 'dik1a': cz(0, 0, 0, k); break;
          case 'dik2': cz(0, -k, 0, k); break;
          case 'ic': cz(0, -k, 0, k); break;
          case 'sev': cz(0, 0, 0, -(i % 2 ? k * 0.5 : k)); break;
          case 'arti': cz(-k, 0, k, 0); cz(0, -k, 0, k); break;
          case 'kare': { const q = [P(-k, -k), P(k, -k), P(k, k), P(-k, k)]; ctx.moveTo(q[0].x, q[0].y); q.slice(1).forEach(r => ctx.lineTo(r.x, r.y)); ctx.closePath(); break; }
          case 'daire': ctx.moveTo(x + k, y); ctx.arc(x, y, k, 0, Math.PI * 2); break;
          case 'turizm': ctx.moveTo(x + k, y); ctx.arc(x, y, k, 0, Math.PI * 2); cz(-k, 0, k, 0); cz(0, -k, 0, k); break;
          case 'daireDolu': if (i % 2) dolgular.push([x, y, k]); else { ctx.moveTo(x + k, y); ctx.arc(x, y, k, 0, Math.PI * 2); } break;
          case 'dolu': dolgular.push([x, y, k]); break;
          case 'uclu': for (const u of [-2.4 * k, 0, 2.4 * k]) { const q = P(u, 0); ctx.moveTo(q.x + k, q.y); ctx.arc(q.x, q.y, k, 0, Math.PI * 2); } break;
        }
      });
      ctx.stroke();
      if (dolgular.length) {
        ctx.beginPath();
        for (const [x, y, r] of dolgular) { ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, Math.PI * 2); }
        ctx.fillStyle = fill; ctx.fill();
      }
    },

    _dalga(ctx, p, t) {
      ctx.beginPath();
      let ilk = true;
      if (t.dalga) {
        const { genlik, boy } = t.dalga;
        S._yuru(p, 1, 0, (x, y, a, i) => {
          const v = Math.sin(i / boy * Math.PI * 2) * genlik;
          const q = { x: x - v * Math.sin(a), y: y + v * Math.cos(a) };
          if (ilk) { ctx.moveTo(q.x, q.y); ilk = false; } else ctx.lineTo(q.x, q.y);
        }, 20000);
      } else {
        const r = t.yay.cap;
        S._yuru(p, r * 2, r, (x, y, a) => {
          ctx.moveTo(x + r * Math.cos(a + Math.PI), y + r * Math.sin(a + Math.PI));
          ctx.arc(x, y, r, a + Math.PI, a + Math.PI * 2);
        });
      }
      ctx.stroke();
    },

    /** Liste önizlemesi: kanvasın ortasından yatay çizgi. */
    onizle(cv, ad, renk) {
      const g = cv.getContext('2d');
      const w = cv.width, h = cv.height;
      g.clearRect(0, 0, w, h);
      g.strokeStyle = renk; g.lineWidth = 1;
      const t = S.hazirla(g, ad);
      const pts = [{ x: 6, y: h / 2 }, { x: w - 6, y: h / 2 }];
      g.beginPath(); g.moveTo(pts[0].x, pts[0].y); g.lineTo(pts[1].x, pts[1].y); g.stroke();
      if (t) S.susle(g, pts, t, false);
      g.setLineDash([]);
    }
  };

  // ============================================================
  //  PANEL (sol kenar ▸ Semboloji)
  // ============================================================
  const kac = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

  HaritaCAD.SembolojiPaneli = class SembolojiPaneli {
    constructor(app, kap) {
      this.app = app;
      this.kap = kap;
      app.gecerliCizgiTipi = app.gecerliCizgiTipi || 'DUZ';
      app.gecerliYaziTipi = app.gecerliYaziTipi || null;      // null = HaritaCAD varsayılanı
      this._kur();
      this.durumTazele();
    }

    _kur() {
      this.kap.innerHTML = `
        <div class="panel-header"><span class="panel-title">Semboloji</span></div>
        <div class="sm-suzgec"><input id="sm-suzgec" class="ky-filtre" type="search" placeholder="Çizgi tipi süz…" spellcheck="false"></div>
        <div class="sm-cizgiler" id="sm-cizgiler"></div>
        <div class="sm-baslik">Yazı Tipleri</div>
        <div class="sm-yazilar" id="sm-yazilar"></div>
        <div class="sm-boy" title="Cephe Yaz, Uzunluk Yaz, etiketler ve ölçülendirme bu boyu kullanır — ekran yakınlığından bağımsızdır">
          <label for="sm-yazi-boy">Yazı boyu</label>
          <input id="sm-yazi-boy" type="number" step="0.1" min="0.01"
                 value="${HaritaCAD.OlcuYardim.gecerliYaziBoyu(this.app)}">
          <span>birim</span>
        </div>
        <div class="sm-alt">
          <button class="btn btn-secondary" id="sm-uygula" title="Geçerli çizgi tipini (ve seçili yazılara geçerli yazı tipini) seçili objelere uygular">Seçili Objelere Uygula</button>
        </div>`;
      const liste = this.kap.querySelector('#sm-cizgiler');
      liste.innerHTML = CIZGI_TIPLERI.map(t =>
        `<div class="sm-cizgi" data-ad="${kac(t.ad)}" title="${kac(t.ad)} — tıkla: geçerli çizgi tipi · sağ tık: seçililere uygula">
           <canvas width="96" height="16"></canvas><span>${kac(t.ad)}</span></div>`).join('');
      const yazilar = this.kap.querySelector('#sm-yazilar');
      yazilar.innerHTML = `<div class="sm-yazi" data-ad="" title="HaritaCAD varsayılan yazı tipi"><span style="font-family:var(--font-ui)">Varsayılan</span></div>` +
        YAZI_TIPLERI.map(y => `<div class="sm-yazi" data-ad="${kac(y.ad)}" title="${kac(y.ad)}"><span style="font-family:${kac(y.css)};${y.agirlik ? `font-weight:${y.agirlik}` : ''}">${kac(y.ad)}</span></div>`).join('');
      this.onizlemeleriCiz();

      liste.addEventListener('click', (e) => {
        const s = e.target.closest('.sm-cizgi'); if (!s) return;
        this.cizgiSec(s.dataset.ad);
      });
      liste.addEventListener('contextmenu', (e) => {
        const s = e.target.closest('.sm-cizgi'); if (!s) return;
        e.preventDefault();
        this.cizgiSec(s.dataset.ad);
        this.menu(e, 'cizgi');
      });
      yazilar.addEventListener('click', (e) => {
        const s = e.target.closest('.sm-yazi'); if (!s) return;
        this.yaziSec(s.dataset.ad || null);
      });
      yazilar.addEventListener('contextmenu', (e) => {
        const s = e.target.closest('.sm-yazi'); if (!s) return;
        e.preventDefault();
        this.yaziSec(s.dataset.ad || null);
        this.menu(e, 'yazi');
      });
      this.kap.querySelector('#sm-suzgec').addEventListener('input', (e) => {
        const f = buyuk(e.target.value.trim());
        liste.querySelectorAll('.sm-cizgi').forEach(s => { s.hidden = !!f && !buyuk(s.dataset.ad).includes(f); });
      });
      this.kap.querySelector('#sm-uygula').addEventListener('click', () => this.seciliyeUygula('ikisi'));
      const boy = this.kap.querySelector('#sm-yazi-boy');
      boy.addEventListener('change', () => {
        const b = HaritaCAD.OlcuYardim.yaziBoyuAyarla(this.app, boy.value);
        boy.value = b;
        this.app.setCommandOutput(`Geçerli yazı boyu: ${b} birim — etiket, cephe/uzunluk yazısı ve ölçülendirme bunu kullanır`);
      });
    }

    menu(e, tur) {
      const ui = this.app.ui;
      if (!ui._kyMenu) return;
      ui._kyMenu([
        { ad: 'Geçerli Yap', fn: () => {} },
        { ad: 'Seçili Objelere Uygula', fn: () => this.seciliyeUygula(tur), pasif: !this.app.project.getSelectedFeatures().length }
      ], { x: e.clientX, y: e.clientY });
    }

    onizlemeleriCiz() {
      const renk = getComputedStyle(document.body).getPropertyValue('--text-primary').trim() || '#e6edf3';
      this.kap.querySelectorAll('.sm-cizgi').forEach(s => S.onizle(s.querySelector('canvas'), s.dataset.ad, renk));
    }

    cizgiSec(ad) {
      this.app.gecerliCizgiTipi = ad || 'DUZ';
      this.durumTazele();
      this.app.setCommandOutput(`Geçerli çizgi tipi: ${this.app.gecerliCizgiTipi}`);
    }

    yaziSec(ad) {
      this.app.gecerliYaziTipi = ad;
      this.durumTazele();
      this.app.setCommandOutput(`Geçerli yazı tipi: ${ad || 'Varsayılan'}`);
    }

    durumTazele() {
      const A = this.app;
      this.kap.querySelectorAll('.sm-cizgi').forEach(s => s.classList.toggle('secili', s.dataset.ad === A.gecerliCizgiTipi));
      this.kap.querySelectorAll('.sm-yazi').forEach(s => s.classList.toggle('secili', (s.dataset.ad || null) === (A.gecerliYaziTipi || null)));
      const d = document.getElementById('status-hat');
      if (d) d.textContent = A.gecerliCizgiTipi;
      const secili = this.kap.querySelector('.sm-cizgi.secili');
      if (secili && !secili.hidden && this.kap.offsetParent) secili.scrollIntoView({ block: 'nearest' });
    }

    /** tur: 'cizgi' | 'yazi' | 'ikisi' — tek geri alma adımı. */
    seciliyeUygula(tur) {
      const A = this.app, P = A.project;
      const secili = P.getSelectedFeatures().map(x => x.feature);
      if (!secili.length) { A.setCommandOutput('Semboloji: önce objeleri seçin'); return; }
      const cizgiTurleri = ['line', 'polyline', 'polygon', 'circle', 'arc', 'rectangle'];
      const eski = secili.map(f => ({ f, style: f.style ? JSON.parse(JSON.stringify(f.style)) : null }));
      let n = 0;
      for (const f of secili) {
        if ((tur === 'cizgi' || tur === 'ikisi') && cizgiTurleri.includes(f.type)) {
          f.style = f.style || {};
          if (A.gecerliCizgiTipi === 'DUZ') f.style.lineStyle = 'solid'; else f.style.lineStyle = A.gecerliCizgiTipi;
          n++;
        }
        if ((tur === 'yazi' || tur === 'ikisi') && f.type === 'text') {
          f.style = f.style || {};
          if (A.gecerliYaziTipi) f.style.fontFamily = A.gecerliYaziTipi; else delete f.style.fontFamily;
          n++;
        }
      }
      if (!n) { A.setCommandOutput('Semboloji: seçimde uygun obje yok (çizgi tipi → çizgi/alan/daire, yazı tipi → yazı)'); return; }
      const yeni = secili.map(f => ({ f, style: f.style ? JSON.parse(JSON.stringify(f.style)) : null }));
      const koy = (liste) => { for (const { f, style } of liste) f.style = style ? JSON.parse(JSON.stringify(style)) : null; A.requestRender(); };
      P.modified = true;
      P.history.push({ type: 'semboloji', undo: () => koy(eski), redo: () => koy(yeni) });
      A.requestRender();
      A.setCommandOutput(`Semboloji: ${n} objeye uygulandı`);
    }
  };
})();
