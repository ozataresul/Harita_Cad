/**
 * HaritaCAD - Netcad NCZ Dosya Okuyucu / Yazıcı
 *
 * İKİ AYRI OKUMA YOLU VARDIR:
 *
 * 1) YAPILANDIRILMIŞ NCZ  (imza: "HCNCZ1\0\0")
 *    HaritaCAD'in kendi yazdığı dosyalar. Katman tablosu ve tüm objeler
 *    float64 koordinatlarla kayıpsız saklanır, birebir geri okunur.
 *
 * 2) NETCAD NCZ (sezgisel tarama)
 *    Netcad'in kendi .ncz ikili formatı kapalı ve belgelenmemiştir; burada
 *    dosya içindeki float64 koordinat zincirleri taranarak çizgi/polyline
 *    geometrisi çıkarılır. Tabaka tablosu 29 baytlık kayıtlardan okunur.
 *    UYARI: Bu yol geometriyi tahmin eder, tam ayrıştırma değildir.
 *    Netcad'den eksiksiz veri almak için Netcad içinde
 *    "Proje > Farklı Kaydet > AutoCAD DXF" kullanılması önerilir.
 */

(function(root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.NCZParser = factory();
    if (root.HaritaCAD) {
      root.HaritaCAD.NCZParser = root.NCZParser;
    }
  }
}(typeof self !== 'undefined' ? self : this, function() {

  // ============================================================
  //  YAPILANDIRILMIŞ NCZ BİÇİMİ
  // ============================================================
  const MAGIC = 'HCNCZ1\0\0';          // 8 bayt
  const FORMAT_VERSION = 1;

  const utf8Encode = (s) => {
    if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(s);
    return new Uint8Array(Buffer.from(s, 'utf-8'));
  };
  const utf8Decode = (bytes) => {
    if (typeof TextDecoder !== 'undefined') return new TextDecoder('utf-8').decode(bytes);
    return Buffer.from(bytes).toString('utf-8');
  };

  /** Büyüyen ikili tampon */
  class ByteWriter {
    constructor(initial = 65536) {
      this.buf = new Uint8Array(initial);
      this.view = new DataView(this.buf.buffer);
      this.pos = 0;
    }
    _ensure(n) {
      if (this.pos + n <= this.buf.length) return;
      let cap = this.buf.length * 2;
      while (cap < this.pos + n) cap *= 2;
      const next = new Uint8Array(cap);
      next.set(this.buf);
      this.buf = next;
      this.view = new DataView(this.buf.buffer);
    }
    u8(v) { this._ensure(1); this.view.setUint8(this.pos, v); this.pos += 1; }
    u16(v) { this._ensure(2); this.view.setUint16(this.pos, v, true); this.pos += 2; }
    u32(v) { this._ensure(4); this.view.setUint32(this.pos, v, true); this.pos += 4; }
    f64(v) { this._ensure(8); this.view.setFloat64(this.pos, Number(v) || 0, true); this.pos += 8; }
    ascii(s) {
      const bytes = utf8Encode(s);
      this._ensure(bytes.length);
      this.buf.set(bytes, this.pos);
      this.pos += bytes.length;
    }
    str(s) {                                   // uint16 uzunluk + UTF-8 gövde
      const bytes = utf8Encode(s == null ? '' : String(s));
      this.u16(bytes.length);
      this._ensure(bytes.length);
      this.buf.set(bytes, this.pos);
      this.pos += bytes.length;
    }
    toUint8Array() { return this.buf.slice(0, this.pos); }
  }

  class ByteReader {
    constructor(arrayBuffer) {
      this.buf = new Uint8Array(arrayBuffer);
      this.view = new DataView(arrayBuffer);
      this.pos = 0;
    }
    u8() { const v = this.view.getUint8(this.pos); this.pos += 1; return v; }
    u16() { const v = this.view.getUint16(this.pos, true); this.pos += 2; return v; }
    u32() { const v = this.view.getUint32(this.pos, true); this.pos += 4; return v; }
    f64() { const v = this.view.getFloat64(this.pos, true); this.pos += 8; return v; }
    ascii(n) {
      let s = '';
      for (let i = 0; i < n; i++) s += String.fromCharCode(this.buf[this.pos + i]);
      this.pos += n;
      return s;
    }
    str() {
      const n = this.u16();
      const s = utf8Decode(this.buf.subarray(this.pos, this.pos + n));
      this.pos += n;
      return s;
    }
  }

  class NCZParser {
    /**
     * NCZ dosya verisini okur. İmzalı dosyalarda kayıpsız, Netcad
     * dosyalarında sezgisel tarama yolunu kullanır.
     * @param {ArrayBuffer|Uint8Array|Buffer} inputData
     * @returns {Object} { success, layers, features, stats }
     */
    static parse(inputData) {
      const arrayBuffer = NCZParser._toArrayBuffer(inputData);
      if (NCZParser.isStructured(arrayBuffer)) {
        return NCZParser.parseStructured(arrayBuffer);
      }
      return NCZParser.parseNetcadHeuristic(arrayBuffer);
    }

    static _toArrayBuffer(inputData) {
      if (inputData instanceof ArrayBuffer) return inputData;
      if (inputData && inputData.buffer instanceof ArrayBuffer) {
        return inputData.buffer.slice(inputData.byteOffset, inputData.byteOffset + inputData.byteLength);
      }
      const u8 = new Uint8Array(inputData);
      return u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength);
    }

    /** Dosya HaritaCAD imzasını taşıyor mu */
    static isStructured(inputData) {
      const arrayBuffer = NCZParser._toArrayBuffer(inputData);
      if (arrayBuffer.byteLength < MAGIC.length) return false;
      const head = new Uint8Array(arrayBuffer, 0, MAGIC.length);
      for (let i = 0; i < MAGIC.length; i++) {
        if (head[i] !== MAGIC.charCodeAt(i)) return false;
      }
      return true;
    }

    // ----------------------------------------------------------
    //  YAZMA
    // ----------------------------------------------------------
    /**
     * Projeyi yapılandırılmış NCZ olarak yazar.
     * @param {Object} project - { name, coordinateSystem, layers: [{ name, color, features: [] }] }
     * @returns {Uint8Array}
     */
    static write(project) {
      const w = new ByteWriter();
      const layers = project.layers || [];

      // --- Başlık ---
      w.ascii(MAGIC);
      w.u32(FORMAT_VERSION);
      w.u32(layers.length);
      let featureCount = 0;
      for (const l of layers) featureCount += (l.features || []).length;
      w.u32(featureCount);
      w.u32(0);                                        // bayraklar (ileride kullanım)
      w.str(project.name || 'HaritaCAD Projesi');
      w.str(project.coordinateSystem || 'ITRF96');

      // --- Tabaka (katman) tablosu ---
      for (const l of layers) {
        w.str(l.name || '0');
        w.str(l.color || '#ffffff');
        w.str(l.lineStyle || 'solid');
        w.u8(l.visible === false ? 0 : 1);
        w.u8(l.locked ? 1 : 0);
        w.f64(l.lineWidth != null ? l.lineWidth : 1.5);
        w.f64(l.opacity != null ? l.opacity : 1);
        w.f64(l.pointSize != null ? l.pointSize : 5);
      }

      // --- Objeler ---
      for (let li = 0; li < layers.length; li++) {
        for (const f of (layers[li].features || [])) {
          w.u16(li);
          w.str(f.type);
          w.str(f.style ? JSON.stringify(f.style) : '');
          w.str(f.properties ? JSON.stringify(f.properties) : '');
          NCZParser._writeGeometry(w, f);
        }
      }

      return w.toUint8Array();
    }

    static _writeGeometry(w, f) {
      const g = f.geometry || {};
      switch (f.type) {
        case 'point':
          w.f64(g.x); w.f64(g.y); w.f64(g.z || 0);
          break;
        case 'text':
          w.f64(g.x); w.f64(g.y); w.f64(g.z || 0);
          w.f64((f.style && f.style.rotation != null) ? f.style.rotation : (g.rotation || 0));
          w.str(g.text || (f.properties && f.properties.text) || '');
          break;
        case 'line':
          w.f64(g.x1); w.f64(g.y1); w.f64(g.z1 || 0);
          w.f64(g.x2); w.f64(g.y2); w.f64(g.z2 || 0);
          break;
        case 'polyline':
        case 'polygon': {
          const pts = g.points || [];
          w.u32(pts.length);
          for (const p of pts) { w.f64(p.x); w.f64(p.y); w.f64(p.z || 0); w.f64(p.bulge || 0); }
          break;
        }
        case 'rectangle':
          w.f64(g.x); w.f64(g.y); w.f64(g.z || 0); w.f64(g.width); w.f64(g.height);
          break;
        case 'circle':
          w.f64(g.cx); w.f64(g.cy); w.f64(g.cz || 0); w.f64(g.radius);
          break;
        case 'arc':
          w.f64(g.cx); w.f64(g.cy); w.f64(g.cz || 0); w.f64(g.radius);
          w.f64(g.startAngle); w.f64(g.endAngle);
          break;
        default:
          w.str(JSON.stringify(g));
          break;
      }
    }

    static _readGeometry(r, type) {
      switch (type) {
        case 'point':
          return { x: r.f64(), y: r.f64(), z: r.f64() };
        case 'text': {
          const x = r.f64(), y = r.f64(), z = r.f64(), rotation = r.f64();
          return { x, y, z, rotation, text: r.str() };
        }
        case 'line':
          return { x1: r.f64(), y1: r.f64(), z1: r.f64(), x2: r.f64(), y2: r.f64(), z2: r.f64() };
        case 'polyline':
        case 'polygon': {
          const n = r.u32();
          const points = [];
          for (let i = 0; i < n; i++) points.push({ x: r.f64(), y: r.f64(), z: r.f64(), bulge: r.f64() });
          return { points };
        }
        case 'rectangle':
          return { x: r.f64(), y: r.f64(), z: r.f64(), width: r.f64(), height: r.f64() };
        case 'circle':
          return { cx: r.f64(), cy: r.f64(), cz: r.f64(), radius: r.f64() };
        case 'arc':
          return {
            cx: r.f64(), cy: r.f64(), cz: r.f64(), radius: r.f64(),
            startAngle: r.f64(), endAngle: r.f64()
          };
        default:
          try { return JSON.parse(r.str()); } catch (e) { return {}; }
      }
    }

    // ----------------------------------------------------------
    //  YAPILANDIRILMIŞ OKUMA
    // ----------------------------------------------------------
    static parseStructured(inputData) {
      const arrayBuffer = NCZParser._toArrayBuffer(inputData);
      const r = new ByteReader(arrayBuffer);

      r.ascii(MAGIC.length);
      const version = r.u32();
      if (version > FORMAT_VERSION) {
        throw new Error(`NCZ sürümü desteklenmiyor (dosya v${version}, uygulama v${FORMAT_VERSION})`);
      }
      const layerCount = r.u32();
      const featureCount = r.u32();
      r.u32();                                          // bayraklar
      const projectName = r.str();
      const coordinateSystem = r.str();

      const layers = [];
      for (let i = 0; i < layerCount; i++) {
        const name = r.str();
        const color = r.str();
        const lineStyle = r.str();
        const visible = r.u8() === 1;
        const locked = r.u8() === 1;
        const lineWidth = r.f64();
        const opacity = r.f64();
        const pointSize = r.f64();
        layers.push({ name, color, lineStyle, visible, locked, lineWidth, opacity, pointSize });
      }

      const features = [];
      for (let i = 0; i < featureCount; i++) {
        const layerIndex = r.u16();
        const type = r.str();
        const styleStr = r.str();
        const propsStr = r.str();
        const geometry = NCZParser._readGeometry(r, type);

        const layerName = (layers[layerIndex] && layers[layerIndex].name) || '0';
        let properties = {};
        try { if (propsStr) properties = JSON.parse(propsStr); } catch (e) { /* bozuk öznitelik yok sayılır */ }
        properties.layer = properties.layer || layerName;

        const feature = { type, layer: layerName, geometry, properties };
        if (styleStr) {
          try { feature.style = JSON.parse(styleStr); } catch (e) { /* stil yoksa katman stili kullanılır */ }
        }
        // İçe aktarma tarafı polyline/polygon için points alanını da bekliyor
        if (geometry.points) feature.points = geometry.points;
        if (type === 'text') feature.text = geometry.text;
        if (type === 'line') {
          feature.points = [
            { x: geometry.x1, y: geometry.y1 },
            { x: geometry.x2, y: geometry.y2 }
          ];
        }
        features.push(feature);
      }

      return {
        success: true,
        structured: true,
        projectName,
        coordinateSystem,
        layers,
        features,
        stats: { featureCount: features.length, layerCount: layers.length, format: 'HaritaCAD NCZ v' + version }
      };
    }

    // ----------------------------------------------------------
    //  NETCAD NCZ — SEZGİSEL TARAMA
    // ----------------------------------------------------------
    /**
     * Netcad ikili .ncz dosyasını sezgisel olarak çözer.
     *
     * Gerçek dosyalar incelenerek çıkarılan iki imza kullanılır:
     *
     *  1) TABAKA TABLOSU — kayıtlar `12 00 <uzunluk> <ad>` deseniyle
     *     dizilidir; ad Netcad'in ANSI (CP1254) kod sayfasındadır,
     *     yani "ÖNLEMPROJESİ" gibi Türkçe adlar doğru okunur.
     *
     *  2) NESNE KAYDI — her koordinat zincirinin önünde uzunluk öncüllü
     *     bir nesne adı (parsel/hat adı) bulunur, adı 16-23 baytlık sabit
     *     bir alan izler, sonra 24 baytlık adımlarla (Y, X, Z) çiftleri gelir.
     *
     * Nesnenin HANGİ tabakada olduğu bilgisi çözülemedi; tabaka ataması
     * geometri türüne göre tahmindir. Eksiksiz aktarım için Netcad'de
     * "Proje > Farklı Kaydet > AutoCAD DXF" kullanılmalıdır.
     */
    static parseNetcadHeuristic(inputData) {
      const arrayBuffer = NCZParser._toArrayBuffer(inputData);
      const uint8 = new Uint8Array(arrayBuffer);
      const view = new DataView(arrayBuffer);
      const totalBytes = view.byteLength;

      const layers = NCZParser._readLayerTable(uint8);

      // BİRİNCİL YOL — NESNE KAYIT DİZİNİ (NetCAD 8.5+).
      // Kayıtlar başlıklarından tanınır ve alanları sabit yerdedir; koordinat
      // "tarama" belirsizliği tamamen ortadan kalkar. Doğrulama: 78201412'de
      // nokta 968/968, çizgi 2225/2225, üçgen 1817/1817 DXF ile birebir.
      const kayitlar = NCZParser._scanRecords(view, uint8, totalBytes, layers.length);
      // Kayıt sayısı biçim kanıtı değildir. Bölüm sınırları dosyadaki gerçek
      // uzunluklarla doğrulanır; küçük projeler de aynı okuyucuyu kullanır.
      const kayitZinciriTam = NCZParser._kayitZinciriTam(view, totalBytes, kayitlar);
      const sonKayit = kayitlar[kayitlar.length - 1];
      // A complete typed end marker anchors recovery even when an older section
      // cannot be traversed. Entity count is never evidence of a valid format.
      const bitisDogrulandi = sonKayit && sonKayit.tip === 14 && sonKayit.bas + 6 + sonKayit.boy === totalBytes;
      const baslangicDogrulandi = kayitZinciriTam || NCZParser._kayitZinciriTam(view, totalBytes, kayitlar, true);
      if (baslangicDogrulandi || bitisDogrulandi) {
        // Stil/sembol tablolarındaki sayısal diziler çizim nesnesi değildir.
        // Yedek okuyucuyla aynı veri bölümü sınırını birincil yolda da uygula.
        const veriBas = view.getUint32(41, true);
        const zincirler = NCZParser._scanChains(view, uint8, totalBytes)
          .filter(c => c.offset >= veriBas);
        const uretilen = [];
        // BLOK TANIMLARI (tür 13 eklemeleri için) — bkz. _blokTanimlari
        const bloklar = NCZParser._blokTanimlari(view, uint8, totalBytes, kayitlar);
        const blokKayit = new Set();
        for (const [, b] of bloklar) for (const k of b.kayitlar) blokKayit.add(k.bas);
        const features = NCZParser._kayitlardanNesneler(
          view, uint8, totalBytes, layers, kayitlar, zincirler, uretilen, { bloklar, blokKayit });
        const perLayer = {};
        for (const f of features) perLayer[f.layer] = (perLayer[f.layer] || 0) + 1;
        const turSayisi = {};
        for (const k of kayitlar) turSayisi[k.tip] = (turSayisi[k.tip] || 0) + 1;
        // NCZ OLARAK GERİ YAZMA İSKELETİ.
        // Dosyanın nesne kayıtları dışındaki her şeyi (başlık, şablon tabloları,
        // yazı tipleri, stiller, projeksiyon XML'i, kuyruk) saklarız; yazarken
        // aynen geri konur. Böylece çözemediğimiz alanlar bozulmaz.
        const sonK = kayitlar[kayitlar.length - 1];
        const prototip = {};
        for (const k of kayitlar) if (prototip[k.tip] === undefined) prototip[k.tip] = { bas: k.bas, boy: k.boy };
        // Yeni çoklu doğru/alan için: düzeni bilinen (gövde = 105 + köşe×24) ilk tür 7 kaydı
        let prototip7 = null;
        for (const k of kayitlar) {
          if (k.tip === 7 && NCZParser._tur7KoseSayisi(uint8, view, k.bas, k.boy) >= 1) { prototip7 = { bas: k.bas, boy: k.boy }; break; }
        }
        // ÇİZGİ TİPİ: kayıttaki indeks (props.nczHatNo) dosyanın kendi tablosuna göre
        // ADA çevrilir ve nesnenin çizim biçimine yazılır (Semboloji desenden çizer).
        const hatTipleri = NCZParser.hatTipleri(uint8);
        // Sembol kütüphanesi adları (.NCS, dosyadaki sırayla): sembolün kütüphane sırası buna göre
        const sembolKutuphaneleri = NCZParser.sembolKutuphaneleri(uint8);
        for (const f of features) {
          const pr = f.properties;
          if (!pr || !pr.sembol || pr.sembolKutNo == null) continue;
          const ad = sembolKutuphaneleri[pr.sembolKutNo];
          if (ad) pr.sembolKut = ad;
        }
        if (hatTipleri.length) {
          for (const f of features) {
            const no = f.properties && f.properties.nczHatNo;
            if (!no || !hatTipleri[no]) continue;
            const ad = hatTipleri[no].ad;
            if (!ad || ad === 'DUZ') continue;
            f.properties.hatTipi = ad;
            f.style = Object.assign({}, f.style, { lineStyle: ad });
          }
        }
        const iskelet = {
          bayt: uint8,
          tabloBas: view.getUint32(13, true),
          tabloSon: view.getUint32(29, true),
          veriBas: view.getUint32(41, true),
          ilkKayit: kayitlar[0].bas,
          kuyrukBas: sonK.bas + 6 + sonK.boy,
          kayitSayisi: kayitlar.length,
          // Tüm kayıtların yeri ve hangilerinin nesne ürettiği: NCZ yazarken
          // SİLİNEN nesnenin kaydını atlayabilmek için gerekli (yoksa kaydın
          // baytları "aradaki boşluk" olarak kopyalanıp silme etkisiz kalıyor).
          kayitYeri: kayitlar.map(k => [k.bas, k.boy]),
          // GERÇEKTEN nesne üretmiş kayıtlar. Türüne bakıp varsaymak olmaz:
          // okunamayan (ör. sınır dışı koordinatlı) kayıtlar nesne üretmez ve
          // "silinmiş" sanılıp atılınca dosya bozuluyordu.
          nesneli: uretilen,
          tabakaAdlari: layers.map(l => l.name),
          tabakaAdsiz: layers.map(l => !!l.adsiz),          // boş (adsız) yuvalar: adla eşlenmez
          // Tabaka tablosunun hizası/adımı: yazıcı adları AYNI yere geri yazsın
          tabakaHiza: layers.hiza != null ? layers.hiza : 22,
          tabakaAdim: layers.adim || 29,
          eskiBicim: uint8[kayitlar[0].bas + 5] === 0,
          prototip,
          prototip7
        };

        return {
          success: true,
          layers,
          features,
          iskelet,
          layerMappingUnknown: false,
          fileLayerNames: layers.map(l => l.name),
          // Dosyaya gömülü çizgi tipi desenleri (metre cinsinden) — bkz. hatTipleri()
          hatTipleri: hatTipleri,
          // Kullanılan Netcad sembol kütüphaneleri (.NCS adları, dosyadaki sırayla)
          sembolKutuphaneleri,
          stats: {
            recordStreamVerified: kayitZinciriTam,
            featureCount: features.length,
            kayitSayisi: kayitlar.length,
            kayitTurleri: turSayisi,
            layerCount: layers.length,
            okumaYolu: 'kayit-dizini',
            perLayer
          }
        };
      }

      // YEDEK YOL — eski NetCAD (5.2) dosyaları: kayıt başlığı farklıdır,
      // koordinat zincirleri taranır.
      const markers = NCZParser._findLayerMarkers(uint8, layers.length);
      const chainsHam = NCZParser._scanChains(view, uint8, totalBytes);
      const textObjs = NCZParser._scanTexts(view, uint8, totalBytes);

      // HAYALET GEOMETRİ AYIKLAMA.
      // Bir YAZI kaydı da içinde float64 (Y,X) çiftleri taşır (ekleme noktası +
      // hizalama noktası). Zincir tarayıcısı bunları AYRICA okuyup her yazı için
      // sahte bir 2 noktalı çizgi ve sahte bir nokta üretiyordu — kullanıcının
      // "çizgiler parçalanıyor" dediği kirlilik buydu (10_NKOT katmanında
      // 930 yazının yanında 930 sahte nokta + 931 sahte çizgi çıkıyordu).
      // Çözüm: yazı kaydının bayt aralığına düşen zincirleri ele.
      const yaziAralik = textObjs
        .map(t => [t.recordStart, t.recordEnd - 1])
        .sort((p, q) => p[0] - q[0]);
      const yaziIcinde = (off) => {
        let lo = 0, hi = yaziAralik.length - 1;
        while (lo <= hi) {
          const m = (lo + hi) >> 1;
          if (off < yaziAralik[m][0]) hi = m - 1;
          else if (off > yaziAralik[m][1]) lo = m + 1;
          else return true;
        }
        return false;
      };
      let chains = yaziAralik.length ? chainsHam.filter(c => !yaziIcinde(c.offset)) : chainsHam;

      // 1) BAŞLIK/DİZİN BÖLGESİ.
      // Geometri ancak veri bölümünde (u32@41) başlar. Öncesindeki tarama
      // isabetleri başlığın KENDİ sınır alanını (@49..80) bile çizgi sanıyordu.
      const veriBas = totalBytes > 45 ? view.getUint32(41, true) : 0;
      if (veriBas > 0 && veriBas < totalBytes) {
        chains = chains.filter(c => c.offset >= veriBas);
      }

      // 2) ÇİZİM SINIRLARININ DIŞINDAKİ ZİNCİRLER.
      // Başlıkta (@49..80) çizimin gerçek sınırları yazılıdır. Tarama sırasında
      // yakalanan sahte koordinatlar bu kutunun kilometrelerce dışına düşüyor;
      // çizim ekrana sığdırılınca ortada minicik kalıyordu.
      let Y0 = NaN, X0 = NaN, Y1 = NaN, X1 = NaN;
      if (totalBytes > 88) {
        const a1 = view.getFloat64(49, true), b1 = view.getFloat64(57, true);
        const c1 = view.getFloat64(65, true), d1 = view.getFloat64(73, true);
        if ([a1, b1, c1, d1].every(v => isFinite(v)) && c1 > a1 && d1 > b1) {
          Y0 = a1; X0 = b1; Y1 = c1; X1 = d1;
          const py = Math.max(1, (c1 - a1) * 0.02), px = Math.max(1, (d1 - b1) * 0.02);
          chains = chains.filter(c => c.points.every(pt =>
            pt.y >= a1 - py && pt.y <= c1 + py && pt.x >= b1 - px && pt.x <= d1 + px));
        }
      }

      // 3) SINIR KUTUSU ÇİZGİLERİ.
      // Her nesnenin (ve her nesne GRUBUNUN) kaydından önce, sınır kutusunun
      // iki köşesi 16 bayt arayla durur. Tarayıcı bunları iki noktalı bir çizgi
      // sanıp kutunun KÖŞEGENİNİ çiziyordu — eski NetCAD dosyalarında çizimi
      // baştan başa kesen uzun çapraz çizgiler bunlar.
      //
      // İki ölçüt birlikte kullanılır:
      //  (a) BAYT: hemen ardından gelen zincirlerin birleşik sınırı tam olarak
      //      bu iki nokta ise (nesne ya da küçük grup kutusu);
      //  (b) GEOMETRİ: yalnız BÜYÜK kutular için (çizim köşegeninin %10'undan
      //      uzun) — içine tamamen giren en az 3 nesnenin birleşik sınırı tam
      //      olarak bu kutuysa. Ölçüt (b) küçük kutulara UYGULANMAZ: kısa bir
      //      çizginin kutusu tesadüfen birkaç ufak nesneyi sarabiliyor ve
      //      gerçek çizgiler siliniyordu.
      {
        const sirali = chains.slice().sort((p, q) => p.offset - q.offset);
        const sinir = sirali.map(c => {
          let ay = Infinity, by = -Infinity, ax = Infinity, bx = -Infinity;
          for (const pt of c.points) {
            if (pt.y < ay) ay = pt.y; if (pt.y > by) by = pt.y;
            if (pt.x < ax) ax = pt.x; if (pt.x > bx) bx = pt.x;
          }
          return [ay, by, ax, bx];
        });
        const buyuk = isFinite(Y0) ? Math.hypot(Y1 - Y0, X1 - X0) * 0.10 : Infinity;
        const kutu = new Set();
        for (let i = 0; i < sirali.length; i++) {
          const c = sirali[i];
          if (c.name || c.points.length !== 2) continue;
          const ay = sinir[i][0], by = sinir[i][1], ax = sinir[i][2], bx = sinir[i][3];
          if (by - ay < 1e-6 || bx - ax < 1e-6) continue;      // eksen hizalı çizgi kutu olamaz
          const e = Math.max(1e-3, (by - ay + bx - ax) * 1e-6);

          // (a) bayt penceresi — birikimli birleşim
          // Pencere DAR tutulur (≈250 bayt, en çok 4 zincir): kutu, nesnesinin
          // hemen önündedir (~91 bayt). Geniş pencerede birikimli birleşim
          // rastgele denk gelip GERÇEK çizgileri siliyordu.
          let ny = Infinity, xy = -Infinity, nx = Infinity, xx = -Infinity, bulundu = false;
          let bakilan = 0;
          for (let j = i + 1; j < sirali.length && sirali[j].offset - c.offset <= 250 && bakilan < 4; j++) {
            if (kutu.has(sirali[j])) continue;
            bakilan++;
            const q = sinir[j];
            if (q[0] < ny) ny = q[0]; if (q[1] > xy) xy = q[1];
            if (q[2] < nx) nx = q[2]; if (q[3] > xx) xx = q[3];
            if (Math.abs(ny - ay) < e && Math.abs(xy - by) < e &&
                Math.abs(nx - ax) < e && Math.abs(xx - bx) < e) { bulundu = true; break; }
          }
          // (b) büyük kutu — geometrik kapsama
          if (!bulundu && Math.hypot(by - ay, bx - ax) >= buyuk) {
            let gy = Infinity, gY = -Infinity, gx = Infinity, gX = -Infinity, say = 0;
            for (let j = 0; j < sirali.length; j++) {
              if (j === i || kutu.has(sirali[j])) continue;
              const q = sinir[j];
              if (q[0] >= ay - e && q[1] <= by + e && q[2] >= ax - e && q[3] <= bx + e) {
                say++;
                if (q[0] < gy) gy = q[0]; if (q[1] > gY) gY = q[1];
                if (q[2] < gx) gx = q[2]; if (q[3] > gX) gX = q[3];
              }
            }
            if (say >= 3 && Math.abs(gy - ay) < e && Math.abs(gY - by) < e &&
                Math.abs(gx - ax) < e && Math.abs(gX - bx) < e) bulundu = true;
          }
          if (bulundu) kutu.add(c);
        }
        if (kutu.size) chains = chains.filter(c => !kutu.has(c));
      }

      // HAYALET GEOMETRİ — YAPISAL ELEK.
      // Gerçek bir nesne kaydı `<u32 ?> <u32 TABAKA> <sıfır dolgu> <Y><X>…`
      // düzeniyle başlar; tabaka indeksi bu yüzden koordinattan geriye doğru
      // okunabilir (bkz. tabakaOku). Kaydın ORTASINDAN yakalanan koordinatlarda
      // böyle bir başlangıç yoktur.
      //
      // Yankının iki kaynağı vardı:
      //  · NOKTA kaydı koordinatının ÜÇ kopyasını taşır (nokta + simgenin iki
      //    çizim kolu) → her nokta için sahte bir sıfır-uzunluk çizgi;
      //  · her ÇİZGİ kaydının uç noktaları ayrıca tek nokta olarak da okunuyordu
      //    → şev katmanında 1.496 çizginin yanında 2.992 sahte nokta.
      // 78201412'de bu 11.200 sahte nesne demekti; kullanıcının gördüğü
      // "çizgiler parçalanıyor / nokta yığını" görüntüsünün kaynağı buydu.
      //
      // Gerçek ÖLÇÜ noktalarının kaydı farklı düzendedir (adı hemen önündedir,
      // tabaka u32'si okunmaz) — bu yüzden ADI OLANLAR daima korunur.
      const NK = chains.length;

      // SIFIR UZUNLUKTA ÇİZGİLER → NOKTA.
      // Bir NOKTA kaydının simge kolları, iki ucu aynı yerde olan sahte bir
      // çizgi üretir. Bunları SİLMEK olmaz: bazı noktalar (ör. ruhsat köşeleri)
      // dosyada YALNIZCA bu biçimde yakalanıyor — silinince 12 köşenin 9'u
      // kayboluyordu. Bu yüzden noktaya çevrilir, sonra koordinata göre
      // tekilleştirilir (adı olan kopya tercih edilir).
      chains = chains.map(c => (c.points.length === 2 &&
          Math.hypot(c.points[0].x - c.points[1].x, c.points[0].y - c.points[1].y) < 1e-4)
        ? Object.assign({}, c, { points: [c.points[0]] }) : c);

      const tabakaOkunur = (off) => {
        let z = off - 1;
        const dip = Math.max(0, off - 64);
        while (z > dip && uint8[z] === 0) z--;
        if (z < 3 || z + 4 > totalBytes) return false;
        return view.getUint32(z, true) < layers.length;
      };
      // Elek yalnızca bu düzenin GEÇERLİ olduğu dosyalarda uygulanır. Eski
      // (NetCAD 5.2) dosyalarda kayıt düzeni başkadır; orada elek her şeyi
      // silerdi, bu yüzden okunabilirlik oranı düşükse dokunulmaz.
      const okunabilir = chains.reduce((n, c) => n + (tabakaOkunur(c.offset) ? 1 : 0), 0);
      if (chains.length && okunabilir / chains.length >= 0.15) {
        chains = chains.filter(c => c.name || tabakaOkunur(c.offset));
      }
      // Aynı koordinatta birden çok NOKTA kalmasın (kayıt + simge yankısı);
      // adı olan kopya tutulur.
      const noktaKilit = new Map();
      chains = chains.filter(c => {
        if (c.points.length !== 1) return true;
        const k = Math.round(c.points[0].x * 1000) + '|' + Math.round(c.points[0].y * 1000);
        const eski = noktaKilit.get(k);
        if (eski === undefined) { noktaKilit.set(k, c); return true; }
        if (!eski.name && c.name) { eski.__at = false; noktaKilit.set(k, c); return true; }
        return false;
      });
      chains = chains.filter(c => c.__at !== false);
      const yankiSayisi = NK - chains.length;

      // Geometri ve yazıları dosya sırasına göre birleştir, her birine
      // kendinden önceki en son tabaka işaretçisini ata
      const sorted = chains.map(c => ({ kind: 'geo', offset: c.offset, chain: c }))
        .concat(textObjs.map(t => ({ kind: 'text', offset: t.offset, text: t })))
        .sort((a, b) => a.offset - b.offset);
      // NESNENİN TABAKASI — DOĞRUDAN KAYITTAN.
      // Kayıt düzeni: … <u32 ?> <u32 TABAKA İNDEKSİ> <sıfır dolgu> <Y f64><X f64>…
      // Yani koordinattan geriye doğru sıfırlar atlanınca son sıfır-dışı baytta
      // tabaka indeksinin u32'si başlar. 78201412'de DXF ile karşılaştırıldı:
      // 67_SEV 1496=1496, 23_ORMANOCAKYOLU 114=114, 19_KESIT 84=84,
      // 124_RUHSAT_ISLETME 13=13 — birebir. Bu, işaretçi sezgiselinden (blok
      // başlangıcı arayan _findLayerMarkers) çok daha güvenilir; işaretçiler
      // yalnızca bu okuma tutmadığında yedek olarak kullanılır.
      const tabakaOku = (off) => {
        let z = off - 1;
        const dip = Math.max(0, off - 64);
        while (z > dip && uint8[z] === 0) z--;
        if (z < 3 || z + 4 > totalBytes) return -1;
        const v = view.getUint32(z, true);
        return (v >= 0 && v < layers.length) ? v : -1;
      };

      let mi = 0;
      let aktif = markers.length ? markers[0].layerIndex : 0;

      const features = [];
      for (const item of sorted) {
        while (mi < markers.length && markers[mi].at <= item.offset) {
          aktif = markers[mi].layerIndex;
          mi++;
        }
        // Yazı kaydında koordinat t-90'da; tabaka u32'si onun öncesindedir.
        const dogrudan = tabakaOku(item.kind === 'text' ? item.text.coordinateOffset : item.offset);
        const li = dogrudan >= 0 ? dogrudan : aktif;
        const layerName = (layers[li] && layers[li].name) || '0';

        if (item.kind === 'text') {
          const t = item.text;
          features.push({
            type: 'text',
            layer: layerName,
            geometry: { x: t.x, y: t.y, z: t.z, rotation: t.rotation, text: t.text },
            text: t.text,
            style: { fontSize: t.height, rotation: t.rotation },
            properties: { layer: layerName, text: t.text, source: 'Netcad NCZ' }
          });
          continue;
        }

        const chain = item.chain;
        const pts = chain.points.map(p => ({ x: p.x, y: p.y }));
        const props = {
          layer: layerName,
          source: 'Netcad NCZ',
          name: NCZParser._nesneAdi(chain.name)
        };

        if (pts.length === 1) {
          props.z = chain.points[0].z;
          features.push({
            type: 'point',
            layer: layerName,
            geometry: { x: pts[0].x, y: pts[0].y },
            properties: props
          });
        } else {
          // Başı ve sonu çakışan zincir kapalı alandır
          const first = pts[0], last = pts[pts.length - 1];
          const closed = pts.length >= 4 && Math.hypot(first.x - last.x, first.y - last.y) < 0.01;
          const ring = closed ? pts.slice(0, -1) : pts;
          props.vertexCount = ring.length;
          features.push({
            type: closed ? 'polygon' : 'polyline',
            layer: layerName,
            points: ring,
            geometry: { points: ring },
            properties: props
          });
        }
      }

      const perLayer = {};
      for (const f of features) perLayer[f.layer] = (perLayer[f.layer] || 0) + 1;

      return {
        success: true,
        layers,
        features,
        // Tabaka ataması artık nesne kaydından DOĞRUDAN okunuyor; uyarı ancak
        // hem doğrudan okuma hem işaretçiler başarısızsa (tek tabakaya düşünce)
        // gösterilir.
        layerMappingUnknown: Object.keys(perLayer).length <= 1,
        recoveryWarning: 'NCZ kayıt dizini doğrulanamadı; kurtarma okumasında nesne türleri ve tabakalar kesin değildir.',
        fileLayerNames: layers.map(l => l.name),
        stats: {
          okumaYolu: 'kurtarma-taramasi',
          recordStreamVerified: false,
          totalChains: chains.length,
          hayaletAyiklanan: chainsHam.length - chains.length,
          simgeYankisi: yankiSayisi,
          featureCount: features.length,
          namedCount: chains.filter(c => c.name).length,
          layerMarkers: markers.length,
          layerCount: layers.length,
          perLayer
        }
      };
    }

    /**
     * YAZI nesnelerini bulur.
     *
     * Kayıt sonu deseni (gerçek dosyalarla doğrulandı):
     *
     *     ... [float64 Y][float64 X] ... [tip] [bayrak] 01 [uzunluk] [metin]
     *
     * İki yazı kaydı tipi vardır; alan ofsetleri (metin başına göre)
     * .ncz + .dxf çifti karşılaştırılarak ölçüldü:
     *
     *   tip 0x52 (tablo yazısı) : Y = -76 (f64), X = -68 (f64), yükseklik = -12 (f32)
     *   tip 0x4C (açıklama)     : Y = -90 (f64), X = -82 (f64), yükseklik = -16 (f64)
     *
     * Ofset tutmazsa geriye doğru en yakın (Y, X) çifti aranır.
     */
    /**
     * NESNE KAYIT DİZİNİ (NetCAD 8.5 ve üzeri) — KESİN OKUMA.
     *
     * Netcad, her nesneyi sabit başlıklı bir kayıt olarak yazar:
     *
     *     15|16  <boy+1>  00 00 00  <T> <T>  <tabaka>   <-- 8 baytlık başlık
     *     ^^^^^  ^^^^^^^  ^^^^^^^^  ^^^^^^^  ^^^^^^^^
     *     imza   kayıt    üç sıfır  nesne    tabaka tablosundaki sıra
     *            uzunluğu           türü (iki kez yazılır)
     *
     * Başlıktan sonraki gövde D ile gösterilir. Alan yerleşimi (78201412 ve
     * 2022 YENİCE dosyalarının .NCZ + .DXF çiftleriyle BİREBİR doğrulandı):
     *
     *     D+0            birincil koordinat  <Y float64><X float64>  — HER TÜRDE
     *     D+16           kot (float32)                       — tür 1
     *     D+78           yarıçap (float64)                   — tür 3
     *     D+78, D+98     2. ve 3. köşe                       — tür 12
     *     D+(boy-22)     ikinci uç                           — tür 2
     *
     * Tür kodları:  1=nokta  2=çizgi  3=daire  5=yazı  12=üçgen(3DFACE)
     *
     * DOĞRULAMA (78201412 — 6.265 kayıt):
     *     nokta  968/968      çizgi  2225/2225      üçgen 1817/1817
     * yani çizim TAM olarak Netcad'in yazdığı gibi okunuyor.
     *
     * NEDEN ŞART: eskiden koordinatlar sabit adımlarla "taranıyordu". Kayıt
     * hem nesnenin köşelerini HEM DE sınır kutusunun dört köşesini taşıdığı
     * için tarayıcı çoğu zaman köşegen yerine kutunun kenarını okuyordu —
     * ekranda üçgen modelin ve şev çizgilerinin birbirine karışmasının
     * (%8 doğru kenar) sebebi buydu. Kayıt dizini bu belirsizliği kaldırır.
     *
     * Kayıt uzunluğu başlıkta yazdığı için dizide ZİNCİRLEME yürünür; kayıt
     * ortasına denk gelen sahte imzalar (78201412'de 114 tane) böylece elenir.
     */
    /**
     * Kayıt dizininden nesneleri kurar (bkz. _scanRecords).
     * Yazılar ayrı okunur (_scanTexts, %100 doğrulandı); çok köşeli
     * polyline'lar kayıt dizininde DEĞİLDİR — onlar 24 baytlık (Y,X,Z)
     * zincirler hâlinde saklanır ve zincir tarayıcısından alınır.
     */
    static _kayitlardanNesneler(view, u8, totalBytes, layers, kayitlar, chains, uretilen, secenek = {}) {
      const adBloklari = NCZParser._adBloklari(u8);   // 10'dan uzun nokta adları (bkz. _adBloklari)
      const yaziTip = NCZParser.yaziTipleri(u8);      // ['ARIAL.NCF', 'F1.NCF', …] (bkz. yaziTipleri)
      // Kabul penceresi dosyanın kendi sınırlarından (başlık @49..80).
      // Blok tanımı okunurken (yerel koordinat) pencere uygulanmaz.
      let yMin = -1e12, yMax = 1e12, xMin = -1e12, xMax = 1e12;
      if (totalBytes > 88 && !secenek.pencereYok) {
        const a = view.getFloat64(49, true), b = view.getFloat64(57, true);
        const c = view.getFloat64(65, true), d = view.getFloat64(73, true);
        if ([a, b, c, d].every(v => isFinite(v)) && c > a && d > b) {
          // PAY: başlıktaki sınırlar her zaman güncel değil (27.09.2026: PLAN_CAD_0.NCZ'de
          // çizim sınırın 244 m dışına taşmış, 16 çoklu doğru atılıyordu). Pay %5 → %25
          // (en az 50 m). Amaç yalnız yerel koordinatlı (0,0 çevresindeki) blok/sembol
          // tanımlarını elemek; onlar ülke koordinatlı çizimden kilometrelerce uzakta.
          const py = Math.max(50, (c - a) * 0.25), px = Math.max(50, (d - b) * 0.25);
          yMin = a - py; yMax = c + py; xMin = b - px; xMax = d + px;
        }
      }
      // KABUL (27.09.2026): başlıktaki sınır bayat olabiliyor (GESSAHASISON'da çizim 2 km
      // dışarıda). Blok TANIMLARI artık kendi bölümlerinden biliniyor; o bölümde olmayan
      // kayıt, büyük (ülke) koordinatlıysa sınır dışında da kabul edilir. Orijin çevresindeki
      // (|x|,|y| < 10 km) sınır dışı kayıtlar eskisi gibi elenir (sembol tanımları).
      const blokKayit = secenek.blokKayit || null;
      let genis = false;                              // bu kayıt için geniş kabul
      const kabul = (y, x) => {
        if (y >= yMin && y <= yMax && x >= xMin && x <= xMax) return true;
        // Ülke koordinatı POZİTİFTİR; negatif büyük değer yerel tanımın taban kaydırmasıdır
        // (KIŞLA_KAHVECİ.NCZ: D+0 = -4.552.019, köşeler ±800)
        return genis && y >= 0 && x >= 0 && (y > 1e4 || x > 1e4) && y < 1e8 && x < 1e8;
      };
      const oku = (D, o) => {
        if (D + o < 0 || D + o + 16 > totalBytes) return null;
        const y = view.getFloat64(D + o, true), x = view.getFloat64(D + o + 8, true);
        if (!isFinite(y) || !isFinite(x)) return null;
        if (!kabul(y, x)) return null;
        return { x: x, y: y };
      };
      const ad = (li) => (layers[li] && layers[li].name) || '0';
      const features = [];
      const araliklar = [];
      const tur7Okunan = new Set();          // köşeleri kayıttan doğrudan okunan tür 7 kayıtları
      // Tür 15'in özellik listesi başlıktaki boyu AŞIP sonraki kayda kadar sürüyor
      const sonrakiBas = new Map();
      for (let i = 0; i < kayitlar.length; i++) sonrakiBas.set(kayitlar[i].bas, i + 1 < kayitlar.length ? kayitlar[i + 1].bas : totalBytes);
      const say0 = () => features.length;

      for (const k of kayitlar) {
        const D = k.D, L = ad(k.tabaka);
        const oncekiSayi = say0();
        genis = !!blokKayit && !blokKayit.has(k.bas);
        araliklar.push([k.bas, D + Math.max(k.boy, 8), k.tabaka, k.tip, k.boy]);
        // Kaynak kaydın bayt aralığı: NCZ olarak geri yazarken DEĞİŞMEYEN
        // nesneler birebir bu baytlarla yazılır (bilinmeyen alanlar korunur).
        const props = { layer: L, source: 'Netcad NCZ', nczTur: k.tip,
                        nczBas: k.bas, nczBoy: k.boy };
        // ÇİZGİ TİPİ — 25.09.2026'da çözüldü. Nesne kaydında D+25 (eski dosyalarda
        // D+24'e de aynı değer yazılmış), DOSYANIN KENDİ gömülü çizgi tipi tablosuna
        // indekstir (bkz. hatTipleri). Tablo dosyadan dosyaya değiştiği için indeks
        // değil, çözülen AD kullanılır.
        // DOĞRULAMA (kullanıcının 60 çiziminde): DERE → KANALIZAS, HAT_SAĞ/HAT_SOL →
        // KANALIZAS, SEVUST/SEVALT → ŞEV-2, kadastro sınır işaretleri → ÇİT/TEL/DUVAR/TONÇ.
        // İndeks dosyalara göre 40/42/48/49/54 iken çözülen ad hep aynı çıkıyor.
        const hatNo = u8[D + 25] || u8[D + 24];
        if (hatNo) props.nczHatNo = hatNo;

        if (k.tip === 1) {                                   // NOKTA
          // D+0 noktanın kendisi, D+42..73 sembol kutusudur (166.391 nokta kaydında
          // ölçüldü: D+0 kutunun içinde, D+42 kutunun köşesi; fark <1 cm). Eskiden
          // D+42 okunuyordu.
          const primary = oku(D, 0), p = primary || oku(D, 42);
          if (!p) continue;
          props.nczPointOffset = primary ? 0 : 42;
          let z = 0;
          if (D + 20 <= totalBytes) {
            const v = view.getFloat32(D + 16, true);
            if (isFinite(v) && Math.abs(v) < 1e5) z = v;
          }
          props.z = z;
          // NOKTA ADI (D+78 uzunluk, D+79..88; 10'dan uzunsa kaydın önündeki öğe) — bkz.
          // _noktaAdi. Okunmadığı için adlandırılmış noktalar kaydedip açınca adsız
          // geliyordu (29.09.2026); uzun adlar 10 karaktere kısalıyordu (03.11.2026).
          const adA = NCZParser._noktaAdi(u8, D, adBloklari.get(k.bas));
          if (adA.durum === 'ad') props.name = NCZParser._nesneAdi(adA.ad);
          if (adA.durum === 'okunamaz') props.nczAdOkunamaz = true;   // yazarken dokunma
          features.push({ type: 'point', layer: L, geometry: { x: p.x, y: p.y }, properties: props });

        } else if (k.tip === 2) {                            // ÇİZGİ
          const a = oku(D, 0), b = oku(D, k.boy - 22);
          if (!a || !b) continue;
          // İki uç <Y f64><X f64><Z f32> olarak saklanır.
          a.z = view.getFloat32(D + 16, true);
          b.z = view.getFloat32(D + k.boy - 6, true);
          if (!Number.isFinite(a.z) || !Number.isFinite(b.z)) continue;
          props.vertexCount = 2;
          features.push({ type: 'polyline', layer: L, points: [a, b],
                          geometry: { points: [a, b] }, properties: props });

        } else if (k.tip === 3) {                            // DAİRE
          const c = oku(D, 0);
          if (!c) continue;
          let r = 0;
          if (k.boy >= 88 && D + 86 <= totalBytes) {
            const v = view.getFloat64(D + 78, true);
            if (isFinite(v) && v > 0 && v < 1e6) r = v;
          }
          // ADLI ÇEŞİT (27.09.2026): 0x16 başlıklı, 28 bayt uzun kayıt; D+89'da ad
          // ("@BLKN279", "74E85"), yarıçap D+106. Sınır kutusuyla sınanır (çap = kutu).
          // Eskiden okunmuyordu: 1.705 dosyada 647 daire (KARABÜK_İMAR, kayak merkezi…).
          if (!r && k.boy >= 116 && D + 114 <= totalBytes) {
            const v = view.getFloat64(D + 106, true);
            const kMin = oku(D, 42), kMaks = oku(D, 58);
            const kutuR = kMin && kMaks ? Math.abs(kMaks.y - kMin.y) / 2 : NaN;
            if (isFinite(v) && v > 0 && v < 1e6 && (!(kutuR > 0) || Math.abs(kutuR - v) <= Math.max(0.01, v * 0.01))) {
              r = v; props.nczDaireOfs = 106;
            }
          }
          if (!r) continue;
          // Merkez/radyus gerçek daire olarak tutulur; ekran örneklemesi geometri değildir.
          const z = view.getFloat32(D + 16, true);
          if (!Number.isFinite(z)) continue;
          props.yaricap = r;
          features.push({ type: 'circle', layer: L,
                          geometry: { cx: c.x, cy: c.y, cz: z, radius: r }, properties: props });

        } else if (k.tip === 4) {                            // YAY (ark)
          // 23.09.2026, TIR_KANALİZASYON.NCZ (BETON_DMS_20'de 30 yay) ile çözüldü:
          //   D+0  merkez <Y f64><X f64>   D+78 yarıçap f64
          //   D+96 başlangıç açısı, D+104 bitiş açısı (radyan, +x'ten saat yönünün tersi)
          // DOĞRULAMA: bu alanlardan hesaplanan sınır kutusu, kayıttaki kutuyla
          // (D+42 min, D+58 maks) 30 yayın 28'inde <5 cm, ikisinde 0,43 m uyuyor.
          const c = oku(D, 0);
          if (!c) continue;                                   // yerel koordinatlı tanım parçası
          // 0x16 başlıklı ADLI çeşit (142 bayt): yarıçap/açılar 28 bayt ileride
          // (D+106, D+124, D+132) — 27.09.2026, KARABÜK_İMAR YOL_YOL/PL_KURP: 214 yay
          const e4 = (u8[k.bas] === 0x16 && k.boy >= 140) ? 28 : 0;
          if (e4) props.nczEk = e4;
          if (D + 112 + e4 > totalBytes) continue;
          const yaricap = view.getFloat64(D + 78 + e4, true);
          const a1 = view.getFloat64(D + 96 + e4, true), a2 = view.getFloat64(D + 104 + e4, true);
          if (!(isFinite(yaricap) && yaricap > 0 && yaricap < 1e6)) continue;
          if (!(isFinite(a1) && isFinite(a2)) || Math.abs(a1) > 100 || Math.abs(a2) > 100) continue;
          const zy = view.getFloat32(D + 16, true);
          props.yaricap = yaricap;
          features.push({ type: 'arc', layer: L,
                          geometry: { cx: c.x, cy: c.y, cz: isFinite(zy) ? zy : 0,
                                      radius: yaricap, startAngle: a1, endAngle: a2 },
                          properties: props });

        } else if (k.tip === 6) {                            // SEMBOL (Netcad "Sembol")
          // 23.09.2026, TIR_KANALİZASYON.NCZ (BACASMBL tabakası, 46 baca sembolü):
          //   D+0   yerleştirme noktası  <Y f64><X f64>      (46/46 dünya koordinatı;
          //         42'si kanalizasyon hattının köşesine 0,00 m'de oturuyor)
          //   D+42  sembol kutusu min <Y,X>,  D+58  kutu maks <Y,X>   (2,10 × 2,10 m)
          //   D+78  f32 sembol boyu (0,70)          D+16  f32 (dosyada sabit 393,86)
          // Sembolün ŞEKLİ NCZ'de yok, Netcad'in .NCS kütüphanesinden gelir (aşağıda
          // glif no + kütüphane sırası; çizim js/ncs.js, ölçek boy × genislik/32).
          // Yerel koordinatlı tür 6 kayıtları (tabaka "0") sembol TANIMIDIR: oku()
          // dosya sınırları dışında kaldıkları için null döner, nesne üretilmez.
          const p = oku(D, 0);
          if (!p) continue;
          const kMin = oku(D, 42), kMaks = oku(D, 58);
          if (kMin && kMaks) {
            const gx = Math.abs(kMaks.x - kMin.x), gy = Math.abs(kMaks.y - kMin.y);
            if (gx > 0 && gy > 0 && gx < 1e5 && gy < 1e5) props.sembolKutu = { x: gx, y: gy };
          }
          if (D + 82 <= totalBytes) {
            const b = view.getFloat32(D + 78, true);
            if (isFinite(b) && b > 0 && b < 1e4) props.sembolBoy = b;
          }
          // 25.09.2026: SEMBOLÜN KENDİSİ — D+86 glif numarası, D+88 kütüphane sırası
          // (dosyadaki .NCS listesinde), D+82 açı (f32 radyan). Kurulu Netcad'in
          // kütüphanesinden gerçek şekli çizilir (js/ncs.js). Doğrulama: rogar kapağı
          // D+86 = 15 → PLAN.INI "15=Rogar Kapağı", glif 15 = ⊕.
          if (D + 89 <= totalBytes) {
            props.sembolNo = u8[D + 86];
            props.sembolKutNo = u8[D + 88];
            const aci = view.getFloat32(D + 82, true);
            if (isFinite(aci) && Math.abs(aci) < 100) props.sembolAci = aci;
          }
          props.sembol = true;
          features.push({ type: 'point', layer: L, geometry: { x: p.x, y: p.y }, properties: props });

        } else if (k.tip === 10 || k.tip === 11) {
          // TÜR 10 = ÇİZİM PENCERESİ (pafta çerçevesi, CIZPEN tabakası)
          // TÜR 11 = PAFTA İNDEKSİ (PINDEX tabakaları)
          // 25.09.2026'da çözüldü — ikisi de dikdörtgen + ad taşır:
          //   D+42  sol-alt <Y,X>      D+58  sağ-üst <Y,X>
          //   D+78  <uzunluk><ad>  (ör. "CIZPEN-2", "F30-A-11-B-1-A")
          // 250 dosyada 696 + 305 kayıt; eskiden hiçbiri okunmuyordu.
          const a = oku(D, 42), b = oku(D, 58);
          if (!a || !b) continue;
          if (!(Math.abs(b.x - a.x) > 1e-6 && Math.abs(b.y - a.y) > 1e-6)) continue;
          const adN = u8[D + 78];
          let adi = null;
          if (adN >= 1 && adN <= 40 && D + 79 + adN <= k.bas + 6 + k.boy) {
            const by = [];
            let ok2 = true;
            for (let m = 0; m < adN; m++) { const c = u8[D + 79 + m]; if (c < 32 || c === 127) { ok2 = false; break; } by.push(c); }
            if (ok2) adi = NCZParser._cp1254(by).trim() || null;
          }
          const kose = [{ x: a.x, y: a.y }, { x: b.x, y: a.y }, { x: b.x, y: b.y }, { x: a.x, y: b.y }];
          features.push({
            type: 'polygon', layer: L, points: kose, geometry: { points: kose },
            properties: Object.assign({}, props, { name: adi, vertexCount: 4,
              pafta: k.tip === 11 || undefined, cizimPenceresi: k.tip === 10 || undefined })
          });

        } else if (k.tip === 5) {                            // YAZI
          // Metin kaydın SONUNDA durur: uzunluk D+89, dize D+90 (CP1254),
          // yazı yüksekliği D+78 (float32). Her iki NetCAD sürümünde de
          // %100 doğrulandı (78201412: 1245/1245).
          const p0 = oku(D, 0);
          if (!p0) continue;
          if (D + 90 > totalBytes) continue;
          // <uzunluk><dize> okuyucusu
          const dizeOku = (q) => {
            const kayitSonu = Math.min(totalBytes, k.bas + 6 + k.boy);
            if (q < D || q + 1 > kayitSonu) return null;
            const n = u8[q];
            if (n < 1 || q + 1 + n > kayitSonu) return null;
            const by = [];
            for (let m = 0; m < n; m++) {
              const ch = u8[q + 1 + m];
              if (ch < 32 || ch === 127) return null;
              by.push(ch);
            }
            return { s: NCZParser._cp1254(by), son: q + 1 + n };
          };
          const icRef = /^@[A-Z]{2,8}\d+$/;
          // DİZENİN YERİ: normal kayıtta D+89. Kaydın önü 28 bayt daha uzun olan
          // çeşitte (yükseklik D+78 yerine D+106'da olan aynı çeşit) dize D+117'dedir.
          // 25.09.2026: 120 dosyalık taramada okunamayan 1.926 yazının 1.041'i bu
          // çeşitti (ör. ortakcıkGÖLETİ6_ED50.NCZ, KOLTUCAK tabakası: "6", "5", "91"…).
          let d0 = dizeOku(D + 89), d0Ofs = 89;
          if (!d0 || (icRef.test(d0.s) && !dizeOku(d0.son))) {
            const alt = dizeOku(D + 117);
            if (alt && alt.s.trim() && !icRef.test(alt.s)) { d0 = alt; d0Ofs = 117; }
          }
          if (!d0) continue;
          props.nczYaziOfs = d0Ofs;                // yazıcı metni AYNI yere geri yazsın
          let metin = d0.s;
          // Yazı bir TABLO ALANINA bağlıysa ilk dize `@TAB…` referansıdır;
          // ekranda görünen metin hemen ardından ikinci bir <uzunluk><dize>
          // olarak gelir (ör. "@TAB140506" → "Nokta"). Referans çizilmez.
          if (icRef.test(metin)) {
            metin = '';
            const sinir = Math.min(totalBytes, D + k.boy);
            for (let q = d0.son; q < sinir; q++) {
              const d1 = dizeOku(q);
              if (d1 && d1.s.trim() && !icRef.test(d1.s)) { metin = d1.s; break; }
            }
          }
          if (!metin.trim()) continue;
          // YAZI YÜKSEKLİĞİ.
          // Normal yazıda D+78; TABLO ALANINA BAĞLI yazıda kaydın önü 28 bayt
          // daha uzundur ve yükseklik D+106'ya kayar. Bu kaçırılınca 884
          // yazının 657'si varsayılan 2,5'e düşüyor, tablonun yarısı okunamaz
          // derecede küçük çiziliyordu (aynı tablonun devamı normal boydayken).
          let yuk = 0, yukOfs = null;
          for (const ofs of [78, 106]) {
            // Kaydın İÇİNDE olmalı: 93 baytlık kısa kayıtta D+106 sonraki kayda düşüyor,
            // oradaki sayı yükseklik sanılıyordu (27.09.2026, HAMZALARDİLEKCE: 195 m'lik "Z")
            if (D + ofs + 4 > totalBytes || D + ofs + 4 > k.bas + 6 + k.boy) continue;
            const v = view.getFloat32(D + ofs, true);
            if (isFinite(v) && v > 0.02 && v < 10000) { yuk = v; yukOfs = ofs; break; }
          }
          // BOYU 0 OLAN YAZI (04.11.2026): Netcad çizmez. Atıksu projelerinde her bacanın düğümünde
          // "NM@BC44" gibi boyu 0 bir yazı var (ağın düğüm işaretçisi; 600 dosyalık arşivde 550 tane,
          // + 53 başka). Eskiden boy bulunamayınca 2,5 m varsayılıyor, bu yazılar her düğümde kocaman
          // görünüyordu. Boy alanı (D+78) TAM 0 ise boy 0 kalır; çizim ve seçim atlar, yazıcı
          // baytlara dokunmaz (nczBoyOfs: boy değiştirilirse yine D+78'e yazılsın).
          let sifirBoy = false;
          if (!yuk && D + 82 <= k.bas + 6 + k.boy && view.getUint32(D + 78, true) === 0) { sifirBoy = true; props.nczBoyOfs = 78; }
          if (!yuk && !sifirBoy) yuk = 2.5;
          const stil = { fontSize: yuk };
          // YAZI TİPİ (12.11.2026): metnin uzunluk baytından hemen önceki bayt — D+88, 28 bayt uzun çeşitte
          // D+116 — dosyanın yazı tipi tablosuna indekstir (bkz. yaziTipleri). Arşivde 345/345 dosyada
          // (uzun çeşit 202/202) değer tablo boyunun altında. Ad uygulamadaki gibi: uzantısız, büyük harf.
          if (yaziTip) {
            const yi = NCZParser._yaziTipiYeri(D, yukOfs, d0Ofs);
            if (yi < k.bas + 6 + k.boy && u8[yi] < yaziTip.length) {
              const yad = NCZParser._yaziTipiAdi(yaziTip[u8[yi]]);
              if (yad) stil.fontFamily = yad;
            }
          }
          if (yukOfs === 78 && !icRef.test(d0.s) && D + 86 <= k.bas + 6 + k.boy) {
            const radyan = view.getFloat32(D + 82, true);
            if (Number.isFinite(radyan)) stil.rotation = radyan * 180 / Math.PI;
          }
          features.push({
            type: 'text', layer: L,
            geometry: { x: p0.x, y: p0.y, z: view.getFloat32(D + 16, true), text: metin },
            text: metin, style: stil,
            properties: Object.assign({}, props, { text: metin })
          });

        } else if (k.tip === 9) {                            // EŞYÜKSELTİ EĞRİSİ
          // Eğri, tek bir KAPALI HALKA olarak saklanır:
          //   D+0    taban köşe (Y,X float64)
          //   D+16   kot (float32) — eğrinin yüksekliği
          //   D+123  düğüm dizisi, 9 baytlık adım:
          //          <ΔY float32> <ΔX float32> <bayrak uint8>
          //          Δ'lar TABANA GÖREDİR (birikimli değil).
          // Bayrak=1 düğümler eğrinin GÖRÜNMEYEN kısmını (kalem kaldırma)
          // işaretler; ardışık 1'ler bir boşluk koşusudur. Görünür parça
          // koşunun İLK düğümünde biter, sonraki parça koşunun SON düğümünden
          // başlar. Halkanın son düğümü ilkini tekrarlar (kapanış).
          //
          // Doğrulama (78201412): 84 kayıt → 331 parça, DXF'teki 331 eğrinin
          // %100'ü köşe köşe birebir.
          const taban = oku(D, 0);
          if (!taban) continue;
          let kot = 0;
          if (D + 20 <= totalBytes) {
            const v = view.getFloat32(D + 16, true);
            if (isFinite(v) && Math.abs(v) < 1e5) kot = v;
          }
          const N = [taban], F = [0];
          for (let o = 123; o + 9 <= k.boy; o += 9) {
            const dy = view.getFloat32(D + o, true);
            const dx = view.getFloat32(D + o + 4, true);
            if (!isFinite(dx) || !isFinite(dy)) break;
            N.push({ x: taban.x + dx, y: taban.y + dy });
            F.push(u8[D + o + 8]);
          }
          const ekle = (pts) => {
            if (pts.length < 2) return;
            // koşu sınırlarında oluşan sıfır uzunluklu kırıntıları atla
            if (pts.length === 2 &&
                Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) < 1e-3) return;
            features.push({
              type: 'polyline', layer: L, points: pts, geometry: { points: pts },
              properties: Object.assign({}, props, { kot: kot, vertexCount: pts.length })
            });
          };
          // Bayrakların HEPSİ 1 ise (27.09.2026, KARABUK_TUM33_3_1000.NCZ: 83 eğri) eğri
          // "tamamen gizli" değil, bayrak bu kayıtta kullanılmamış: bütünüyle çizilir.
          if (F.length > 2 && F.slice(1).every(f => f === 1)) for (let i = 1; i < F.length; i++) F[i] = 0;
          let cur = [N[0]], n = 1;
          while (n < N.length) {
            if (F[n] === 1) {
              cur.push(N[n]);
              ekle(cur);
              let j = n;
              while (j + 1 < N.length && F[j + 1] === 1) j++;
              cur = [N[j]];
              n = j + 1;
            } else {
              cur.push(N[n]); n++;
            }
          }
          ekle(cur);

        } else if (k.tip === 12) {                           // ÜÇGEN (arazi modeli)
          // 0x16 başlıklı ADLI çeşit (156 bayt): 2. ve 3. köşe 28 bayt ileride (D+106, D+126)
          // — 27.09.2026, ESKİPAZAR_STOK_ÖLCUMU / POMEM_HALİHAZIR: 694 üçgen okunmuyordu
          const e12 = (u8[k.bas] === 0x16 && k.boy >= 150) ? 28 : 0;
          const a = oku(D, 0), b = oku(D, 78 + e12), c = oku(D, 98 + e12);
          if (!a || !b || !c) continue;
          // KÖŞE KOTU: her köşe <Y f64><X f64><Z f32> düzenindedir, yani kot
          // koordinat çiftinin hemen ARDINDA (+16) durur. a.ncz'de 1817
          // üçgenin nokta bulutuyla çakışan 5430 köşesinin TAMAMINDA kot
          // birebir tuttu. Bu okunmayınca arazi modeli düz geliyor ve
          // "Eğri Geçir" 0 eğri üretiyordu.
          const kot = (ofs) => {
            if (D + ofs + 20 > totalBytes) return 0;
            const v = view.getFloat32(D + ofs + 16, true);
            return (isFinite(v) && Math.abs(v) < 1e5) ? v : 0;
          };
          const pts = [
            { x: a.x, y: a.y, z: kot(0) },
            { x: b.x, y: b.y, z: kot(78 + e12) },
            { x: c.x, y: c.y, z: kot(98 + e12) },
          ];
          props.vertexCount = 3;
          features.push({ type: 'polygon', layer: L, points: pts,
                          geometry: { points: pts }, properties: props });

        } else if (k.tip === 7) {                            // ÇOKLU DOĞRU / ALAN
          // Düzeni bilinen kayıt (gövde = 105 + köşe×24, köşeler kutunun içinde)
          // DOĞRUDAN okunur — Netcad 8.6'da kayıt kayıt doğrulandı (17.09.2026).
          // Düzeni farklı olanlar (ör. adlı parsel) aşağıdaki zincir taramasına kalır.
          let duzen = NCZParser._tur7Duzen(u8, view, k.bas, k.boy);
          // KUTUSU BOZUK KAYIT (27.09.2026, CİLDİKISIK_SONDAJ.NCZ adlı parselleri): Netcad
          // sınır kutusunu tazelememiş (X aralığı 0), köşeler kutu dışında kalıyor ve kayıt
          // okunmuyordu. Kayıt boyu köşe düzenine tam uyuyor ve TÜM köşeler çizim
          // penceresindeyse köşeler kabul edilir (yerel koordinatlı tanımlar pencerede değil).
          if (!duzen) {
            for (const ofs of [105, 133]) {
              const govde = k.boy - 2;
              if (govde < ofs + 48 || (govde - ofs) % 24 !== 0 || D + govde > totalBytes) continue;
              const n = (govde - ofs) / 24;
              // NaN köşe (00 00 00 e0 ff 01 fd ff) Netcad'in boş köşe işareti: atlanır
              let hepsi = true, gecerli = 0;
              for (let i = 0; i < n && hepsi; i++) {
                const y = view.getFloat64(D + ofs + i * 24, true), x = view.getFloat64(D + ofs + 8 + i * 24, true);
                if (Number.isNaN(y) && Number.isNaN(x)) continue;
                hepsi = isFinite(y) && isFinite(x) && kabul(y, x);
                if (hepsi) gecerli++;
              }
              if (hepsi && gecerli >= 2) { duzen = { N: n, ofs }; break; }
            }
          }
          const N = duzen ? duzen.N : -1, koseOfs = duzen ? duzen.ofs : 105;
          if (duzen && duzen.ofs !== 105) props.nczTur7Ofs = duzen.ofs;
          let pencerede = N >= 2;
          const pts = [];
          for (let i = 0; pencerede && i < N; i++) {
            const o = D + koseOfs + i * 24;
            const y = view.getFloat64(o, true), x = view.getFloat64(o + 8, true), z = view.getFloat64(o + 16, true);
            if (Number.isNaN(y) && Number.isNaN(x)) continue;          // boş köşe işareti
            // Nokta/çizgi ile aynı kabul penceresi (başlıktaki çizim sınırları): dışındakiler
            // sembol/blok tanımlarının yerel koordinatlı parçalarıdır (ACIÖZ'de 57 "X" parçası)
            if (!kabul(y, x)) { pencerede = false; break; }
            pts.push({ x, y, z: (isFinite(z) && Math.abs(z) < 1e6) ? z : 0 });
          }
          if (pencerede && pts.length >= 2) {
            // Bayraklar köşelerden 12 bayt önce: normal kayıtta D+93, 28 bayt uzun ADLI
            // çeşitte (köşeler D+133) D+121 (27.09.2026: CİLDİKISIK parsellerinde 0x13).
            const kapaliBayrak = (u8[D + koseOfs - 12] & 1) === 1;
            const M = pts.length, ilk = pts[0], son = pts[M - 1];
            const ucUca = M >= 3 && ilk.x === son.x && ilk.y === son.y;
            const kapali = kapaliBayrak && M >= 3;
            const ring = (kapali && ucUca) ? pts.slice(0, -1) : pts;
            let adi;
            if (koseOfs === 133) {                      // adlı çeşit: <uzunluk><ad> D+89
              const n = u8[D + 89];
              if (n >= 1 && n <= 16) adi = NCZParser._nesneAdi(NCZParser._cp1254(Array.from(u8.subarray(D + 90, D + 90 + n))));
            } else {
              const adN = u8[D + 78];
              if (adN >= 1 && adN <= 10) adi = NCZParser._nesneAdi(NCZParser._cp1254(Array.from(u8.subarray(D + 79, D + 79 + adN))));
            }
            features.push({
              type: (kapali && ring.length >= 3) ? 'polygon' : 'polyline', layer: L, points: ring,
              geometry: { points: ring },
              properties: Object.assign({}, props, { name: adi, vertexCount: ring.length })
            });
            tur7Okunan.add(k.bas);
          }
        } else if (k.tip === 15) {                           // ÖZELLİKLİ NESNE
          NCZParser._tur15Nesneleri(u8, view, k, D, L, props, oku,
            Math.min(sonrakiBas.get(k.bas) || totalBytes, totalBytes), features);

        } else if (k.tip === 13 && secenek.bloklar) {        // BLOK EKLEME
          // 27.09.2026 (1.710 NCZ'lik arşivde 5.714 kayıt, hiç okunmuyordu):
          //   D+0 ekleme noktası <Y,X>   D+42/D+58 sınır kutusu
          //   D+78 <uzunluk><BLOK ADI>   (CBC bloğu içindeki ekleme "MENHOLE"yi çağırıyor)
          //   D+121 dönüş (radyan, 2π/4π = 0)   D+129 X ölçeği, D+137 Y ölçeği
          //   0x16 başlıklı ADLI çeşitte bu alanlar 28 bayt ileride (ad D+106)
          // Ekleme noktası uç değerde olabilir (YAZIKOY_ISALE: 7.914.259 / −2.600.638); blok
          // içeriği buna göre ötelenmiş, sonuç kayıttaki dünya kutusuna düşer. Kutusu (D+42)
          // kabul edilen eklemede ekleme noktası ham değeriyle alınır.
          let p = oku(D, 0);
          if (!p && oku(D, 42) && D + 16 <= totalBytes) {
            const y = view.getFloat64(D, true), x = view.getFloat64(D + 8, true);
            if (isFinite(y) && isFinite(x) && Math.abs(y) < 1e9 && Math.abs(x) < 1e9) p = { x, y };
          }
          const ek = (u8[k.bas] === 0x16 && k.boy >= 170) ? 28 : 0;
          // Blok adı: normal kayıtta D+78, adlı çeşitte 28 bayt kayık (D+106; KARABUK_TUM33'te
          // "10216" — D+78'deki kısa ad o çeşitte bloğun adı değil)
          const adOfs = ek ? 106 : 78;
          const n = u8[D + adOfs];
          if (!p || !(n >= 1 && n <= 63)) continue;             // ad 20 karakteri aşabiliyor ("IPN - IPN400-…")
          const blokAdi = NCZParser._cp1254(Array.from(u8.subarray(D + adOfs + 1, D + adOfs + 1 + n)));
          if (D + 145 + ek > totalBytes) continue;
          let aci = view.getFloat64(D + 121 + ek, true);
          let sx = view.getFloat64(D + 129 + ek, true), sy = view.getFloat64(D + 137 + ek, true);
          if (!Number.isFinite(aci) || Math.abs(aci) > 1e3) aci = 0;
          if (!(Number.isFinite(sx) && sx !== 0 && Math.abs(sx) < 1e6)) sx = 1;
          if (!(Number.isFinite(sy) && sy !== 0 && Math.abs(sy) < 1e6)) sy = sx;
          const ic = NCZParser._blokNesneleri(secenek.bloklar, blokAdi, view, u8, totalBytes, layers, secenek.derinlik || 0);
          if (!ic || !ic.length) continue;
          const { nczHatNo, ...ekleProps } = props;
          void nczHatNo;
          for (const f0 of ic) {
            const f = NCZParser._blokDonustur(f0, p, aci, sx, sy);
            if (!f.layer || f.layer === '0') f.layer = L;     // "0"daki parça eklemenin tabakasına
            f.properties = Object.assign({}, f.properties, ekleProps, { layer: f.layer, blokAdi });
            features.push(f);
          }
        }
        if (uretilen && features.length > oncekiSayi) uretilen.push(k.bas);
      }

      // ÇOK KÖŞELİ POLYLINE'LAR — kayıt dizininde yoklar.
      // Zincir tarayıcısından yalnız 3+ köşeli olanlar alınır (2 köşeliler
      // zaten kayıt dizininden geldi) ve kayıt aralıklarına düşenler elenir.
      araliklar.sort((p, q) => p[0] - q[0]);
      const kayitBul = (off) => {
        let lo = 0, hi = araliklar.length - 1;
        while (lo <= hi) {
          const m = (lo + hi) >> 1;
          if (off < araliklar[m][0]) hi = m - 1;
          else if (off > araliklar[m][1]) lo = m + 1;
          else return araliklar[m];
        }
        return null;
      };
      const tabakaOku = (off) => {
        let z = off - 1;
        const dip = Math.max(0, off - 64);
        while (z > dip && u8[z] === 0) z--;
        if (z < 3 || z + 4 > totalBytes) return -1;
        const v = view.getUint32(z, true);
        return v < layers.length ? v : -1;
      };
      const uretilenK = new Set(uretilen || []);
      for (const c of chains) {
        // 3+ köşeli zincirler kayıt dizininde HİÇ yer almaz (Netcad polyline'ı
        // 24 baytlık (Y,X,Z) zinciri olarak yazar), bu yüzden çift sayım riski
        // yoktur — kayıt aralığına düşse bile alınır.
        if (c.points.length < 3) continue;
        // Polyline kaydı tür 7'dir ve tabakası BAŞLIĞINDA yazılıdır; zincirin
        // içinde durduğu kayıt bulunup oradan okunur (geriye u32 tahmini değil).
        const kyt = kayitBul(c.offset);
        if (kyt && tur7Okunan.has(kyt[0])) continue;         // kayıttan doğrudan okundu
        // Türü tamamen çözülmüş kayıtların (nokta, çizgi, daire, yazı, eğri, üçgen)
        // içindeki koordinat dizileri o nesnenin kendi alanlarıdır (ekleme/kutu
        // noktaları): ayrı çoklu doğru sayılırsa hayalet nesne ve sahte "kopya" doğar.
        if (kyt && [1, 2, 3, 5, 9, 12].includes(kyt[3])) continue;
        const li = kyt ? kyt[2] : tabakaOku(c.offset);
        const L = ad(li >= 0 ? li : 0);
        const pts = c.points.map(p => ({ x: p.x, y: p.y, z: p.z || 0 }));
        const ilk = pts[0], sonu = pts[pts.length - 1];
        const ucUca = pts.length >= 4 && Math.hypot(ilk.x - sonu.x, ilk.y - sonu.y) < 0.01;
        // KAPALI mı? Düzeni bilinen tür 7 kaydında Netcad'in kendi bayrağı (D+93 bit0)
        // esastır — uçları çakışan ama "Kapalı" işaretsiz çoklu doğru, alan değildir.
        const duzenli = kyt && kyt[3] === 7 && NCZParser._tur7KoseSayisi(u8, view, kyt[0], kyt[4]) === pts.length;
        const kapali = duzenli ? ((u8[kyt[0] + 8 + 93] & 1) === 1 && pts.length >= 3) : ucUca;
        const ring = (kapali && ucUca) ? pts.slice(0, -1) : pts;
        // Bu kayıt nesne üretti: yazarken nesnesi silinmişse kaydı da düşmeli.
        // (Eskiden yalnız kayıt döngüsündeki türler sayılıyordu; silinen çoklu
        // doğrunun kaydı korunuyor, Netcad'de geri geliyordu.)
        if (uretilen && kyt && kyt[3] === 7 && !uretilenK.has(kyt[0])) { uretilenK.add(kyt[0]); uretilen.push(kyt[0]); }
        features.push({
          type: kapali ? 'polygon' : 'polyline', layer: L, points: ring,
          geometry: { points: ring },
          properties: {
            layer: L, source: 'Netcad NCZ', name: NCZParser._nesneAdi(c.name),
            vertexCount: ring.length, nczTur: kyt ? kyt[3] : undefined,
            nczBas: kyt ? kyt[0] : undefined, nczBoy: kyt ? kyt[4] : undefined
          }
        });
      }

      return features;
    }

    /**
     * Nesne adını süzer. `@TAB140506` / `@TAR890201` gibi diziler NetCAD'in
     * İÇ tablo/tarama referanslarıdır — çizimde görünen bir ad değildirler.
     * Süzülmezse uygulama onları nesnenin etiketi sanıp ekrana basıyor.
     */
    static _nesneAdi(ad) {
      if (!ad) return undefined;
      return /^@[A-Z]{2,8}\d+$/.test(ad) ? undefined : ad;
    }

    /**
     * NOKTA KAYDINDAKİ AD ALANI  —  `D+78` uzunluk baytı, `D+79..88` ad (CP1254).
     *
     * 29.09.2026 GERÇEK HATA: yazıcı adı buraya yazıyordu (`adYaz`), OKUYUCU ise
     * tür 1 kaydında ad alanına hiç bakmıyordu. Sonuç: adlandırılmış noktalar
     * kaydedilip yeniden açılınca ADSIZ geliyordu ("nokta adları kayboluyor").
     *
     * Gerçek arşivde ölçüldü (10 büyük NCZ, D:\İŞLER): 563.277 nokta kaydının
     * 496.492'si (%88,1) bu alanda ad taşıyor, bozuk 0 — düzen kesin.
     * Örnekler: "67", "MSKOTNOK", "151/57", "N.F2930164", "0/3866".
     *
     * 10 karakter bu KAYIT ALANININ sınırıdır, Netcad'deki nokta adının değil: daha uzun
     * adın tamamı kaydın önündeki ayrı öğededir (bkz. _adBloklari). Tam ad için _noktaAdi.
     *
     * OKUYUCU, YAZICI ve "değişti mi" KARŞILAŞTIRICISI bu tek kuralı kullanır;
     * üçü ayrışırsa dokunulmamış dosya yeniden yazılır ve bayt bayt aynılık bozulur.
     *
     * @returns {{durum:'ad'|'yok'|'okunamaz', ad:string}}
     *   'ad'        → alanda geçerli bir ad var
     *   'yok'       → uzunluk 0: nokta gerçekten adsız
     *   'okunamaz'  → alan çözülemedi (uzunluk >10, yazdırılamayan bayt ya da
     *                 `@TAB0001` gibi VERİ TABLOSU başvurusu — kullanıcıya
     *                 gösterilmeyen bir değer; üzerine yazmak veriyi bozar):
     *                 KARŞILAŞTIRMA YAPILMAZ, kaydın baytlarına dokunulmaz
     */
    static _noktaAdAlani(u8, D) {
      if (D + 89 > u8.length) return { durum: 'okunamaz', ad: '' };
      const n = u8[D + 78];
      if (n === 0) return { durum: 'yok', ad: '' };
      if (n > 10) return { durum: 'okunamaz', ad: '' };
      const bayt = Array.from(u8.subarray(D + 79, D + 79 + n));
      if (!bayt.every(c => c >= 0x20 && c !== 0x7f)) return { durum: 'okunamaz', ad: '' };
      const ham = NCZParser._cp1254(bayt).trim();
      if (!ham) return { durum: 'yok', ad: '' };
      // Tablo başvurusu okuyucuda ada dönüşmüyor; yazarken de korunmalı.
      if (NCZParser._nesneAdi(ham) === undefined) return { durum: 'okunamaz', ad: '' };
      return { durum: 'ad', ad: ham };
    }

    /**
     * NETCAD UZUN NOKTA ADI (03.11.2026 — Netcad'in kaydettiği KKKK.NCZ'den çözüldü).
     *
     * Kayıttaki ad alanı 10 karakterlik. Netcad 10'dan UZUN adı, noktanın kaydından
     * HEMEN ÖNCE ayrı bir 42 baytlık öğede saklar; kayıttaki alana ilk 10 karakteri yazar:
     *
     *   21 | u32 37 | u32 37 | u16 1 | u8 uzunluk | ad (CP1254) — 30 baytlık alan, sıfır dolgulu
     *
     * Ölçüm: 338 noktanın 264'ünde (adı 11–28 karakter) öğe var, 10 ve daha kısa adlarda
     * yok; 264'ünde de kayıttaki 10 karakter tam adın başı. Başlıktaki nesne sayacı (@81)
     * bu öğeleri SAYMAZ (338 = nokta kaydı). Eskiden okuyucu öğeyi tanımıyordu (ad 10'a
     * kısalıyordu), yazıcı uzun adı kesiyordu; öğe yalnız "aradaki bayt" olarak taşınıyordu.
     *
     * Yazıcıda öğe NOKTASIYLA birlikte yazılır / değişir / düşer (silinen noktanın uzun adı
     * sıradaki kısa adlı noktaya geçmesin).
     */
    static get UZUN_AD_SINIRI() { return 30; }

    /** Kayıt başı → önündeki uzun ad öğesi {bas, boy, ad}. Dosya (bayt dizisi) başına bir kez çıkarılır. */
    static _adBloklari(u8) {
      const bellek = NCZParser._adBlokBellegi || (NCZParser._adBlokBellegi = new WeakMap());
      if (bellek.has(u8)) return bellek.get(u8);
      const harita = new Map(), n = u8.length;
      const u32 = o => (u8[o] | (u8[o + 1] << 8) | (u8[o + 2] << 16) | (u8[o + 3] << 24)) >>> 0;
      // Veri bölümünün öğe zinciri (u32@41'den: <tür u8> <boy u32> <gövde>) — _scanRecords'la aynı yürüyüş
      let q = n > 49 ? u32(41) : 0, onceki = null;
      if (q >= 49 && q < n) {
        while (q + 5 <= n) {
          const tur = u8[q], boy = u32(q + 1) + 5;
          if (!tur || boy > n - q) break;
          if ((tur === 0x15 || tur === 0x16) && onceki) harita.set(q, onceki);
          onceki = tur === 0x21 ? NCZParser._adBlogunuCoz(u8, q, boy) : null;
          q += boy;
        }
      }
      bellek.set(u8, harita);
      return harita;
    }

    /** q'daki 0x21 öğesini uzun ad olarak çözer; biçim tutmazsa null (öğe aradaki bayt olarak korunur). */
    static _adBlogunuCoz(u8, q, boy) {
      if (boy < 13 || q + boy > u8.length || u8[q] !== 0x21) return null;
      const ic = (u8[q + 5] | (u8[q + 6] << 8) | (u8[q + 7] << 16) | (u8[q + 8] << 24)) >>> 0;
      if (ic !== boy - 5 || u8[q + 9] !== 1 || u8[q + 10] !== 0) return null;
      const k = u8[q + 11];
      if (!k || 12 + k > boy) return null;
      const bayt = Array.from(u8.subarray(q + 12, q + 12 + k));
      if (!bayt.every(c => c >= 0x20 && c !== 0x7f)) return null;
      const ad = NCZParser._cp1254(bayt).trim();
      return ad ? { bas: q, boy, ad } : null;
    }

    /** Netcad'in uzun ad öğesi (42 bayt); ad 10 karaktere sığıyorsa null — Netcad de yazmaz. 30'dan uzunu kesilir. */
    static _uzunAdBlogu(ad) {
      const b = NCZParser._cp1254Yaz(String(ad == null ? '' : ad).trim()).slice(0, NCZParser.UZUN_AD_SINIRI);
      if (b.length <= 10) return null;
      const r = new Uint8Array(42);
      r[0] = 0x21; r[1] = 37; r[5] = 37; r[9] = 1; r[11] = b.length; r.set(b, 12);
      return r;
    }

    /**
     * Noktanın TAM adı: kayıttaki 10 karakterlik alan + (varsa) önündeki uzun ad öğesi.
     * Okuyucu, yazıcı ve karşılaştırıcı bunu kullanır. Alan çözülemiyorsa ('okunamaz')
     * öğeye de bakılmaz — kayda dokunulmaz.
     */
    static _noktaAdi(u8, D, blok) {
      const alan = NCZParser._noktaAdAlani(u8, D);
      if (!blok || alan.durum === 'okunamaz') return alan;
      const ad = NCZParser._nesneAdi(blok.ad);
      return ad ? { durum: 'ad', ad } : alan;
    }

    /** Kaydın önüne yazılacak uzun ad öğesi: ad değişmediyse kaynaktaki baytlar, değiştiyse yenisi, 10'a sığıyorsa hiç. */
    static _adBlokuSec(grup, kTip, blok, src) {
      const eski = blok ? [src.slice(blok.bas, blok.bas + blok.boy)] : [];
      const f = grup.length === 1 ? grup[0] : null;
      if (!f || kTip !== 1 || f.type !== 'point' || (f.properties && f.properties.nczAdOkunamaz)) return eski;
      const ad = NCZParser._featureAdi(f);
      if (blok && blok.ad === ad) return eski;
      const y = NCZParser._uzunAdBlogu(ad);
      return y ? [y] : [];
    }

    /**
     * Nesnenin kullanıcıya görünen adı. Nokta adı uygulamada İKİ yerde tutuluyor:
     * `f.name` (çizim araçları, Nokta Editörü) ve `f.properties.name` (NCZ/DXF
     * okuyucuları). Boş dize dolu alanı EZMEMELİ — ilk dolu olan kazanır.
     */
    static _featureAdi(f) {
      const pr = f.properties || {};
      for (const v of [f.name, pr.name, pr.ad]) {
        if (v == null) continue;
        const s = String(v).trim();
        if (s) return s;
      }
      return '';
    }

    /**
     * NETCAD NCZ YAZICI (tersine mühendislik).
     *
     * Netcad'in kendi biçiminde, Netcad'in AÇABİLECEĞİ bir .ncz üretir.
     *
     * YÖNTEM — "iskelet + prototip":
     *   Bir NCZ dosyasının nesne kayıtları dışında kalan her şeyi (120 baytlık
     *   başlık, şablon tabloları, yazı tipleri, çizgi stilleri, projeksiyon
     *   XML'i, kuyruk) çözmüş değiliz. Bu yüzden SIFIRDAN dosya üretmeye
     *   çalışmak yerine, okunan dosyanın bu bölümleri AYNEN korunur; yalnızca
     *   tabaka tablosu ile nesne kayıtları yeniden yazılır ve başlıktaki
     *   ofsetler yamanır. Çözemediğimiz hiçbir alan bozulmaz.
     *
     *   Nesne kayıtlarında da aynı ilke: DEĞİŞMEMİŞ nesne, kaynak dosyadaki
     *   baytlarıyla birebir yazılır. Değişen ya da yeni eklenen nesne için
     *   aynı türden gerçek bir kayıt PROTOTİP olarak kopyalanır ve yalnızca
     *   bildiğimiz alanlar (koordinat, kot, yazı, yükseklik, tabaka) yamanır;
     *   kalem, renk, stil gibi çözülmemiş alanlar prototipten gelir.
     *
     * SINIR: Netcad'in kendisiyle sınanması gerekir. Buradaki doğrulama
     * yapısaldır (kendi okuyucumuz geri okuyor, ofsetler ve kayıt zinciri
     * tutarlı, dosya boyu başlıkla uyumlu).
     *
     * @param {{layers:Array, features:Array, iskelet:Object}} proje
     * @returns {ArrayBuffer}
     */
    static validateNetcadRecordOrder(parsed) {
      const isk = parsed && parsed.iskelet;
      if (!isk || !isk.bayt || !isk.kayitYeri) throw new Error('NCZ kayıt sırası denetlenemedi');
      const bytes = isk.bayt, view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      const drawingStart = view.getUint32(45, true);
      let ended = false;
      for (const [offset] of isk.kayitYeri) {
        if (offset < drawingStart) continue;
        if (ended) throw new Error('NCZ çizim bitiş kaydından sonra nesne kaydı var; Netcad bu nesneleri okuyamaz');
        if ((bytes[offset + 5] || bytes[offset + 6]) === 14) ended = true;
      }
      return { endRecord: ended };
    }

    static writeNetcad(proje) {
      const isk = proje && proje.iskelet;
      if (!isk || !isk.bayt) throw new Error('Netcad NCZ yazmak için kaynak dosya iskeleti gerekli');
      const src = isk.bayt;
      const sv = new DataView(src.buffer, src.byteOffset, src.byteLength);
      const layers = proje.layers || [];
      const features = proje.features || [];
      // Çizgi tipi sayacı her yazımda sıfırdan (iskelet kayıtlar arasında yaşıyor)
      isk._hatYazilamayan = 0;
      isk._yaziTipiEk = [];          // bu yazımda tabloya eklenecek yazı tipleri (bkz. _yaziTipiNo)

      // --- 1) TABAKA TABLOSU ---------------------------------------------
      // Kaydın ilk 22 baytlık hizalama alanı ve kayıt gövdeleri kaynaktan
      // gelir; yalnız ad alanı yazılır. Yeni tabaka için ilk kaydın gövdesi
      // prototip olarak kullanılır.
      const eskiTablo = src.slice(isk.tabloBas, isk.tabloSon);
      // Hiza/adım okuyucudan gelir: her dosyada 22/29 değil (bkz. _layerTableFromHeader)
      const HIZ = (isk.tabakaHiza != null ? isk.tabakaHiza : 22), KAYIT = isk.tabakaAdim || 29;
      const dosyaAdlari = isk.tabakaAdlari || [];

      // TABAKA EŞLEMESİ ADA GÖRE YAPILIR, dizideki sıraya göre değil.
      // Uygulama dosyada olmayan bir '0' tabakası ekleyebiliyor ve tabakaları
      // farklı sırada tutuyor; sıraya güvenilirse hem nesnelerin tabaka
      // numarası yanlış oluyor hem de tablo boyu değişip BAŞLIKTAN SONRAKİ TÜM
      // OFSETLER kayıyordu — Netcad dosyayı boş açıyordu.
      const adsizYuva = isk.tabakaAdsiz || [];
      const tabakaNo = new Map();
      const doluSlot = new Set();
      for (const l of layers) {
        if (l.adsiz) continue;
        const i = dosyaAdlari.findIndex((ad, k) => ad === l.name && !adsizYuva[k]);
        if (i >= 0 && !doluSlot.has(i)) { tabakaNo.set(l.name, i); doluSlot.add(i); }
      }
      const yuvaYeni = new Set();            // boş yuvaya yerleşen (yeni/yeniden adlandırılmış) tabakalar: rengi de yazılır
      // YENİDEN ADLANDIRILAN TABAKA KENDİ YUVASINA (12.11.2026): yuvası, nesnelerinin kaynak kaydındaki tabaka
      // numarasıdır. Eskiden ilk boş yuvaya düşüyordu — silinmiş bir tabakanın yuvasına yerleşince kendi yuvası
      // eski adıyla kalıyor, dosya açılınca eski ad geri geliyordu.
      for (const l of layers) {
        if (l.adsiz || tabakaNo.has(l.name)) continue;
        const say = new Map();
        for (const f of features) {
          const b = f.layer === l.name && f.properties ? f.properties.nczBas : null;
          if (b != null && b + 8 <= src.length) { const k = src[b + 7]; say.set(k, (say.get(k) || 0) + 1); }
        }
        let en = -1, enN = 0;
        for (const [k, n] of say) if (n > enN && k < dosyaAdlari.length && !doluSlot.has(k)) { en = k; enN = n; }
        if (en >= 0) { tabakaNo.set(l.name, en); doluSlot.add(en); yuvaYeni.add(l.name); }
      }
      // Dosyada karşılığı olmayan tabakalar (yeni tabaka): artık kullanılmayan bir yuvaya yerleşirler; yuva yoksa
      // tablo büyütülür (aşağıda) ya da eşlenmezler.
      const bosSlot = [];
      for (let i = 0; i < dosyaAdlari.length; i++) if (!doluSlot.has(i)) bosSlot.push(i);
      let bs = 0;
      for (const l of layers) {
        if (l.adsiz || tabakaNo.has(l.name)) continue;
        if (bs < bosSlot.length) { tabakaNo.set(l.name, bosSlot[bs]); doluSlot.add(bosSlot[bs]); yuvaYeni.add(l.name); bs++; }
      }

      const proto = eskiTablo.length >= HIZ + KAYIT
        ? eskiTablo.slice(HIZ, HIZ + KAYIT) : new Uint8Array(KAYIT);
      // Tablo AYNEN kopyalanır (kuyruk dolgusu dahil), sonra yalnız AD alanları
      // yamanır. Kaydın geri kalanı (renk, bayraklar…) kaynaktan gelir; komple
      // sıfırlamak tabaka renklerini siliyordu.
      // Kaynak tablonun SON kaydı kısaltılmış olabilir (78201412'de 569 bayt =
      // 22 + 18×29 + 25). Bu yüzden tablo, kaynağın alabileceğinden daha çok
      // tabaka yazılmadıkça ORİJİNAL BOYUNDA kalır — yoksa 4 bayt uzayıp
      // sonraki tüm bölümleri kaydırıyordu.
      // TABLO BOYU HİÇ DEĞİŞMEZ. Dosyanın başlığından sonraki bölümlerde
      // mutlak ofsetler var; tabloyu büyütmek/küçültmek onları bozuyor.
      // Yalnız eşlenen yuvaların AD alanı yeniden yazılır.
      let tablo = new Uint8Array(eskiTablo.length);
      tablo.set(eskiTablo, 0);

      // TABLO BÜYÜTME (17.09.2026, Netcad 8.6 ile kanıtlandı): tablo düzeni
      // <06><u32 boy-5><…><u16@16 tabaka sayısı> + sayı×29 bayt ise, yuva kalmayan
      // tabakalar için sona 29 baytlık kayıt eklenir; tb+1 ve tb+16 güncellenir,
      // başlıktaki ofsetler (29,33,41,45) aşağıda dTablo kadar kayar. Netcad
      // şifreli LEX.STE bloğunda karşılığı olmayan tabakayı varsayılanlarla açıyor.
      // Kayıt (hizası +22'ye göre): [ad uzunluğu][20 bayt ad][renk][00 01 00][fd 00 12 00]
      const tvw = new DataView(eskiTablo.buffer, eskiTablo.byteOffset, eskiTablo.byteLength);
      const tabloSayi = eskiTablo.length >= 18 ? tvw.getUint16(16, true) : -1;
      const buyuyebilir = eskiTablo.length >= 18 + KAYIT && eskiTablo[0] === 6
        && tvw.getUint32(1, true) === eskiTablo.length - 5
        && eskiTablo.length === 18 + tabloSayi * KAYIT;
      // Kesin düzen (başta 06, boy ve sayı tutuyor, ad +22'de): tabaka bayrağı adın 4 bayt önündedir
      const kesinDuzen = eskiTablo.length >= 18 && eskiTablo[0] === 6 && HIZ === 22 && KAYIT === 29
        && tvw.getUint32(1, true) === 18 + tabloSayi * KAYIT - 5;
      const eklenecek = layers.filter(l => !tabakaNo.has(l.name) && features.some(f => f.layer === l.name));
      if (eklenecek.length && buyuyebilir && tabloSayi + eklenecek.length <= 255) {
        const yeni = new Uint8Array(eskiTablo.length + eklenecek.length * KAYIT);
        yeni.set(eskiTablo, 0);
        const ornek = eskiTablo.slice(eskiTablo.length - KAYIT);          // son tabaka kaydı
        eklenecek.forEach((l, j) => {
          const o = eskiTablo.length + j * KAYIT;
          const k = new Uint8Array(KAYIT); k.set(ornek);
          k[0] = 0xfd; k[1] = 0x00;                                       // sistem tabakası bayrağı yok
          k.fill(0, 4, 25);
          k[25] = NCZParser._paletNo(l.color);
          yeni.set(k, o);
          tabakaNo.set(l.name, tabloSayi + j);
        });
        const yv = new DataView(yeni.buffer);
        yv.setUint32(1, yeni.length - 5, true);
        yv.setUint16(16, tabloSayi + eklenecek.length, true);
        tablo = yeni;
      }
      for (const l of layers) {
        const i = tabakaNo.get(l.name);
        if (i == null) continue;
        const o = HIZ + i * KAYIT;
        if (o >= tablo.length) continue;
        const yer = Math.min(KAYIT, tablo.length - o);               // kısaltılmış son kayıt
        // AD DEĞİŞMEDİYSE BAYTLARA DOKUNULMAZ (27.09.2026, TRAFİK_AB1.NCZ): ad uzunluğu 0
        // olan gizli tabakayı ("_NC_DEFAULT") okuyucu sıra numarasıyla adlandırıyor; bu ad
        // geri yazılınca tablo bozuluyordu.
        const adAyni = !yuvaYeni.has(l.name) && dosyaAdlari[i] === l.name;
        if (!adAyni) {
          // Ad alanı 20 bayttır (ardından renk baytı gelir); daha uzunu rengi ezerdi
          const ad = NCZParser._cp1254Yaz(String(l.name || '0')).slice(0, Math.max(0, Math.min(20, yer - 2)));
          const eskiN = tablo[o];
          tablo[o] = ad.length;
          const n = Math.max(ad.length, eskiN <= Math.min(20, yer - 2) ? eskiN : 0);
          for (let k = 0; k < n; k++) tablo[o + 1 + k] = k < ad.length ? ad[k] : 0;
        }
        // TABAKA RENGİ (ad+21 = renk baytı).
        //  · Boş yuvaya yerleşen tabaka eski sahibinin rengini taşımasın.
        //  · Kullanıcı rengi DEĞİŞTİRDİYSE dosyaya yazılsın: eskiden renk yalnız
        //    yeni yuvalar için yazılıyordu, bu yüzden var olan bir tabakanın rengi
        //    değiştirilip kaydedilince değişiklik SESSİZCE kayboluyordu — dosyayı
        //    başka bilgisayarda açan kullanıcı eski renkleri görüyordu.
        //  · Renk aynıysa BAYTA DOKUNULMAZ: dokunulmamış dosya bayt bayt aynı kalmalı
        //    (palet tablomuz Netcad'in tamamını kapsamıyor; yeniden yazmak
        //    değiştirilmemiş tabakaların rengini kaydırırdı).
        if (l.color && o + 21 < tablo.length) {
          const mevcut = String(NCZParser._netcadColor(tablo[o + 21], l.name) || '').toLowerCase();
          if (yuvaYeni.has(l.name) || mevcut !== String(l.color).toLowerCase())
            tablo[o + 21] = NCZParser._paletNo(l.color);
        }
        // AÇIK / KAPALI, KİLİT, NOKTA ADI / KOTU / KODU (adın 4 bayt önü — bkz. tabakaBayraklari). Yalnız kesin
        // tablo düzeninde ve değer DEĞİŞTİYSE yazılır: dokunulmamış dosya bayt bayt aynı kalır.
        if (kesinDuzen && o - 4 >= 18) {
          const y = NCZParser.tabakaBayragiYaz(tablo[o - 4], l);
          if (y !== tablo[o - 4]) tablo[o - 4] = y;
        }
      }
      // SİLİNEN TABAKA (12.11.2026, kullanıcı: "tabakaları silip kaydettiğim dosya açılınca o tabaka geri oluyor").
      // Tablo aynen kopyalandığı için silinen tabakanın yuvası adıyla kalıyordu. Yuva tablodan ÇIKARILMAZ: kayıtlar
      // tabakaya sıra numarasıyla bağlı ve tabaka başına LEX.ST2 ayarları (2022 sonrası dosyalarda şifreli) sırayla
      // tutuluyor — kaydırmak öteki tabakaların Netcad ayarlarını (ölçek aralığı, kalınlık…) birbirine karıştırırdı.
      // Bunun yerine yuva Netcad'in BOŞ YUVA biçimine döner: ad uzunluğu 0, ad alanında "_NC_DEFAULT" (Netcad yeni
      // yuvayı böyle başlatıyor; arşivde Netcad'in kendi kaydettiği örnek var). Okuyucu adsız yuvadan tabaka kurmaz;
      // yeni bir tabaka bu yuvayı yeniden kullanabilir. Yalnız kesin tablo düzeninde; "0" tabakasına ve nesne üretmeyen
      // kayıtların (blok tanımı, ayar) kullandığı yuvalara dokunulmaz.
      const silinenTabaka = [], tutulanTabaka = [];
      if (kesinDuzen) {
        const nesneli0 = new Set(isk.nesneli || []), korunan = new Set();
        for (const [b] of (isk.kayitYeri || [])) if (!nesneli0.has(b) && b + 8 <= src.length) korunan.add(src[b + 7]);
        const BOS = [0x5f, 0x4e, 0x43, 0x5f, 0x44, 0x45, 0x46, 0x41, 0x55, 0x4c, 0x54];   // "_NC_DEFAULT"
        for (let i = 1; i < dosyaAdlari.length; i++) {
          if (doluSlot.has(i) || adsizYuva[i]) continue;
          // Nesne üretmeyen (okunamayan / ayar) kayıtları taşıyan yuva boşaltılamaz: tabaka dosyada kalır, söylenir
          if (korunan.has(i)) { tutulanTabaka.push(dosyaAdlari[i]); continue; }
          const o = HIZ + i * KAYIT;
          if (o + 21 > tablo.length) continue;
          tablo[o] = 0;
          for (let k = 0; k < 20; k++) tablo[o + 1 + k] = k < BOS.length ? BOS[k] : 0;
          silinenTabaka.push(dosyaAdlari[i]);
        }
      }

      // --- 2) NESNE KAYITLARI --------------------------------------------
      // KAYIT bazında yazılır, nesne bazında değil: bir kayıttan birden çok
      // nesne çıkabilir (bir eşyükselti kaydı → onlarca görünür parça) ve
      // kayıtların ARASINDAKİ grup işaretçileri de korunmalıdır.
      // ÖN DENETİM: yazılamayacak nesne varsa HİÇBİR ŞEY YAZILMAZ.
      // Eskiden düzenlenmiş çoklu doğru eski baytlarıyla, kopya nesne hiç
      // yazılmadan "kaydedildi" deniyordu (sessiz veri kaybı).
      const { kaynakli, yeniler, katmanDegisen, geomDegisen, bosYazi, izlenmeyen } = NCZParser._yazimDenetimi(proje, isk, tabakaNo, src);

      const nesneliSet = new Set(isk.nesneli || []);
      const tumKayit = isk.kayitYeri ||
        [...kaynakli.keys()].sort((x, y) => x - y)
          .map(bs => [bs, kaynakli.get(bs)[0].properties.nczBoy]);

      const kayitlar = [];
      // Tür 14 çizim bitiş kaydıdır. Yeni nesneler bunun ÖNÜNE gelmelidir.
      // Eski yazıcı yeni nesneleri bitişin arkasına ekliyordu: bizim kurtarma
      // tarayıcımız okuyabiliyor, Netcad ise çizimi boş/eksik açıyordu.
      // Daha önce bu şekilde kaydedilmiş dosyada da bitişi sona taşı.
      const bitisKayitlari = [];
      const cizimBas = sv.getUint32(45, true);
      const degisenler = [];                 // kaydı yeniden üretilen ya da yeni nesneler (sınır hesabı)
      // UZUN AD ÖĞELERİ (0x21, bkz. _adBloklari) noktalarının kaydına aittir: ara bayt
      // kopyasına katılmaz, kayıtla birlikte yazılır / değişir / düşer. İlk kaydınki veri
      // bölümü önsözünün sonundadır, o yüzden önsöz de öğeden önce biter.
      const adBloklari = NCZParser._adBloklari(src);
      const oncekiBlok = (bas, alt) => {
        const b = adBloklari.get(bas);
        return b && b.bas >= alt && b.bas + b.boy === bas ? b : null;
      };
      const blokBaytlari = b => b ? [src.slice(b.bas, b.bas + b.boy)] : [];
      const ilkBlok = oncekiBlok(isk.ilkKayit, isk.veriBas);
      const onsozSon = ilkBlok ? ilkBlok.bas : isk.ilkKayit;
      let yazilan = 0, atlanan = 0, dusenKayit = 0, imlec = onsozSon;
      for (const [bas, kboy] of tumKayit) {
        if (bas < imlec || bas + 6 + kboy > src.length) continue;
        const blok = oncekiBlok(bas, imlec);
        const kesim = blok ? blok.bas : bas;
        if (kesim > imlec) kayitlar.push(src.slice(imlec, kesim));
        const kayitTuru = src[bas + 5] || src[bas + 6];
        if (bas >= cizimBas && kayitTuru === 14) {
          bitisKayitlari.push(...blokBaytlari(blok), src.slice(bas, bas + 6 + kboy));
          imlec = bas + 6 + kboy;
          continue;
        }
        const grup = kaynakli.get(bas);
        if (!grup) {
          if (nesneliSet.has(bas)) dusenKayit++;                    // nesnesi silinmiş (uzun ad öğesiyle)
          else kayitlar.push(...blokBaytlari(blok), src.slice(bas, bas + 6 + kboy));   // grup/ayar kaydı
        } else {
          const boy = grup[0].properties.nczBoy != null ? grup[0].properties.nczBoy : kboy;
          let r;
          // Blok eklemesi (13) ve özellikli nesne (15): nesneler kaydın KENDİSİ değil,
          // ondan türetilmiş parçalardır — tek parça olsa da kayıt aynen korunur.
          const kTip = src[bas + 5] || src[bas + 6];
          if (grup.length === 1 && kTip !== 13 && kTip !== 15) r = NCZParser._nesneKaydiYaz(grup[0], src, sv, isk, tabakaNo, geomDegisen);
          else {
            // Çok parçalı kayıt (eşyükselti vb.): geometrisi ön denetimde değişmemiş
            // bulundu; yalnız tabakası değiştiyse başlıktaki tabaka baytı yamanır
            // (8.5+ biçiminde gövdedeki D+27 kopyası da).
            r = src.slice(bas, bas + 6 + boy);
            if (katmanDegisen.has(bas)) {
              r[7] = katmanDegisen.get(bas);
              if (src[bas + 5] !== 0 && r.length > 35) r[35] = r[7];
            }
          }
          if (r) {
            kayitlar.push(...NCZParser._adBlokuSec(grup, kTip, blok, src), r); yazilan += grup.length;
            // Kayıt gerçekten değiştiyse nesneleri çizim sınırına katılır
            let ayni = r.length === 6 + kboy;
            for (let q = 0; ayni && q < r.length; q++) if (r[q] !== src[bas + q]) ayni = false;
            if (!ayni) degisenler.push(...grup);
          }
          else { atlanan += grup.length; dusenKayit++; }
        }
        imlec = bas + 6 + kboy;
      }
      if (imlec < isk.kuyrukBas) kayitlar.push(src.slice(imlec, isk.kuyrukBas));

      // Yeni eklenen nesneler dosyanın sonuna, prototipten üretilerek yazılır
      let yeniKayit = 0;
      for (const f of yeniler) {
        const r = NCZParser._nesneKaydiYaz(f, src, sv, isk, tabakaNo, geomDegisen);
        if (r) {
          if (f.type === 'point' && (r[5] || r[6]) === 1) {
            const uzun = NCZParser._uzunAdBlogu(NCZParser._featureAdi(f));
            if (uzun) kayitlar.push(uzun);                         // Netcad gibi: 10'dan uzun ad kaydın önünde
          }
          kayitlar.push(r); yazilan++; yeniKayit++; degisenler.push(f); continue;
        }
        // Ön denetim bu nesneyi yazılabilir saydı; üretilemediyse sessizce atlamak
        // yerine dur (yarım dosya yazılmasın).
        throw new Error(`Yeni ${f.type} nesnesinin Netcad kaydı üretilemedi. Dosya yazılmadı.`);
      }

      kayitlar.push(...bitisKayitlari);

      // --- 3) BÖLÜMLERİ BİRLEŞTİR ----------------------------------------
      // Yazılarda kullanılıp dosyanın yazı tipi tablosunda olmayanlar tablonun SONUNA eklenir (bkz. _yaziTipiNo)
      const YT = isk._yaziTipiEk.length ? NCZParser._yaziTipiTablosu(src, isk) : null;
      let ytBolum = null;
      if (YT) {
        const n = YT.adlar.length + isk._yaziTipiEk.length;
        ytBolum = new Uint8Array(9 + n * 80);
        const yv = new DataView(ytBolum.buffer);
        ytBolum[0] = 0x0b; yv.setUint32(1, 4 + n * 80, true); yv.setUint32(5, n, true);
        ytBolum.set(src.subarray(YT.bas + 9, YT.son), 9);
        isk._yaziTipiEk.forEach((ad, j) => {
          const b = NCZParser._cp1254Yaz(ad + '.NCF'), q = 9 + (YT.adlar.length + j) * 80;
          ytBolum[q] = b.length; ytBolum.set(b, q + 1);
        });
      }
      const parcalar = [
        src.slice(0, isk.tabloBas),              // başlık + ön bölüm
        tablo,                                   // tabaka tablosu
      ].concat(ytBolum
        ? [ytBolum, src.slice(YT.son, isk.veriBas)]   // yazı tipi tablosu (büyütülmüş) + sembol / XML / projeksiyon
        : [src.slice(isk.tabloSon, isk.veriBas)],     // yazı tipi / stil / projeksiyon
      [src.slice(isk.veriBas, onsozSon)],        // veri bölümü önsözü (ilk kaydın uzun ad öğesi hariç)
      kayitlar, [src.slice(isk.kuyrukBas)]);

      const N = parcalar.reduce((t, x) => t + x.length, 0);
      const out = new Uint8Array(N);
      let o = 0;
      for (const x of parcalar) { out.set(x, o); o += x.length; }
      const dv = new DataView(out.buffer);

      // --- 4) BAŞLIĞI YAMALA ---------------------------------------------
      const dTablo = tablo.length - eskiTablo.length;
      const tabloSonYeni = isk.tabloBas + tablo.length;
      dv.setUint32(5, N, true);                          // dosya boyu
      dv.setUint32(13, isk.tabloBas, true);              // tablo başı
      dv.setUint32(29, tabloSonYeni, true);              // tablo sonu
      // Yazı tipi tablosu büyüdüyse ardındaki her şey de kayar
      const dYT = ytBolum ? ytBolum.length - (YT.son - YT.bas) : 0;
      const ytKay = (p) => (dYT && p >= YT.son ? dYT : 0);
      dv.setUint32(33, sv.getUint32(33, true) + dTablo + ytKay(sv.getUint32(33, true)), true);
      dv.setUint32(41, isk.veriBas + dTablo + dYT, true);      // veri başı
      dv.setUint32(45, sv.getUint32(45, true) + dTablo + dYT, true);
      // Tablolardan SONRAKİ bölümü gösteren öteki başlık işaretçileri de kayar. @37 önizleme resmi (0x0e):
      // 1504 dosyanın 1011'inde yazı tipi / sembol / XML bölümlerinin arasında — eskiden tabaka eklenince
      // yerinde kalıp yanlış yeri gösteriyordu. (@9, @17 arşivde hep tablodan önce: dokunulmaz.)
      for (const o of [9, 17, 37]) {
        const p = sv.getUint32(o, true);
        if (p >= isk.tabloSon && p < isk.veriBas) dv.setUint32(o, p + dTablo + ytKay(p), true);
      }
      // Nesne sayacı (@81): Netcad'in kendi değeri bizim saydığımızla birebir
      // aynı değildir, bu yüzden mutlak değer yazmak yerine KAYIT SAYISINDAKİ
      // FARK kadar kaydırılır. Kayıt sayısı değişmediyse alana dokunulmaz ve
      // değiştirilmemiş dosya birebir aynı baytlarla geri yazılır.
      // Hiçbir nesne üretmeyen kayıtlar zaten aradaki boşluk kopyasıyla
      // korunur; sayaç yalnız GERÇEKTEN eklenen/düşen kayıt kadar kayar.
      const dKayit = yeniKayit - dusenKayit;
      if (dKayit !== 0) {
        const eskiSayac = sv.getUint32(81, true);
        dv.setUint32(81, Math.max(0, eskiSayac + dKayit), true);
      }

      // Çizim sınırları (@49..80) — Y önce, sonra X
      let ay = Infinity, by = -Infinity, ax = Infinity, bx = -Infinity;
      const gor = (x, y) => {
        if (!isFinite(x) || !isFinite(y)) return;
        if (y < ay) ay = y; if (y > by) by = y;
        if (x < ax) ax = x; if (x > bx) bx = x;
      };
      // Yalnız yeni / yeniden yazılan nesneler: değişmemiş dosyada başlığa dokunulmaz
      // (eskiden tüm nesneler bakılıyordu; Netcad'in kutusu bizim okuduğumuz bazı
      // nesneleri kapsamayınca değişmemiş dosya bile farklı yazılıyordu).
      for (const f of degisenler) {
        if (f.type === 'point' || f.type === 'text') gor(f.geometry.x, f.geometry.y);
        else if (f.type === 'circle') {
          const g = f.geometry; gor(g.cx - g.radius, g.cy - g.radius); gor(g.cx + g.radius, g.cy + g.radius);
        }
        else for (const pt of (f.points || (f.geometry && f.geometry.points) || [])) gor(pt.x, pt.y);
      }
      // Çizim sınırları: kaynaktaki kutu bizim hesabımızı zaten KAPSIYORSA
      // ona dokunulmaz. Netcad'in kendi değeri daha yetkilidir (bizim
      // görmediğimiz öğeleri de kapsıyor olabilir) ve böylece değiştirilmemiş
      // bir dosya BİREBİR aynı baytlarla geri yazılır.
      if (isFinite(ay) && isFinite(ax)) {
        const sy0 = sv.getFloat64(49, true), sx0 = sv.getFloat64(57, true);
        const sy1 = sv.getFloat64(65, true), sx1 = sv.getFloat64(73, true);
        const kapsiyor = [sy0, sx0, sy1, sx1].every(v => isFinite(v)) &&
          sy0 <= ay + 1e-6 && sx0 <= ax + 1e-6 && sy1 >= by - 1e-6 && sx1 >= bx - 1e-6;
        if (proje.sablondan) {
          // Şablonun kendi kutusu çizime ait değildir: yalnız bu çizimin nesneleri
          dv.setFloat64(49, ay, true); dv.setFloat64(57, ax, true);
          dv.setFloat64(65, by, true); dv.setFloat64(73, bx, true);
        } else if (!kapsiyor) {
          dv.setFloat64(49, Math.min(ay, sy0), true); dv.setFloat64(57, Math.min(ax, sx0), true);
          dv.setFloat64(65, Math.max(by, sy1), true); dv.setFloat64(73, Math.max(bx, sx1), true);
        }
      }

      // TEŞHİS: dosya beklenmedik şekilde büyüyor/küçülüyorsa nedeni buradan
      // görülür (kaynak kaydı olmayan nesne, düşen kayıt, yeniden üretilen kayıt).
      let kaynakliNesne = 0;
      for (const g of kaynakli.values()) kaynakliNesne += g.length;
      NCZParser._sonYazmaOzeti = {
        nesne: yazilan, atlanan: atlanan, boyut: N,
        boyutKaynak: src.length,
        nesneToplam: features.length,
        kaynakliNesne: kaynakliNesne,
        kaynaksizNesne: yeniler.length,
        kayitKaynak: (isk.kayitYeri || []).length,
        kayitYeni: yeniKayit,
        kayitDusen: dusenKayit,
        tabakaEslesen: tabakaNo.size,
        tabakaUygulama: layers.length,
        // Çizgi tipi adı dosyanın gömülü tablosunda bulunamadı → o nesnenin
        // çizgi tipi yazılamadı (baytlara dokunulmadı). Kullanıcıya bildirilir.
        hatYazilamayan: isk._hatYazilamayan || 0,
        yaziTipiEklenen: ytBolum ? isk._yaziTipiEk.slice() : [],   // dosyanın yazı tipi tablosuna eklenenler
        tabakaDosya: dosyaAdlari.length,
        tabloBoyu: tablo.length + '/' + eskiTablo.length,
        bosYaziAtlanan: bosYazi || 0,
        kayitsizKaynakIcerik: izlenmeyen || 0,
        silinenTabaka: silinenTabaka,                // yuvası boşaltılan (silinen) tabakalar
        tutulanTabaka: tutulanTabaka,                // silindi ama okunamayan kayıtları olduğu için dosyada kalan
        sablondan: !!proje.sablondan
      };
      return out.buffer;
    }

    /**
     * YAZIM ÖN DENETİMİ. Nesneleri kaynak kayıtlarına bağlar ve Netcad NCZ'ye
     * yazılamayacak olanları bulur. Bir tane bile varsa hata fırlatır; hata
     * nesnesi `.yazilamayan` (nedene göre sayılar) ve `.indeksler` (features
     * içindeki sıralar) taşır — arayüz bunları kullanıcıya gösterip seçebilir.
     *
     * Yazılabilen:
     *  · kaynak kaydına bağlı nokta / 2 noktalı çizgi / yazı (düzenlenmiş olsa da)
     *  · kaynak kaydına bağlı çoklu doğru / alan (tür 7) — düzenlenmiş olsa da,
     *    kaydı bilinen düzendeyse (gövde = 105 + köşe×24)
     *  · kaynak kaydına bağlı diğer türler, geometrisi DEĞİŞMEMİŞSE (tabakası değişebilir)
     *  · 94 baytlık tür 3 daire kaydı (merkez, kot, yarıçap); yeni daire için kaynak/yerleşik örnek
     *  · yeni nokta / çizgi / yazı / çoklu doğru / alan
     * Yazılamayan: düzenlenmiş bilinmeyen eğri/üçgen, kopyalar, kısmen silinmiş çok
     * parçalı kayıtlar, bilinmeyen düzendeki düzenlenmiş tür 7 (ör. adlı parsel),
     * 2700'den çok köşeli nesne (kayıt boyu 16 bitle sınırlı).
     */
    static _yazimDenetimi(proje, isk, tabakaNo, src) {
      const features = proje.features || [];
      const kaynakNesneler = proje.kaynakNesneler
        || NCZParser.parse(src.buffer.slice(src.byteOffset, src.byteOffset + src.byteLength)).features;
      const kimlik = proje.kaynakKimlik;
      const adlar = isk.tabakaAdlari || [];
      const eski = !!isk.eskiBicim;
      const sv = new DataView(src.buffer, src.byteOffset, src.byteLength);
      const kayitTipi = (bas) => (src[bas + 5] === 0 ? src[bas + 6] : src[bas + 5]);
      const noktalar = (f) => {
        if (f.type === 'point' || f.type === 'text') { const g = f.geometry || {}; return [{ x: g.x, y: g.y, z: g.z != null ? g.z : (f.properties && f.properties.z) || 0 }]; }
        return f.points || (f.geometry && f.geometry.points) || [];
      };
      // Her koordinatı karşılaştır: XY yuvarlama veya Z'yi dışlama, kullanıcının
      // kot ve küçük konum düzeltmelerini değişmemiş sayıp eski baytları yazardı.
      const imza = (f) => f.type + ':' + (f.type === 'circle'
        ? [f.geometry.cx, f.geometry.cy, f.geometry.cz ?? 0, f.geometry.radius].join(',')
        : noktalar(f).map(p => [p.x, p.y, p.z == null ? 0 : p.z, p.bulge || 0].join(',')).join(';'));
      const koseSayisi = (f) => noktalar(f).length + (f.type === 'polygon' ? 1 : 0);   // alan: kapanış köşesi

      const kaynakGrup = new Map();
      for (const f of kaynakNesneler) {
        const b = f.properties && f.properties.nczBas;
        if (b == null) continue;
        if (!kaynakGrup.has(b)) kaynakGrup.set(b, []);
        kaynakGrup.get(b).push(f);
      }

      const sorun = { cokKoseli: [], yeniDiger: [], duzenlenmis: [], kopya: [],
                      parcaSilinmis: [], tabakaYok: [], ornekYok: [], kavis: [], yay: [] };
      const daireGecerli = f => f.type === 'circle' && f.geometry
        && [f.geometry.cx, f.geometry.cy, f.geometry.cz ?? 0, f.geometry.radius].every(Number.isFinite)
        && Number.isFinite(Math.fround(f.geometry.cz ?? 0))
        && f.geometry.radius > 0 && f.geometry.radius < 1e6;
      const kaynakli = new Map(), yeniler = [], katmanDegisen = new Map(), grupSira = new Map();
      const geomDegisen = new Set();
      let bosYazi = 0, izlenmeyen = 0;

      /** Bağsız (yeni) nesneyi yazılabilirse `yeniler`e koyar, değilse nedenini kaydeder. */
      const yeniEkle = (f, i) => {
        const pr = f.properties || {};
        const yeni = Object.assign({}, f, { properties: Object.assign({}, pr) });
        delete yeni.properties.nczBas; delete yeni.properties.nczBoy; delete yeni.properties.nczDosya;
        if (yeni.properties.source === 'Netcad NCZ') delete yeni.properties.source;
        const kose = noktalar(f).length;
        /* 28.09.2026: sonlu-sayı denetimi YALNIZ daireye uygulanıyordu. Koordinatı NaN olan
           bir nokta/yazı/çizgi/alan (ör. eski `vp.canvasWidth` yazım hatasının ürettikleri)
           sessizce NCZ'ye çöp koordinatla yazılıyordu — hata vermekten daha kötüsü.
           Artık her tür yazılmadan önce denetleniyor; kusurlu nesne `yeniDiger`e düşer ve
           kullanıcıya hangi nesne olduğu söylenir. */
        if (f.type !== 'circle' && !noktalar(f).every(p =>
              p && Number.isFinite(Number(p.x)) && Number.isFinite(Number(p.y))
              && Number.isFinite(Number(p.z == null ? 0 : p.z)))) {
          sorun.yeniDiger.push(i); return;
        }
        let hedefTip = 0;
        if (f.type === 'point') hedefTip = 1;
        else if (daireGecerli(f)) hedefTip = 3;
        else if (f.type === 'text') {
          const g = f.geometry || {};
          if (!String(f.text != null ? f.text : (g.text || '')).trim()) { bosYazi++; return; }   // görünmez: atlanır, raporlanır
          hedefTip = 5;
        }
        else if (f.type === 'polyline') hedefTip = kose === 2 ? 2 : (kose >= 3 ? 7 : 0);
        else if (f.type === 'polygon') hedefTip = kose >= 3 ? 7 : 0;
        if (!hedefTip) { sorun.yeniDiger.push(i); return; }
        if (hedefTip === 7 && koseSayisi(f) > NCZParser.TUR7_EN_COK_KOSE) { sorun.cokKoseli.push(i); return; }
        if (!NCZParser._prototipVarMi(isk, hedefTip)) { sorun.ornekYok.push(i); return; }
        if (!tabakaNo.has(f.layer)) { sorun.tabakaYok.push(i); return; }
        yeniler.push(yeni);
      };

      features.forEach((f, i) => {
        // YAY (tür 4): kaynaktan gelen ve DEĞİŞMEMİŞ yay baytları birebir yazılır
        // (merkez/yarıçap/açılar okunuyor, kaydın kalan alanları çözülmedi).
        // Yeni çizilen ya da düzenlenen yay hâlâ yazılamaz: yazıp bozmaktansa durdur.
        // Blok eklemesi / tür 15 gibi ÇOK PARÇALI kayıttan gelen yay kendi kaydı değildir:
        // grup olarak (değişmediyse aynen) yazılır, yay denetimine girmez.
        const cokParcali = (f.properties || {}).nczBas != null && (f.properties.nczBas + 8 <= src.length)
          && [13, 15].includes(kayitTipi(f.properties.nczBas)) && kaynakGrup.has(f.properties.nczBas);
        if (f.type === 'arc' && !cokParcali) {
          const pr = f.properties || {};
          const bas = pr.nczBas;
          const yazilir = pr.nczTur === 4 && bas != null && pr.nczBoy != null
            && bas + 6 + pr.nczBoy <= src.length
            && NCZParser._kayitAyniMi(f, src, sv, bas, pr.nczBoy, 4,
                 tabakaNo.has(f.layer) ? tabakaNo.get(f.layer) : src[bas + 7]);
          if (!yazilir) { sorun.yay.push(i); return; }
          // yazılabilir: aşağıdaki normal "kaynak kaydına bağla" yolundan devam etsin
          // (erken return kaydı sahipsiz bırakıyor, yazarken kayıt düşüyordu)
        }
        if ((f.type === 'polyline' || f.type === 'polygon')
            && noktalar(f).some((p, j, pts) => p.bulge && (f.type === 'polygon' || j < pts.length - 1))) {
          sorun.kavis.push(i); return;
        }
        const pr = f.properties || {};
        const bagli = pr.nczBas != null && kaynakGrup.has(pr.nczBas)
          && (kimlik == null || pr.nczDosya == null || pr.nczDosya === kimlik);
        if (bagli) {
          if (!kaynakli.has(pr.nczBas)) { kaynakli.set(pr.nczBas, []); grupSira.set(pr.nczBas, []); }
          kaynakli.get(pr.nczBas).push(f);
          grupSira.get(pr.nczBas).push(i);
          return;
        }
        // Bu KAYNAK dosyadan okunmuş ama bir kayda bağlanamamış içerik: baytları
        // korunan kayıt/boşluk bloklarının içindedir, yeniden yazılırsa çoğalır.
        // (Şablondan yazarken kaynak başka dosyadır: o zaman yeni nesnedir.)
        if (!proje.sablondan && pr.source === 'Netcad NCZ' && pr.nczBas == null
            && (kimlik == null || pr.nczDosya == null || pr.nczDosya === kimlik)) { izlenmeyen++; return; }
        // Başka dosyadan (Proje Ekle), şablondan ya da kopyadan gelen bağ geçersizdir: yeni nesne
        yeniEkle(f, i);
      });

      for (const [bas, grup] of [...kaynakli]) {
        const sira = grupSira.get(bas), asil = kaynakGrup.get(bas), tip = kayitTipi(bas);
        const asilTabaka = adlar[src[bas + 7]];
        for (let j = 0; j < grup.length; j++) {
          if (!tabakaNo.has(grup[j].layer) && grup[j].layer !== asilTabaka) sorun.tabakaYok.push(sira[j]);
        }
        if (tip === 3 && grup.length === 1 && asil.length === 1) {
          if (imza(grup[0]) !== imza(asil[0])) {
            const dBoy = sv.getUint16(bas + 1, true);           // 89 normal, 117 adlı çeşit (R D+106)
            if (!daireGecerli(grup[0]) || (dBoy !== 89 && dBoy !== 117)) { sorun.duzenlenmis.push(sira[0]); continue; }
            geomDegisen.add(bas);
          }
          continue;
        }
        if (tip === 1 || tip === 2 || tip === 5) {
          if (grup.length > asil.length) { sorun.kopya.push(...sira.slice(asil.length)); continue; }
          if (grup.length > 1) {
            // Aynı kayıttan birden çok nesne (nadir): değişmemişse kayıt aynen kalır
            const s1 = grup.map(imza).sort().join('|'), s0 = asil.map(imza).sort().join('|');
            if (s1 !== s0) sorun.duzenlenmis.push(...sira);
            continue;
          }
          if (tip === 2 && noktalar(grup[0]).length !== 2) {
            // Çizgiye köşe eklenmiş: artık çoklu doğrudur. Eski kayıt düşer, yeni tür 7 kaydı yazılır.
            kaynakli.delete(bas);
            yeniEkle(grup[0], sira[0]);
          }
          continue;
        }
        if (tip === 7 && grup.length === 1 && asil.length === 1) {
          if (imza(grup[0]) !== imza(asil[0])) {
            const boy = sv.getUint16(bas + 1, true) - 1;
            const adliCesit = (grup[0].properties || {}).nczTur7Ofs === 133;   // _tur7Kaydi 133 düzenini korur
            if (NCZParser._tur7KoseSayisi(src, sv, bas, boy) < 0 && !adliCesit) { sorun.duzenlenmis.push(sira[0]); continue; }
            if (koseSayisi(grup[0]) > NCZParser.TUR7_EN_COK_KOSE) { sorun.cokKoseli.push(sira[0]); continue; }
            if (noktalar(grup[0]).length < 2) { sorun.duzenlenmis.push(sira[0]); continue; }
            geomDegisen.add(bas);
          }
          continue;                                    // tabaka değişikliğini _nesneKaydiYaz yapar
        }
        if (grup.length > asil.length) { sorun.kopya.push(...sira.slice(asil.length)); continue; }
        if (grup.length < asil.length) { sorun.parcaSilinmis.push(...sira); continue; }
        const s1 = grup.map(imza).sort().join('|'), s0 = asil.map(imza).sort().join('|');
        if (s1 !== s0) { sorun.duzenlenmis.push(...sira); continue; }
        // Parçaların tabakaları kaynaktakiyle aynıysa (blok eklemesinde parçalar farklı
        // tabakalarda olabilir) tabaka baytına dokunulmaz
        if (grup.map(f => f.layer).sort().join('|') === asil.map(f => f.layer).sort().join('|')) continue;
        const hedef = new Set(grup.map(f => (adlar[src[bas + 7]] === f.layer || !tabakaNo.has(f.layer)) ? src[bas + 7] : tabakaNo.get(f.layer)));
        if (hedef.size > 1) { sorun.duzenlenmis.push(...sira); continue; }
        const li = [...hedef][0];
        if (li !== src[bas + 7]) katmanDegisen.set(bas, li);
      }

      const indeksler = [...new Set(Object.values(sorun).flat())].sort((a, b) => a - b);
      if (indeksler.length) {
        const ADI = { cokKoseli: `${NCZParser.TUR7_EN_COK_KOSE}'den çok köşeli nesne`,
          yeniDiger: 'yazılamayan türde (daire/yay/bozuk geometri) nesne',
          duzenlenmis: 'geometrisi düzenlenmiş eğri / üçgen / adlı parsel kaydı', kopya: 'kopyalanmış nesne',
          parcaSilinmis: 'parçası silinmiş çok parçalı nesne', tabakaYok: 'dosyada yeri olmayan tabakadaki nesne',
          ornekYok: 'kaynak dosyada örneği olmayan türde yeni nesne', kavis: 'NCZ yay kaydı henüz desteklenmeyen kavisli çoklu doğru',
          yay: 'yerel NCZ kaydı henüz desteklenmeyen yay' };
        const yazilamayan = {};
        for (const [k, v] of Object.entries(sorun)) if (v.length) yazilamayan[k] = v.length;
        const e = new Error(`Netcad NCZ'ye yazılamayan ${indeksler.length} nesne var: `
          + Object.entries(yazilamayan).map(([k, n]) => `${n} ${ADI[k]}`).join(', ')
          + '. Eksik dosya yazmamak için dosya yazılmadı.');
        e.yazilamayan = yazilamayan;
        e.indeksler = indeksler;
        throw e;
      }
      return { kaynakli, yeniler, katmanDegisen, geomDegisen, bosYazi, izlenmeyen };
    }

    /** Tür 7 kaydı bilinen düzende mi? Köşe sayısı (kutu tutarlılığı da denetlenir) ya da -1. */
    /**
     * Tür 7 kaydının düzeni: köşe dizisi nerede başlıyor ve kaç köşe var?
     * İki başlık boyu görülür — 105 ve 133 (ADLI nesnede önü 28 bayt uzun;
     * yazı kaydındaki D+89/D+117 farkının aynısı). 25.09.2026: 250 dosyalık
     * taramada 1.321 çoklu doğru bu yüzden okunmuyordu (BAYıNDıR, BORU_HAT…).
     */
    /**
     * TÜR 15 — ÖZELLİKLİ NESNE (27.09.2026, 1.705 NCZ'lik arşivde çözüldü).
     * Netcad'in .NET tarafında tanımlı nesneleri: kayıt gövdesi D+0 yerleştirme noktası,
     * D+42/D+58 sınır kutusu; ardından sınıf kimliği ve `ff ff 0f 10` + u32 sayı ile bir
     * ÖZELLİK LİSTESİ: <7 bit uzunluk><ad><TypeCode><7 bit uzunluk><değer (metin)><7 bit
     * uzunluk><görünen etiket>… Liste başlıktaki kayıt boyunu aşıp sonraki kayda kadar sürer.
     * Görülen çeşitler:
     *   imageContent (+imageWidth/Height)  gömülü PNG/JPEG resim → kutuya yerleşen resim
     *   rtfData (+width/height, backgroundColor)  zengin metin kutusu → düz metin
     *   emsal/taks/kaks/hmax/yEncok…  (SM_YAPILASMA) imar yapılaşma koşulu etiketi
     *   genislik/yolTuru  (SM_YOL) imar yolu genişlik etiketi
     *   özelliksiz "BASIC" (GRID) koordinat ağı: D+142 <uzunluk><biçim adı>, ardından
     *     +13 genişlik, +21 yükseklik, +29/+37 aralık (f64) — kutuyla birebir doğrulandı.
     * Etiketlerin ve ağın Netcad'deki GÖRÜNÜŞÜ (yazı biçimi, artı boyu) DOĞRULANMADI.
     */
    static _tur15Nesneleri(u8, view, k, D, L, props, oku, son, features) {
      const kMin = oku(D, 42), kMaks = oku(D, 58), p0 = oku(D, 0);
      const kutu = kMin && kMaks ? { x0: Math.min(kMin.x, kMaks.x), y0: Math.min(kMin.y, kMaks.y),
                                     x1: Math.max(kMin.x, kMaks.x), y1: Math.max(kMin.y, kMaks.y) } : null;
      const ekle = (f, ek) => { f.properties = Object.assign({}, props, ek || {}); features.push(f); };
      const oz = NCZParser._nesneOzellikleri(u8, D, Math.min(son, k.bas + 6 + k.boy + (1 << 22)));
      const deger = (ad) => (oz[ad] ? oz[ad].v : undefined);
      const yazi = (x, y, metin, boy, hiza, ek) => ekle({ type: 'text', layer: L,
        geometry: { x, y, z: 0, text: metin }, text: metin,
        style: { fontSize: boy, anchor: hiza } }, Object.assign({ text: metin }, ek));

      // 1) GÖMÜLÜ RESİM
      if (deger('imageContent') && kutu && kutu.x1 > kutu.x0 && kutu.y1 > kutu.y0) {
        const b64 = deger('imageContent').replace(/\s+/g, '');
        const tur = b64.startsWith('iVBOR') ? 'png' : b64.startsWith('/9j/') ? 'jpeg'
                  : b64.startsWith('R0lG') ? 'gif' : b64.startsWith('Qk') ? 'bmp' : null;
        if (tur) ekle({ type: 'image', layer: L, geometry: { x: kutu.x0, y: kutu.y0, z: 0,
          width: kutu.x1 - kutu.x0, height: kutu.y1 - kutu.y0, src: `data:image/${tur};base64,${b64}` } },
          { nczNesne: 'resim' });
        return;
      }
      // 2) ZENGİN METİN KUTUSU
      if (deger('rtfData') && kutu) {
        const rtf = NCZParser._b64Metin(deger('rtfData'));
        const metin = NCZParser._rtfMetin(rtf).replace(/\t/g, '    ').replace(/\s+$/, '');
        if (!metin.trim()) return;
        const satir = metin.split('\n'), enUzun = Math.max(...satir.map(s => s.length), 1);
        const w = kutu.x1 - kutu.x0, h = kutu.y1 - kutu.y0;
        // ÖLÇEK: `width` kutunun PİKSEL genişliği (96 dpi), kutu dünyada w metre →
        // m/px = w / width. Yazı boyu RTF \fsN (yarım punto; yoksa 12 pt):
        // em = N/2 pt × 96/72 px × m/px. (1000tadilat: 14 pt, 656 px ↔ 241,9 m → 6,9 m;
        // 9 paragraf kutu genişliğinde kayınca kutu yüksekliğini dolduruyor.)
        const pxGen = Number(deger('width'));
        const govde = rtf.replace(/\{\\(fonttbl|stylesheet|colortbl)[^]*?\}\}/g, '');
        const fs = +((/\\fs(\d+)/.exec(govde) || [])[1] || 24);
        let boy = (pxGen > 0 && w > 0) ? (fs / 2) * (96 / 72) * (w / pxGen) : 0;
        if (!(boy > 0) || boy > h) boy = Math.max(0.01, Math.min(h / (satir.length * 1.2), w / (enUzun * 0.6)));
        const hiza = /\\qc\b/.test(rtf) ? 'c' : (/\\qr\b/.test(rtf) ? 'r' : 'l');
        const x = hiza === 'c' ? (kutu.x0 + kutu.x1) / 2 : (hiza === 'r' ? kutu.x1 : kutu.x0);
        // ARKA PLAN: backgroundColor tanımlıysa kutu dolu çizilir, altındaki çizgileri örter
        // (kağıtta beyaz kutu). Ekranda zemin rengiyle örtülür (DWG WIPEOUT gibi).
        const zemin = Number(deger('backgroundColor'));
        if (Number.isFinite(zemin) && zemin >= 0) {
          const P = (px, py) => ({ x: px, y: py, z: 0 });
          const k4 = [P(kutu.x0, kutu.y0), P(kutu.x1, kutu.y0), P(kutu.x1, kutu.y1), P(kutu.x0, kutu.y1)];
          ekle({ type: 'polygon', layer: L, points: k4, geometry: { points: k4 } },
               { nczNesne: 'metinKutusuZemin', tarama: { kati: true, maske: true, desen: 'MASKE', cizgiler: [] } });
        }
        yazi(x, kutu.y1, metin, boy, 't' + hiza, { nczNesne: 'metinKutusu' });
        const f = features[features.length - 1];
        if (/\\b(?![a-z])/.test(govde)) f.style.bold = true;
        const yt = /\\fonttbl\{\\f0[^ ;]*\s([^;}]+);/.exec(rtf);
        if (yt) f.style.fontFamily = yt[1].trim();
        f.style.lineSpacing = 0.69;                  // RTF satır aralığı ≈ 1,15 em (kanvas 5/3 em alır)
        f.style.sarGenislik = w;                     // kanvas satırları kutu genişliğinde kaydırır
        return;
      }
      // 3) İMAR YAPILAŞMA KOŞULU
      if (oz.choiceType || oz.emsal || oz.yEncok) {
        const ond = Number(deger('numberOfDecimalPlace'));
        const bic = (v) => (Number.isFinite(Number(v)) && ond >= 0 && ond <= 6) ? Number(v).toFixed(ond) : String(v);
        const bos = (ad) => deger(ad) === 'True';
        const satir = [];
        for (const [ad, et, chk] of [['emsal', 'E', 'chkEmsalIsNull'], ['taks', 'TAKS', 'chkTaksIsNull'],
          ['kaks', 'KAKS', 'chkKaksIsNull'], ['minTaks', 'min TAKS', 'chkMinTaksIsNull'],
          ['minKaks', 'min KAKS', 'chkMinKaksIsNull'], ['hmax', 'Hmax', 'chkHmaxIsNull'],
          ['yEncok', 'Yençok', 'chkYEnCokIsNull']]) {
          if (deger(ad) === undefined || bos(chk)) continue;
          satir.push(`${et}=${bic(deger(ad))}`);
        }
        const hm = deger('HmaxType');
        if (hm && hm !== 'None' && !bos('chkHmaxTypeIsNull')) satir.push(hm);
        const m = kutu ? { x: (kutu.x0 + kutu.x1) / 2, y: (kutu.y0 + kutu.y1) / 2 } : p0;
        if (!satir.length || !m) return;
        const h = kutu ? Math.min(kutu.y1 - kutu.y0, (kutu.x1 - kutu.x0) / 3) : 10;
        yazi(m.x, m.y, satir.join('\n'), Math.max(0.5, h / (satir.length * 5 / 3 + 1)), 'mc', { nczNesne: 'yapilasma' });
        return;
      }
      // 4) İMAR YOLU GENİŞLİĞİ
      if (deger('genislik') !== undefined) {
        const g = Number(deger('genislik'));
        const m = p0 || (kutu && { x: (kutu.x0 + kutu.x1) / 2, y: (kutu.y0 + kutu.y1) / 2 });
        if (!m) return;
        const h = kutu ? Math.min(kutu.y1 - kutu.y0, kutu.x1 - kutu.x0) : 20;
        yazi(m.x, m.y, Number.isFinite(g) ? `${g.toFixed(2)} m` : String(deger('genislik')), Math.max(0.5, h / 7), 'mc',
             { nczNesne: 'yolGenisligi', yolTuru: deger('yolTuru') });
        return;
      }
      // 5) KOORDİNAT AĞI (GRID)
      const s = D + 142, n = u8[s];
      if (!kutu || !p0 || !(n >= 1 && n <= 20) || s + 1 + n + 45 > u8.length) return;
      let ad = '';
      for (let i = 0; i < n; i++) { const c = u8[s + 1 + i]; if (c < 65 || c > 90) return; ad += String.fromCharCode(c); }
      const t = s + 1 + n;
      const gW = view.getFloat64(t + 13, true), gH = view.getFloat64(t + 21, true);
      const dx = view.getFloat64(t + 29, true), dy = view.getFloat64(t + 37, true);
      const W = kutu.x1 - kutu.x0, H = kutu.y1 - kutu.y0;
      if (!(Math.abs(gW - W) <= Math.max(0.01, W * 0.01) && Math.abs(gH - H) <= Math.max(0.01, H * 0.01))) return;
      if (!(dx > 0 && dy > 0)) return;
      const ek = { nczNesne: 'koordinatAgi', agBicimi: ad, agAraligi: [dx, dy] };
      const cizgi = (a, b) => ekle({ type: 'polyline', layer: L, points: [a, b], geometry: { points: [a, b] } }, ek);
      const P = (x, y) => ({ x, y, z: 0 });
      // çerçeve
      const cer = [P(kutu.x0, kutu.y0), P(kutu.x1, kutu.y0), P(kutu.x1, kutu.y1), P(kutu.x0, kutu.y1)];
      ekle({ type: 'polygon', layer: L, points: cer, geometry: { points: cer } }, ek);
      const xs = [], ys = [];
      for (let x = Math.ceil(kutu.x0 / dx - 1e-9) * dx; x <= kutu.x1 + 1e-9 && xs.length < 400; x += dx) xs.push(x);
      for (let y = Math.ceil(kutu.y0 / dy - 1e-9) * dy; y <= kutu.y1 + 1e-9 && ys.length < 400; y += dy) ys.push(y);
      const kol = Math.min(dx, dy) * 0.05, yb = Math.min(dx, dy) * 0.04;
      if (xs.length * ys.length <= 20000) {
        for (const x of xs) for (const y of ys) {
          cizgi(P(Math.max(kutu.x0, x - kol), y), P(Math.min(kutu.x1, x + kol), y));
          cizgi(P(x, Math.max(kutu.y0, y - kol)), P(x, Math.min(kutu.y1, y + kol)));
        }
      }
      // kenar yazıları: X (doğu) altta, Y (kuzey) solda
      for (const x of xs) yazi(x, kutu.y0 - yb * 0.4, String(Math.round(x)), yb, 'tc', ek);
      for (const y of ys) yazi(kutu.x0 - yb * 0.4, y, String(Math.round(y)), yb, 'mr', ek);
    }

    /**
     * BLOK TANIMLARI (27.09.2026). Kayıtlar arasındaki boşlukta blok başlığı:
     *   10 00 00 00 00 0f 1f 00 00 00 <uzunluk><ad…>   (ör. "LEJANT", "MENHOLE", "6")
     * Başlığı izleyen YEREL koordinatlı kayıtlar bloğun içeriğidir (çizim penceresine
     * düşen ilk kayıtta ya da sonraki başlıkta biter). Döner: ad → { kayitlar }.
     */
    static _blokTanimlari(view, u8, totalBytes, kayitlar) {
      const bloklar = new Map();
      if (!kayitlar.length) return bloklar;
      let yMin = -1e12, yMax = 1e12, xMin = -1e12, xMax = 1e12, pencereVar = false;
      if (totalBytes > 88) {
        const a = view.getFloat64(49, true), b = view.getFloat64(57, true);
        const c = view.getFloat64(65, true), d = view.getFloat64(73, true);
        if ([a, b, c, d].every(v => isFinite(v)) && c > a && d > b) {
          const py = Math.max(50, (c - a) * 0.25), px = Math.max(50, (d - b) * 0.25);
          yMin = a - py; yMax = c + py; xMin = b - px; xMax = d + px; pencereVar = true;
        }
      }
      if (!pencereVar) return bloklar;
      // Çizim penceresinde YA DA büyük (ülke) koordinatlı kayıt blok tanımı değildir:
      // başlıktaki sınır bayat olabildiği için yalnız pencereye güvenilmez.
      // Başlık sınırı orijini de kapsıyorsa (PLANALTLI.NCZ: -1,5 … 4.557.879) blok
      // tanımlarını da içine alır — o zaman sınıra bakılmaz.
      const orijinli = yMin <= 0 && yMax >= 0 && xMin <= 0 && xMax >= 0;
      // Blok bölümünün SONU: `?? 00 00 00 00 17 00 00 00 00 1d 50` ile başlayan bölüm
      // (ardından çizimin dünya koordinatlı kutuları gelir)
      const bolumSonu = (q) => u8[q + 1] === 0 && u8[q + 2] === 0 && u8[q + 3] === 0 && u8[q + 4] === 0
        && u8[q + 5] === 0x17 && u8[q + 6] === 0 && u8[q + 7] === 0 && u8[q + 8] === 0 && u8[q + 9] === 0
        && u8[q + 10] === 0x1d && u8[q + 11] === 0x50;
      let sonIsaretVar = false;
      for (let q = Math.max(0, kayitlar[0].bas - 4096); q < totalBytes - 12; q++) {
        if (u8[q + 10] === 0x1d && u8[q + 11] === 0x50 && u8[q + 5] === 0x17 && u8[q] !== 0 && bolumSonu(q)) { sonIsaretVar = true; break; }
      }
      // Blok içeriği GÖRELİ ama büyük olabilir (ZOBRAN-3 "MUAYENE BACA": 41.100 m ötelemeli).
      // Dünya koordinatı sayılan: 100 km'den büyük değer. SON işareti olmayan dosyada ek
      // olarak (orijini kapsamayan) başlık sınırının içi de dünya sayılır.
      // SON işareti varsa bölümler yalnız işaretlerle ayrılır (içerik -368 km göreli bile
      // olabiliyor: SAHA_PLENT "fdg"); yoksa koordinatla tahmin edilir.
      const dunyada = (D, o) => {
        if (sonIsaretVar || D + o + 16 > totalBytes) return false;
        const y = view.getFloat64(D + o, true), x = view.getFloat64(D + o + 8, true);
        if (!isFinite(y) || !isFinite(x)) return false;
        if (!orijinli && y >= yMin && y <= yMax && x >= xMin && x <= xMax) return true;
        // Göreli blok içeriği yüz km'leri bulabiliyor (GUZERGAH.NCZ: -147 km); ülke
        // koordinatının kuzey değeri ise milyonlarca metre
        return (Math.abs(y) > 1e6 || Math.abs(x) > 1e6) && Math.abs(y) < 1e8 && Math.abs(x) < 1e8;
      };
      let cur = null;
      // İlk bloğun başlığı ilk kayıttan önce, veri bölümünün başındadır (u32@41)
      const veriBas = totalBytes > 45 ? view.getUint32(41, true) : 0;
      let onceki = (veriBas > 0 && veriBas <= kayitlar[0].bas) ? veriBas : Math.max(0, kayitlar[0].bas - 512);
      for (const k of kayitlar) {
        for (let q = onceki; q + 11 < k.bas; q++) {
          if (u8[q] !== 0 && bolumSonu(q)) { cur = null; continue; }
          // İlk bayt sabit değil (0x10, 0x0d … görüldü); ardındaki 00 00 00 00 0f 1f 00 00 00 sabit
          if (u8[q] !== 0 && u8[q + 1] === 0 && u8[q + 2] === 0 && u8[q + 3] === 0 && u8[q + 4] === 0
              && u8[q + 5] === 0x0f && u8[q + 6] === 0x1f && u8[q + 7] === 0 && u8[q + 8] === 0 && u8[q + 9] === 0) {
            const n = u8[q + 10];
            if (n >= 1 && n <= 63 && q + 11 + n <= k.bas) {
              const ad = NCZParser._cp1254(Array.from(u8.subarray(q + 11, q + 11 + n)));
              // DWG'den gelen $MODEL_SPACE/$PAPER_SPACE başlığından sonrası çizimin kendisidir
              if (/^\$(MODEL|PAPER)_SPACE/i.test(ad)) { cur = null; continue; }
              cur = { ad, kayitlar: [] };
              if (!bloklar.has(ad)) bloklar.set(ad, cur);
            }
          }
        }
        if (cur) {
          if (dunyada(k.D, 0) || dunyada(k.D, 42)) cur = null;   // çizimin kendisi başladı
          else cur.kayitlar.push(k);
        }
        onceki = k.bas + 6 + k.boy;
      }
      return bloklar;
    }

    /** Bloğun içeriği (yerel koordinatlı nesneler) — ilk istekte okunur, iç içe bloklar dahil. */
    static _blokNesneleri(bloklar, ad, view, u8, totalBytes, layers, derinlik) {
      const b = bloklar.get(ad);
      if (!b || derinlik > 8) return null;
      if (b.nesneler === undefined) {
        b.nesneler = null;                                  // döngü koruması
        b.nesneler = NCZParser._kayitlardanNesneler(view, u8, totalBytes, layers, b.kayitlar, [], null,
          { pencereYok: true, bloklar, derinlik: derinlik + 1 });
      }
      return b.nesneler;
    }

    /** Blok içeriğindeki nesneyi yerleştirir: P' = ekleme + döndür(açı)·(sx·x, sy·y). */
    static _blokDonustur(f0, p, aci, sx, sy) {
      const f = JSON.parse(JSON.stringify(f0));
      const c = Math.cos(aci), s = Math.sin(aci);
      const don = (q) => {
        const x = q.x * sx, y = q.y * sy;
        return Object.assign({}, q, { x: p.x + x * c - y * s, y: p.y + x * s + y * c });
      };
      const g = f.geometry || {};
      const derece = aci * 180 / Math.PI, olcek = Math.abs(sy) || 1;
      if (Array.isArray(g.points)) { g.points = g.points.map(don); f.points = g.points; }
      if (Array.isArray(g.halkalar)) g.halkalar = g.halkalar.map(h => h.map(don));
      if (f.type === 'point' || f.type === 'text') {
        const q = don({ x: g.x, y: g.y }); g.x = q.x; g.y = q.y;
        if (f.type === 'text') {
          f.style = Object.assign({}, f.style);
          f.style.rotation = (f.style.rotation || 0) + derece;
          if (f.style.fontSize) f.style.fontSize *= olcek;
          if (f.style.sarGenislik) f.style.sarGenislik *= Math.abs(sx) || 1;
        } else if (f.properties) {
          if (f.properties.sembolAci != null || f.properties.sembol) f.properties.sembolAci = (f.properties.sembolAci || 0) + aci;
          if (f.properties.sembolBoy) f.properties.sembolBoy *= olcek;
        }
      }
      if (f.type === 'circle' || f.type === 'arc') {
        const q = don({ x: g.cx, y: g.cy }); g.cx = q.x; g.cy = q.y;
        g.radius *= Math.abs(sx) || 1;
        if (f.type === 'arc') { g.startAngle += aci; g.endAngle += aci; }
      }
      if (f.type === 'image') {
        const a = don({ x: g.x, y: g.y }), b = don({ x: g.x + g.width, y: g.y + g.height });
        g.x = Math.min(a.x, b.x); g.y = Math.min(a.y, b.y); g.width = Math.abs(b.x - a.x); g.height = Math.abs(b.y - a.y);
      }
      return f;
    }

    /** Tür 15 özellik listesi: ad → { t (TypeCode), v (değer metni), etiket }. */
    static _nesneOzellikleri(u8, a, b) {
      const out = {};
      const oku7 = (p) => { let n = 0, s = 0, c; do { if (p >= b) return null; c = u8[p++]; n |= (c & 0x7f) << s; s += 7; } while ((c & 0x80) && s < 35); return [n, p]; };
      const harf = (c) => (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95 || (c >= 48 && c <= 57);
      const metin = (x, y) => {
        if (typeof TextDecoder !== 'undefined') return new TextDecoder('utf-8').decode(u8.subarray(x, y));
        return Buffer.from(u8.subarray(x, y)).toString('utf8');
      };
      for (let p = a; p < b - 4; p++) {
        const n = u8[p];
        if (n < 1 || n > 40 || p + 1 + n + 2 > b) continue;
        let ok = harf(u8[p + 1]) && !(u8[p + 1] >= 48 && u8[p + 1] <= 57);
        for (let q = 1; ok && q <= n; q++) ok = harf(u8[p + q]);
        if (!ok) continue;
        const t = u8[p + 1 + n];
        if (t < 2 || t > 18) continue;                          // .NET TypeCode
        const r = oku7(p + 2 + n); if (!r) continue;
        const [m, q] = r; if (q + m > b) continue;
        const q2 = q + m, n2 = u8[q2];
        if (!(n2 >= 1 && n2 <= 80) || q2 + 1 + n2 > b) continue;
        let et = true; for (let j = 1; j <= n2 && et; j++) et = u8[q2 + j] >= 0x20;
        if (!et) continue;
        const ad = String.fromCharCode(...u8.subarray(p + 1, p + 1 + n));
        if (!(ad in out)) out[ad] = { t, v: metin(q, q + m), etiket: metin(q2 + 1, q2 + 1 + n2) };
        p = q2 + n2;
      }
      return out;
    }

    static _b64Metin(s) {
      try {
        if (typeof atob === 'function') return atob(String(s).replace(/\s+/g, ''));
        return Buffer.from(String(s), 'base64').toString('latin1');
      } catch (e) { return ''; }
    }

    /** RTF → düz metin (\par satır, \uN ve \'hh CP1254, tablo/yazı tipi grupları atlanır). */
    static _rtfMetin(rtf) {
      let out = '', i = 0, atla = false;
      const yigin = [];
      const HEDEF = /^\\(fonttbl|colortbl|stylesheet|info|listtable|listoverridetable|pict|header|footer|generator|rsidtbl|themedata|latentstyles)\b/;
      while (i < rtf.length) {
        const c = rtf[i];
        if (c === '{') {
          yigin.push(atla); i++;
          if (rtf.startsWith('\\*', i) || HEDEF.test(rtf.slice(i, i + 24))) atla = true;
          continue;
        }
        if (c === '}') { atla = yigin.length ? yigin.pop() : false; i++; continue; }
        if (c === '\\') {
          const s = rtf[i + 1];
          if (s === '\\' || s === '{' || s === '}') { if (!atla) out += s; i += 2; continue; }
          if (s === "'") {
            if (!atla) out += NCZParser._cp1254([parseInt(rtf.substr(i + 2, 2), 16)]);
            i += 4; continue;
          }
          const m = /^\\([a-zA-Z]+)(-?\d+)? ?/.exec(rtf.slice(i, i + 40));
          if (!m) { i += 2; continue; }
          i += m[0].length;
          if (atla) continue;
          if (m[1] === 'par' || m[1] === 'line') out += '\n';
          else if (m[1] === 'tab') out += '\t';
          else if (m[1] === 'u' && m[2] != null) {
            let cp = +m[2]; if (cp < 0) cp += 65536;
            out += String.fromCharCode(cp);
            if (rtf[i] === '\\' && rtf[i + 1] === "'") i += 4; else if (rtf[i] && rtf[i] !== '\\' && rtf[i] !== '{' && rtf[i] !== '}') i += 1;
          }
          continue;
        }
        if (c !== '\r' && c !== '\n' && !atla) out += c;
        i++;
      }
      return out;
    }

    static _tur7Duzen(src, sv, bas, boy) {
      for (const ofs of [105, 133]) {
        const N = NCZParser._tur7KoseSayisi(src, sv, bas, boy, ofs);
        if (N >= 2) return { N, ofs };
      }
      return null;
    }

    static _tur7KoseSayisi(src, sv, bas, boy, ofsIstek) {
      const D = bas + 8, govde = boy - 2;
      const ONK = ofsIstek || 105;
      if (govde < ONK + 24 || (govde - ONK) % 24 !== 0 || D + govde > src.length) return -1;
      const N = (govde - ONK) / 24;
      // Kayıttaki sınır kutusu köşeleri GEVŞEK sarar: Netcad kutuyu yuvarlıyor ve
      // düzenlemeden sonra tazelemeyebiliyor (25.09.2026, 14_15_COMLEKCILER_HAYDARLAR.NCZ:
      // DERE kayıtlarında köşe kutunun 0,2 m dışındaydı, kayıt "bilinmeyen düzen" sayılıp
      // 2 köşeli nesneler HİÇ okunmuyordu — 3+ köşeliler zincir tarayıcısından geliyordu).
      // Amaç zaten yerel koordinatlı blok tanımlarını elemek; onlar bu payla da elenir,
      // üstelik çağıran taraf köşeleri ayrıca dosya sınırlarıyla süzüyor.
      const y0 = Math.min(sv.getFloat64(D + 42, true), sv.getFloat64(D + 58, true));
      const y1 = Math.max(sv.getFloat64(D + 42, true), sv.getFloat64(D + 58, true));
      const x0 = Math.min(sv.getFloat64(D + 50, true), sv.getFloat64(D + 66, true));
      const x1 = Math.max(sv.getFloat64(D + 50, true), sv.getFloat64(D + 66, true));
      if (!(isFinite(y0) && isFinite(y1) && isFinite(x0) && isFinite(x1))) return -1;
      const payY = Math.max(0.5, (y1 - y0) * 0.05), payX = Math.max(0.5, (x1 - x0) * 0.05);
      for (let i = 0; i < N; i++) {
        const y = sv.getFloat64(D + ONK + i * 24, true), x = sv.getFloat64(D + ONK + 8 + i * 24, true);
        if (!isFinite(y) || !isFinite(x)) return -1;
        if (!(y >= y0 - payY && y <= y1 + payY && x >= x0 - payX && x <= x1 + payX)) return -1;
      }
      return N;
    }

    static get TUR7_EN_COK_KOSE() { return 2700; }

    /** Kayıtlar veri bölümünün başından itibaren kesintisiz bir zincir mi? */
    static _kayitZinciriTam(view, totalBytes, kayitlar, allowVerifiedPrefix = false) {
      if (!kayitlar.length || totalBytes < 49) return false;
      let q = view.getUint32(41, true);
      if (q < 49 || q >= totalBytes) return false;
      const records = new Map(kayitlar.map(k => [k.bas, k]));
      let matched = 0;
      // Older files may interleave unframed attributes. A typed record reached
      // from the declared section start anchors recovery, regardless of count.
      const partial = () => allowVerifiedPrefix && matched > 0;
      // Every section is <kind:u8><payloadSize:u32le><payload>. Walk actual
      // lengths, including variable-length groups and block definitions.
      // Never search for a magic group size or infer validity from >=20 objects.
      while (q < totalBytes) {
        if (q + 5 > totalBytes) return partial();
        const kind = view.getUint8(q), size = view.getUint32(q + 1, true) + 5;
        if (!kind || size > totalBytes - q) return partial();
        if (kind === 0x15 || kind === 0x16) {
          const k = records.get(q);
          if (!k || k.bas + 6 + k.boy !== q + size) return partial();
          matched++;
        }
        q += size;
      }
      return (q === totalBytes && matched === kayitlar.length) || partial();
    }

    /**
     * NETCAD 8.6'NIN KENDİ KAYDETTİĞİ örnek kayıtlar (17.09.2026, Netcad 8.6.0.5102,
     * STANDARD.NCZ şablonundan yeni proje). Kaynak dosyada o türden kayıt yoksa
     * yeni nesne bunlardan üretilir. Adlar temizlendi; koordinat/kutu/yazı alanları
     * yazılırken zaten yamanır. Tür 7 için yalnız 113 baytlık ön-ek (başlık + gövde
     * önü) tutulur; köşeler kayda göre eklenir. Netcad bu yolla üretilen tür 7
     * kaydını yeniden kaydederken tek baytını değiştirmedi.
     */
    static _yerlesikOrnek(tip) {
      const HEX = {
        // Kurulu Netcad YAPILASMA_3B_15.NCZ, ofset 79778; merkez 0,0, R=10.
        // Bu kayıt kaynak dosyadan alınmıştır; üretilmiş çıktı henüz canlı Netcad'de sınanmadı.
        3: '155900000003030100000000000000000000000000000000000000000000804000000001000000000000000000000000000000000000000024c000000000000024c000000000000024400000000000002440000000000000000000002440',
        1: '1568000000010100583c7baa5a714240e93061fd150d5c400000000000000000000000000000000000000000000000000000000000a05a514240000000607cd35b40000000a05a91424000008093af465c40000000000000000000000000000000000000000000000000000000',
        2: '15650000000202002ae27418ce8527c04501ca065814624000000000000000000000000000000000000000000000000000009688d3215f9236c04501ca06581462402ae27418ce8527c0f6af491403d66840000000009688d3215f9236c0f6af491403d6684000000000',
        5: '1566000000050500b4c8ac5034d1114055de160469ba6040000000000000000000000000000000000000000000000000803f0000006034d11140000000e0366b60400000009871263840000000a0ad3063400000000000006040000000004c00000944454e454d4520c7dd',
        7: '15fc000000070700000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000100000000000000000000000'
      };
      const h = HEX[tip];
      if (!h) return null;
      const u8 = new Uint8Array(h.length / 2);
      for (let i = 0; i < u8.length; i++) u8[i] = parseInt(h.substr(i * 2, 2), 16);
      return u8;
    }

    /** Bu türden yeni kayıt üretilebilir mi (kaynakta örnek ya da uygun yerleşik örnek)? */
    static _prototipVarMi(isk, tip) {
      if (tip === 7) return true;                                  // yerleşik ön-ek her iki sürüme uyarlanır
      if (isk.prototip && isk.prototip[tip]) return true;
      return !isk.eskiBicim && !!NCZParser._yerlesikOrnek(tip);   // 5.2 gövdesi 8.6 örneğiyle yazılmaz
    }

    /**
     * Tek bir nesnenin NCZ kaydını üretir.
     *  · Nesne kaynak dosyadan geldiyse ve değişmemişse → baytları BİREBİR.
     *  · Değişmiş / yeni ise → aynı türden prototip kopyalanır, bilinen
     *    alanlar yamanır (koordinat, kot, yazı, yükseklik, tabaka).
     *  · Türü yazamıyorsak null döner (nesne atlanır, sayısı raporlanır).
     */
    static _nesneKaydiYaz(f, src, sv, isk, tabakaNo, geomDegisen) {
      const pr = f.properties || {};
      const tip = pr.nczTur;
      // Kaynak kaydı var mı?
      const varKaynak = (pr.nczBas != null && pr.nczBoy != null &&
                         pr.nczBas + 6 + pr.nczBoy <= src.length);

      // Tabaka eşlenemediyse nesnenin KENDİ kaydındaki tabaka numarası korunur
      // (tahminle 0'a atmak nesneyi yanlış tabakaya taşıyordu).
      // Aynı ADLI iki tabaka olabilir (PLANKADASTROLU.NCZ): nesnenin tabakası değişmediyse
      // kaydın KENDİ tabaka numarası korunur, ada göre ilk eşleşene taşınmaz.
      const kendi = varKaynak ? src[pr.nczBas + 7] : -1;
      const li = (kendi >= 0 && (isk.tabakaAdlari || [])[kendi] === f.layer) ? kendi
               : tabakaNo.has(f.layer) ? tabakaNo.get(f.layer)
               : (varKaynak ? kendi : 0);
      if (li > 255) return null;
      // Ön denetimin "geometrisi değişti, yeniden üret" dediği tür 7 kaydı
      const geomYeni = varKaynak && geomDegisen && geomDegisen.has(pr.nczBas);

      // 1) Değişmemiş mi? Kaydı okuyup nesnenin şimdiki değerleriyle karşılaştır.
      if (varKaynak && !geomYeni && NCZParser._kayitAyniMi(f, src, sv, pr.nczBas, pr.nczBoy, tip, li, isk)) {
        return src.slice(pr.nczBas, pr.nczBas + 6 + pr.nczBoy);
      }

      // 2) Üzerine yazılacak kayıt: nesnenin kendi kaydı ya da aynı türden örnek
      let kayit, yeniNesne = false;
      if (varKaynak) kayit = src.slice(pr.nczBas, pr.nczBas + 6 + pr.nczBoy);
      else if (pr.source === 'Netcad NCZ') {
        // KAYNAK DOSYADAN GELEN ama kaydına bağlanamamış nesne.
        // Baytları korunan kayıt/boşluk bloklarının içindedir; prototipten
        // yeniden üretmek AYNI nesneyi ikinci kez yazar. Bu yüzden yazılmaz.
        // (Bu kaçırıldığında 884 yazılı bir dosya ~53 KB şişip Netcad'de
        // açılmıyordu.)
        return null;
      }
      else {
        // Uygulamada YENİ çizilmiş nesne
        yeniNesne = true;
        const kose = (f.points || (f.geometry && f.geometry.points) || []).length;
        const hedefTip = f.type === 'point' ? 1 : f.type === 'text' ? 5 : f.type === 'circle' ? 3
          : f.type === 'polygon' ? (kose >= 3 ? 7 : 0)
          : f.type === 'polyline' ? (kose === 2 ? 2 : (kose >= 3 ? 7 : 0)) : 0;
        if (!hedefTip) return null;
        kayit = NCZParser._ornekKayit(src, isk, hedefTip);
        if (!kayit) return null;
      }
      const gercekTip = kayit[5] === 0 ? kayit[6] : kayit[5];

      const kv = new DataView(kayit.buffer, kayit.byteOffset, kayit.byteLength);
      const D = 8;                                   // gövde kaydın başından +8
      const boy = kayit.length - 6;
      const eski = kayit[5] === 0;                   // 5.2 biçimi
      kayit[7] = li;                                 // TABAKA
      if (!eski && kayit.length > D + 27) kayit[D + 27] = li;   // 8.5+: gövdedeki tabaka kopyası (%100 ölçüldü)

      /* ÇİZGİ TİPİ (D+25, eski dosyalarda D+24 de aynı) — bkz. _hatTablosu başındaki not.
         Tür dallarından ÖNCE yazılır: tür 7'de "yalnız tabakası değişti" yolu erken
         return ediyor, tür 7 kaydı da bu ön-eki kopyalıyor. Çözülemeyen ad (dosyanın
         tablosunda yok) sayılır ve baytlara DOKUNULMAZ — uydurma indeks çizimi bozar. */
      if (NCZParser.HAT_ALAN_TURLERI.includes(gercekTip) && D + 26 <= kayit.length) {
        const { indeks } = NCZParser._hatTablosu(src, isk);
        if (indeks.size) {
          const no = NCZParser._hatIndeksi(NCZParser._hatAdi(f), indeks);
          if (no == null) isk._hatYazilamayan = (isk._hatYazilamayan || 0) + 1;
          else {
            if (kayit[D + 24] !== 0) kayit[D + 24] = no;   // eski dosyalarda ikisi birlikte
            kayit[D + 25] = no;
          }
        }
      }

      const koy = (o, x, y) => {
        if (D + o + 16 > kayit.length) return false;
        kv.setFloat64(D + o, y, true); kv.setFloat64(D + o + 8, x, true); return true;
      };
      const kotKoy = (o, z) => {
        if (!Number.isFinite(z) || !Number.isFinite(Math.fround(z))) throw new Error('NCZ kotu sonlu bir float32 değer olmalıdır. Dosya yazılmadı.');
        kv.setFloat32(D + o, z, true);
      };
      /**
       * Kayıttaki 10 karakterlik ad alanı (D+78 uzunluk, D+79..88). Netcad gibi adın ilk 10
       * karakteri; tamamı kaydın önündeki uzun ad öğesine yazılır (kayıt döngüsü, _adBlokuSec).
       *
       * 29.09.2026: eskiden `if (!yeniNesne) return;` vardı — yalnız YENİ çizilen
       * noktaya ad yazılıyordu. Dosyadan gelen bir noktayı yeniden adlandırınca
       * (Nokta Editörü, Obje Özellikleri) yeni ad hiç yazılmıyordu.
       * Artık ad DEĞİŞTİYSE mevcut kayda da yazılır. Alan çözülemiyorsa
       * (`nczAdOkunamaz`) dokunulmaz — bilinmeyen baytı bozmaktansa adı yazmayız.
       */
      const adYaz = () => {
        if (D + 89 > kayit.length) return;
        if (!yeniNesne && pr.nczAdOkunamaz) return;
        const istenen = NCZParser._featureAdi(f);
        if (!yeniNesne) {
          const simdiki = NCZParser._noktaAdi(kayit, D, NCZParser._adBloklari(src).get(pr.nczBas));
          if (simdiki.durum === 'okunamaz') return;
          if (simdiki.ad === istenen) return;                 // değişmemiş: baytlara dokunma
        }
        const ad = NCZParser._cp1254Yaz(istenen).slice(0, 10);
        kayit.fill(0, D + 78, D + 89);
        kayit[D + 78] = ad.length;
        kayit.set(ad, D + 79);
      };

      if (gercekTip === 7) {                          // ÇOKLU DOĞRU / ALAN
        if (varKaynak && !geomYeni) return kayit;     // yalnız tabakası değişti
        return NCZParser._tur7Kaydi(kayit, f, yeniNesne);
      }

      if (gercekTip === 3) {                          // DAİRE: Y/X f64, Z f32, R f64
        if (varKaynak && !geomYeni) return kayit;     // bilinmeyen ek alanlarda da yalnız tabaka yaması
        // 94 bayt: yarıçap D+78. ADLI çeşit (0x16 başlık, D+89 ad): 28 bayt uzun, yarıçap D+106.
        const rOfs = kayit.length === 94 ? 78 : (kayit.length === 122 ? 106 : 0);
        if (!rOfs || f.type !== 'circle') return null;
        const g = f.geometry;
        if (!koy(0, g.cx, g.cy)) return null;
        kotKoy(16, g.cz ?? 0);
        koy(42, g.cx - g.radius, g.cy - g.radius);
        koy(58, g.cx + g.radius, g.cy + g.radius);
        kv.setFloat64(D + rOfs, g.radius, true);
        return kayit;
      }

      if (gercekTip === 1) {                          // NOKTA
        const g = f.geometry || {};
        if (D + 74 > kayit.length) return null;
        // Sembol kutusu (D+42 min, D+58 max) nokta ile birlikte kaydırılır: boyutu korunur
        const eskiN = kv.getFloat64(D, true), eskiE = kv.getFloat64(D + 8, true);
        const dN = g.y - eskiN, dE = g.x - eskiE;
        if (!koy(0, g.x, g.y)) return null;
        if (isFinite(dN) && isFinite(dE)) {
          koy(42, kv.getFloat64(D + 50, true) + dE, kv.getFloat64(D + 42, true) + dN);
          koy(58, kv.getFloat64(D + 66, true) + dE, kv.getFloat64(D + 58, true) + dN);
        } else { koy(42, g.x, g.y); koy(58, g.x, g.y); }
        const z = Number(g.z != null ? g.z : (pr.z ?? 0));
        if (D + 20 <= kayit.length) kotKoy(16, z);
        adYaz();
        return kayit;
      }

      if (gercekTip === 2) {                          // ÇİZGİ
        const p = f.points || (f.geometry && f.geometry.points) || [];
        if (p.length < 2) return null;
        const a = p[0], b = p[p.length - 1];
        if (!koy(0, a.x, a.y)) return null;
        if (!koy(boy - 22, b.x, b.y)) return null;
        kotKoy(16, a.z ?? 0);
        kotKoy(boy - 6, b.z ?? 0);
        // sınır kutusu köşeleri (kayıt içinde 42/58) tutarlı kalsın
        koy(42, Math.min(a.x, b.x), Math.min(a.y, b.y));
        koy(58, Math.max(a.x, b.x), Math.max(a.y, b.y));
        return kayit;
      }

      if (gercekTip === 5) {                          // YAZI
        const g = f.geometry || {};
        if (!koy(0, g.x, g.y)) return null;
        kotKoy(16, g.z ?? pr.z ?? kv.getFloat32(D + 16, true));
        // Boyu 0 olan yazı (Netcad çizmez) 0 kalır; eksik boy 2,5 (bkz. okuyucu)
        const yuk = (f.style && f.style.fontSize === 0) ? 0 : ((f.style && f.style.fontSize) || 2.5);
        // Yükseklik alanı: normal kayıtta D+78, tablo bağlı kayıtta D+106
        let hOfs = 78;
        const v78 = D + 82 <= kayit.length ? kv.getFloat32(D + 78, true) : NaN;
        if (!(isFinite(v78) && v78 > 0.02 && v78 < 10000) && D + 110 <= kayit.length && pr.nczBoyOfs !== 78) hOfs = 106;
        if (D + hOfs + 4 <= kayit.length) kv.setFloat32(D + hOfs, yuk, true);
        // YAZI TİPİ (12.11.2026, bkz. okuyucu / _yaziTipiNo). Eskiden hiç yazılmıyordu, kaynak ya da örnek
        // kaydın indeksi kalıyordu: HaritaCAD'de ARIAL yazılan koordinat özeti Netcad'de F1 açılıyordu.
        {
          const no = NCZParser._yaziTipiNo(f, src, isk, yeniNesne);
          const yi = NCZParser._yaziTipiYeri(D, hOfs, pr.nczYaziOfs);
          if (no != null && yi + 1 < kayit.length) kayit[yi] = no;
        }
        // AÇI: yüksekliğin hemen ardında float32 RADYAN, saat yönünün tersine
        // (Netcad 8.6: 50 grad yazı → 0.7854). Uygulamada derece.
        const aciDerece = Number((f.style && f.style.rotation != null) ? f.style.rotation
          : (g.rotation != null ? g.rotation : (yeniNesne ? 0 : NaN)));
        if (hOfs === 78 && isFinite(aciDerece) && D + 86 <= kayit.length) kv.setFloat32(D + 82, aciDerece * Math.PI / 180, true);
        // KAPLADIĞI KUTU (D+42 min, D+58 max): Netcad "Limit Bul" bunu kullanır.
        // Güncellenmezse örnek kaydın eski konumu kalır, kapsam anlamsızlaşır.
        // Genişlik yaklaşık: karakter × boy × 0.885 (Netcad 8.6'da ölçüldü).
        if (hOfs === 78) {            // tabloya bağlı yazının önü 28 bayt uzun: alan yerleri farklı, dokunulmaz
          const n = [...String(f.text != null ? f.text : (g.text || ''))].length || 1;
          const t = (hOfs === 78 && D + 86 <= kayit.length) ? kv.getFloat32(D + 82, true) : 0;
          const w = n * yuk * 0.885, c = Math.cos(t), s = Math.sin(t);
          const Es = [0, w * c, -yuk * s, w * c - yuk * s].map(v => g.x + v);
          const Ns = [0, w * s, yuk * c, w * s + yuk * c].map(v => g.y + v);
          koy(42, Math.min(...Es), Math.min(...Ns));
          koy(58, Math.max(...Es), Math.max(...Ns));
        }

        // Metin: <uzunluk><dize> D+89'da (28 bayt uzun çeşitte D+117 — okuyucu
        // hangisinden aldığını props.nczYaziOfs ile bildirir). Uzunluk değişirse
        // kayıt yeniden kurulur.
        const yaziOfs = (pr.nczYaziOfs === 117 && D + 118 <= kayit.length) ? 117 : 89;
        const bas = D + yaziOfs;
        if (bas >= kayit.length) return null;
        const eskiN = kayit[bas];
        // TABLO ALANINA BAĞLI YAZI: D+89'daki dize `@TAB…` referansıdır, ekranda
        // görünen metin değildir. Üzerine yazmak bağı koparır — dokunulmaz.
        {
          const by = [];
          let ok2 = true;
          for (let m = 0; m < eskiN && bas + 1 + m < kayit.length; m++) {
            const ch = kayit[bas + 1 + m];
            if (ch < 32 || ch === 127) { ok2 = false; break; }
            by.push(ch);
          }
          if (ok2 && /^@[A-Z]{2,8}\d+$/.test(NCZParser._cp1254(by))) return kayit;
        }
        const yeniAd = NCZParser._cp1254Yaz(String(f.text != null ? f.text : (g.text || '')));
        if (!yeniAd.length) return null;
        if (yeniAd.length > 255) throw new Error('NCZ yazı kaydı en fazla 255 bayt metin taşıyabilir. Dosya yazılmadı.');
        if (yeniAd.length === eskiN) {
          for (let k = 0; k < eskiN; k++) kayit[bas + 1 + k] = yeniAd[k];
          return kayit;
        }
        // uzunluk farklı → yeni kayıt: [0..bas) + <n><dize> + kalan kuyruk
        const kuyruk = kayit.slice(bas + 1 + eskiN);
        const yeni = new Uint8Array(bas + 1 + yeniAd.length + kuyruk.length);
        yeni.set(kayit.slice(0, bas), 0);
        yeni[bas] = yeniAd.length;
        yeni.set(yeniAd, bas + 1);
        yeni.set(kuyruk, bas + 1 + yeniAd.length);
        const yb = yeni.length - 6;                   // boy = toplam - 6
        const yv = new DataView(yeni.buffer);
        // Uzunluk her iki sürümde de u16 (bkz. _scanRecords); eskiden 5.2'de u8 sanılıyordu
        if (yb + 1 > 0xffff) return null;
        yv.setUint16(1, yb + 1, true);
        return yeni;
      }

      // Diğer türler (eğri 9, üçgen 12…): geometrisi değişmişse ön
      // denetim yazmayı zaten durdurur. Buraya ulaşan kayıt yalnız TABAKASI
      // değişmiş kayıttır: tabaka baytları yukarıda yamandı, gövde aynen kalır.
      return varKaynak ? kayit : null;
    }

    /**
     * Yeni nesne için aynı türden örnek kaydın KOPYASI: önce kaynak dosyanın
     * kendi kaydı (sürüm/alan düzeni aynı olsun), yoksa Netcad 8.6 yerleşik örneği.
     * Tür 7 için yalnız 113 baytlık ön-ek döner.
     */
    static _ornekKayit(src, isk, tip) {
      if (tip === 7) {
        const p = isk.prototip7;
        if (p && p.bas + 113 <= src.length) return src.slice(p.bas, p.bas + 113);
        const y = NCZParser._yerlesikOrnek(7);
        if (isk.eskiBicim) { y[5] = 0; y[6] = 7; y[8 + 27] = 0; }    // 5.2 başlığı: <15><u16>00 00 00 <T><L>
        return y;
      }
      const p = isk.prototip && isk.prototip[tip];
      if (p && p.bas + 6 + p.boy <= src.length) return src.slice(p.bas, p.bas + 6 + p.boy);
      return isk.eskiBicim ? null : NCZParser._yerlesikOrnek(tip);
    }

    /**
     * TÜR 7 KAYDI (çoklu doğru / alan) — Netcad 8.6 ile kanıtlanan düzen:
     *   başlık 8 bayt (u16@1 = boy+1), gövde:
     *   D+27 tabaka kopyası (8.5+) · D+42 kutu (Kuzey min, Doğu min, Kuzey max, Doğu max)
     *   D+78 ad (uzunluk + 10 bayt) · D+93 bayraklar (bit0 = Kapalı)
     *   D+105'ten itibaren köşe başına 24 bayt: Kuzey f64, Doğu f64, Z f64.
     *   Kapalı alanda ilk köşe sonda tekrar yazılır. Köşe sayısı ayrıca saklanmaz.
     * onEk: 113 baytlık başlık + gövde önü (kaydın kendisi ya da örnek).
     */
    static _tur7Kaydi(onEk, f, yeniNesne) {
      const pr = f.properties || {};
      const P = (f.points || (f.geometry && f.geometry.points) || []).filter(p => p && isFinite(p.x) && isFinite(p.y));
      const kapali = f.type === 'polygon';
      if (kapali && P.length) {
        const a = P[0], b = P[P.length - 1];
        if (!(a.x === b.x && a.y === b.y)) P.push(a);
      }
      if (P.length < 2 || P.length > NCZParser.TUR7_EN_COK_KOSE + 1) return null;
      // Köşe başlangıcı: normal 105; kaynak kayıt 28 bayt uzun ADLI çeşitse 133
      // (ad D+89/D+106, bayraklar D+121) — ön-ek o uzunlukta korunur.
      const KO = (!yeniNesne && pr.nczTur7Ofs === 133 && onEk.length >= 8 + 133) ? 133 : 105;
      const boy = 2 + KO + P.length * 24;
      if (boy + 1 > 0xffff) return null;
      const r = new Uint8Array(6 + boy);
      r.set(onEk.subarray(0, 8 + KO), 0);
      const v = new DataView(r.buffer);
      v.setUint16(1, boy + 1, true);
      let y0 = Infinity, x0 = Infinity, y1 = -Infinity, x1 = -Infinity;
      P.forEach((p, i) => {
        const o = 8 + KO + i * 24;
        v.setFloat64(o, p.y, true);
        v.setFloat64(o + 8, p.x, true);
        v.setFloat64(o + 16, isFinite(p.z) ? p.z : 0, true);
        if (p.y < y0) y0 = p.y; if (p.y > y1) y1 = p.y;
        if (p.x < x0) x0 = p.x; if (p.x > x1) x1 = p.x;
      });
      v.setFloat64(8 + 42, y0, true); v.setFloat64(8 + 50, x0, true);
      v.setFloat64(8 + 58, y1, true); v.setFloat64(8 + 66, x1, true);
      r[8 + KO - 12] = (r[8 + KO - 12] & 0xfe) | (kapali ? 1 : 0);
      if (yeniNesne) {
        const ad = NCZParser._cp1254Yaz(String(pr.name != null ? pr.name : (pr.ad != null ? pr.ad : ''))).slice(0, 10);
        r.fill(0, 8 + 78, 8 + 89);
        r[8 + 78] = ad.length;
        r.set(ad, 8 + 79);
      }
      return r;
    }

    /** Uygulama rengi (#rrggbb) → en yakın Netcad palet numarası (tabaka tablosu için). */
    static _paletNo(renk) {
      const m = /^#?([0-9a-f]{6})$/i.exec(String(renk || '').trim());
      if (!m) return 1;
      const r = parseInt(m[1].slice(0, 2), 16), g = parseInt(m[1].slice(2, 4), 16), b = parseInt(m[1].slice(4, 6), 16);
      // Paletin TAMAMINDA en yakın renk aranır (25.09.2026: 256 giriş gömüldü)
      const P = NCZParser.NETCAD_PALET;
      let en = 1, enUzak = Infinity;
      for (let no = 0; no < P.length; no++) {
        const h = P[no];
        const R = parseInt(h.slice(1, 3), 16), G = parseInt(h.slice(3, 5), 16), B = parseInt(h.slice(5, 7), 16);
        const d = (R - r) ** 2 + (G - g) ** 2 + (B - b) ** 2;
        if (d < enUzak) { enUzak = d; en = no; }
      }
      return en;
    }

    /** Nesnenin değerleri kaynak kayıttakiyle aynı mı? */
    static _kayitAyniMi(f, src, sv, bas, boy, tip, li, isk) {
      if (src[bas + 7] !== li) return false;
      const D = bas + 8;
      /* ÇİZGİ TİPİ değiştiyse kayıt DEĞİŞMİŞTİR. Eskiden karşılaştırılmadığı için
         yalnız çizgi tipi değiştirilen bir hat "değişmemiş" sayılıp eski baytlarıyla
         yazılıyordu — kanalizasyon çizgisi kaydedip açınca düz geliyordu (29.09.2026).
         Ad dosyanın tablosunda yoksa yazılamaz, o yüzden "aynı" sayılır (bayta dokunma). */
      if (NCZParser.HAT_ALAN_TURLERI.includes(tip) && isk) {
        const { tablo, indeks } = NCZParser._hatTablosu(src, isk);
        if (indeks.size) {
          const istenen = NCZParser._hatAdi(f);
          const no = NCZParser._hatIndeksi(istenen, indeks);
          if (no != null) {
            const kayitta = NCZParser._kayittakiHatAdi(src, D, tablo);
            const hedef = no ? (tablo[no] && tablo[no].ad || '').toUpperCase() : '';
            if ((hedef === 'DUZ' ? '' : hedef) !== kayitta) return false;
          }
        }
      }
      const yak = (a, b) => a === b;
      const oku = (o) => ({ y: sv.getFloat64(D + o, true), x: sv.getFloat64(D + o + 8, true) });
      // KOT KARŞILAŞTIRMASI: okuyucu aralık dışı (|z| ≥ 1e5) ya da geçersiz kotu
      // 0 sayar. Bunu "kot 0 olarak değişti" kabul edip geri yazmak, dokunulmamış
      // kaydın baytlarını bozuyordu (25.09.2026: 250 dosyanın 6'sında 3'er bayt).
      // Böyle bir kotta karşılaştırma yapılmaz; kayıt olduğu gibi korunur.
      const zAyni = (o, deger) => {
        const ham = sv.getFloat32(o, true);
        if (!Number.isFinite(ham) || Math.abs(ham) >= 1e5) return true;
        return (deger ?? 0) === ham;
      };
      if (tip === 3) {
        const g = f.geometry || {};
        const rOfs = f.properties && f.properties.nczDaireOfs === 106 ? 106 : 78;
        return f.type === 'circle' && boy >= 88 && g.cx === sv.getFloat64(D + 8, true)
          && g.cy === sv.getFloat64(D, true) && (g.cz ?? 0) === sv.getFloat32(D + 16, true)
          && g.radius === sv.getFloat64(D + rOfs, true);
      }
      if (tip === 1) {
        // Okuyucunun gerçekten kullandığı alanı karşılaştır. Sembol kutusuna
        // taşınan nokta veya yalnız kot düzenlemesi de değişikliktir.
        const g = f.geometry || {};
        const p = oku(f.properties?.nczPointOffset === 42 ? 42 : 0);
        if (!(yak(p.x, g.x) && yak(p.y, g.y) && zAyni(D + 16, g.z ?? f.properties?.z ?? 0))) return false;
        // AD da karşılaştırılmalı: yalnız adı değiştirilmiş nokta eskiden
        // "değişmemiş" sayılıp eski baytlarıyla yazılıyordu (29.09.2026).
        // Alan çözülemiyorsa dokunulmaz, o yüzden "aynı" sayılır.
        const adA = NCZParser._noktaAdi(src, D, NCZParser._adBloklari(src).get(bas));
        if (adA.durum === 'okunamaz') return true;
        return adA.ad === NCZParser._featureAdi(f);
      }
      if (tip === 4) {
        // YAY: merkez, yarıçap ve iki açı okunur.
        const g = f.geometry || {}, e = (f.properties && f.properties.nczEk) || 0;   // adlı çeşit +28
        return f.type === 'arc' && g.cx === sv.getFloat64(D + 8, true) && g.cy === sv.getFloat64(D, true)
          && g.radius === sv.getFloat64(D + 78 + e, true)
          && g.startAngle === sv.getFloat64(D + 96 + e, true) && g.endAngle === sv.getFloat64(D + 104 + e, true);
      }
      if (tip === 6) {
        // SEMBOL: yalnız yerleştirme noktası okunur; kutu/boyut dokunulmaz.
        const g = f.geometry || {}, p = oku(0);
        return f.type === 'point' && yak(p.x, g.x) && yak(p.y, g.y);
      }
      if (tip === 2) {
        const p = f.points || f.geometry?.points || [];
        if (p.length !== 2) return false;
        const a = oku(0), b = oku(boy - 22);
        return yak(a.x, p[0].x) && yak(a.y, p[0].y) && yak(b.x, p[1].x) && yak(b.y, p[1].y)
          && zAyni(D + 16, p[0].z) && zAyni(D + boy - 6, p[1].z);
      }
      if (tip === 5) {
        const g = f.geometry || {}, p = oku(0);
        if (!(yak(p.x, g.x) && yak(p.y, g.y))) return false;
        if (!zAyni(D + 16, g.z ?? f.properties?.z ?? sv.getFloat32(D + 16, true))) return false;
        // Dize D+89'da; 28 bayt uzun çeşitte D+117'de (okuyucu nczYaziOfs ile bildirir)
        const yOfs = (f.properties?.nczYaziOfs === 117 && D + 118 <= src.length) ? 117 : 89;
        const n = src[D + yOfs];
        if (!(n >= 1 && D + yOfs + 1 + n <= src.length)) return false;
        const by = [];
        for (let k = 0; k < n; k++) by.push(src[D + yOfs + 1 + k]);
        const s0 = NCZParser._cp1254(by);
        const s1 = String(f.text != null ? f.text : (g.text || ''));
        let hOfs = null;
        for (const o of [78, 106]) {
          if (D + o + 4 > bas + 6 + boy) continue;
          const v = sv.getFloat32(D + o, true);
          if (Number.isFinite(v) && v > 0.02 && v < 10000) { hOfs = o; break; }
        }
        // Okuyucunun verdiği boy: alan bulunamadıysa 2,5 — D+78 tam 0 ise 0 (boyu 0 yazı, çizilmez)
        const kayitBoyu = hOfs != null ? sv.getFloat32(D + hOfs, true)
          : (D + 82 <= bas + 6 + boy && sv.getUint32(D + 78, true) === 0 ? 0 : 2.5);
        if (f.style?.fontSize != null && Math.fround(f.style.fontSize) !== kayitBoyu) return false;
        // Yazı tipi (okuyucu tablodan adını verir): değiştiyse kayıt yeniden üretilir
        if (f.style?.fontFamily) {
          const T = NCZParser._yaziTipiTablosu(src, isk), yi = NCZParser._yaziTipiYeri(D, hOfs, yOfs);
          if (T && yi < bas + 6 + boy) {
            const kayitAd = src[yi] < T.adlar.length ? NCZParser._yaziTipiAdi(T.adlar[src[yi]]) : '';
            if (kayitAd !== NCZParser._yaziTipiAdi(f.style.fontFamily)) return false;
          }
        }
        const rotation = f.style?.rotation ?? g.rotation;
        if (hOfs === 78 && !/^@[A-Z]{2,8}\d+$/.test(s0) && rotation != null
            && Math.fround(rotation * Math.PI / 180) !== sv.getFloat32(D + 82, true)) return false;
        return s0 === s1 || /^@[A-Z]{2,8}\d+$/.test(s0);   // tablo bağlı yazıyı olduğu gibi bırak
      }
      return true;   // diğer türler: geometrisi düzenlenmiyorsa aynen korunur
    }

    /** CP1254 kodlayıcı (yalnız yazarken gerekir). */
    static _cp1254Yaz(str) {
      const TERS = NCZParser._cp1254TersTablo();
      const out = [];
      for (const ch of String(str)) {
        const c = ch.codePointAt(0);
        if (c < 128) { out.push(c); continue; }
        const b = TERS[ch];
        out.push(b === undefined ? 63 : b);            // '?' 
      }
      return Uint8Array.from(out);
    }

    static _cp1254TersTablo() {
      if (NCZParser.__cp1254ters) return NCZParser.__cp1254ters;
      const t = {};
      for (let b = 128; b < 256; b++) {
        const s = NCZParser._cp1254(Uint8Array.from([b]));
        if (s && s.length === 1 && t[s] === undefined) t[s] = b;
      }
      NCZParser.__cp1254ters = t;
      return t;
    }

    static _scanRecords(view, u8, totalBytes, layerCount) {
      if (layerCount < 1) return [];
      // Başlık: <0x15|0x16> <u16 boy+1> 00 00 <T> <T> <tabaka>   (8 bayt)
      // Boy u16'dır: kısa kayıtlarda üst bayt 0 olduğu için üç sıfır görünür,
      // uzun kayıtlarda (polyline, 8.436 bayta kadar) görünmez — eskiden
      // "üç sıfır" arandığı için TÜM polyline kayıtları kaçıyordu ve
      // tabakaları tahminle atanıyordu.
      // İKİ BAŞLIK BİÇİMİ — ikisi de 8 bayt, ikisinde de gövde H+8'de başlar
      // ve bir sonraki kayıt H+6+boy'dadır:
      //
      //   NetCAD 8.5+ :  <0x15|0x16> <u16 boy+1>   00 00      <T> <T> <L>
      //   NetCAD 5.2  :  <0x15>      <u8  boy+1>   00 00 00 00    <T> <L>
      //
      // Tek fark: eski sürümde uzunluk tek bayt ve tür bir kez yazılır.
      // (Eski biçim gözden kaçtığı için 380 dosyanın 373'ü kayıt dizinini hiç
      // kullanamıyor, tahmine dayalı taramaya düşüyordu.)
      const coz = (H) => {
        if (H < 0 || H + 8 > totalBytes) return null;
        if (u8[H] !== 0x15 && u8[H] !== 0x16) return null;
        if (u8[H + 3] !== 0 || u8[H + 4] !== 0) return null;
        if (u8[H + 7] >= layerCount) return null;
        // 8.5+
        if (u8[H + 5] === u8[H + 6] && u8[H + 5] >= 1 && u8[H + 5] <= 40) {
          const boy = view.getUint16(H + 1, true) - 1;
          if (boy >= 8 && H + 6 + boy <= totalBytes)
            return { D: H + 8, tip: u8[H + 5], tabaka: u8[H + 7], boy: boy, bas: H };
        }
        // 5.2 düzeni: <0x15> <boy+1> 00 00 00 <T> <L>
        // UZUNLUK u16'dır: 255 bayttan uzun kayıtlarda H+2 sıfır DEĞİLDİR.
        // Eskiden H+2 === 0 aranıyordu; ACIÖZ_ITRF_02072010.NCZ'de uzun parsel
        // alanlarının (tür 7, 805 kayıt) başlığı tanınmıyor, içindeki köşe
        // zinciri tabakasız kalıp "0"a düşüyordu (Netcad'de PARSEL_ALN).
        if (u8[H + 5] === 0 && u8[H + 6] >= 1 && u8[H + 6] <= 40) {
          const boy = view.getUint16(H + 1, true) - 1;
          if (boy >= 8 && H + 6 + boy <= totalBytes)
            return { D: H + 8, tip: u8[H + 6], tabaka: u8[H + 7], boy: boy, bas: H };
        }
        return null;
      };
      const gecerli = (H) => coz(H) !== null;

      // Tarama VERİ BÖLÜMÜNDEN başlar (u32@41). Ön bölümdeki şablon/ayar
      // baytları tesadüfen geçerli bir başlığa benzeyip yürüyüşü dosyanın
      // yanlış yerinden başlatabiliyordu.
      const veriBas = totalBytes > 45 ? view.getUint32(41, true) : 0;
      // Prefer declared section boundaries. Byte scanning can mistake a group's
      // name/attributes for an entity header; section payloads are not drawings.
      if (veriBas >= 49 && veriBas < totalBytes) {
        const anchored = [];
        let q = veriBas;
        while (q + 5 <= totalBytes) {
          const kind = u8[q], size = view.getUint32(q + 1, true) + 5;
          if (!kind || size > totalBytes - q) break;
          if (kind === 0x15 || kind === 0x16) {
            const k = coz(q);
            if (!k || 6 + k.boy !== size) break;
            anchored.push(k);
          }
          q += size;
        }
        if (q === totalBytes) return anchored;
      }
      let H = (veriBas > 0 && veriBas < totalBytes) ? veriBas : 0;
      while (H < totalBytes && !gecerli(H)) H++;
      if (H >= totalBytes) return [];

      const out = [];
      let kilit = totalBytes * 2;                 // sonsuz döngü emniyeti
      while (H < totalBytes - 8 && kilit-- > 0) {
        if (!gecerli(H)) {                        // zincir koptu → yeniden yakala
          let j = H + 1;
          while (j < totalBytes && !gecerli(j)) j++;
          if (j >= totalBytes) break;
          H = j;
          continue;
        }
        const k = coz(H);
        // boy = uzunluk alanı − 1: alan ofsetleri (ör. tür 2'nin ikinci ucu
        // D+boy-22) BU ölçüye göre kalibre edildi. Kayıt [H, H+6+boy) aralığındadır.
        out.push(k);
        H = H + 6 + k.boy;
      }
      return out;
    }

    /** Text recovery: validate the containing record, then read its coordinates,
     * height, angle and CP1254 string. Flags are variable; they are not delimiters. */
    static _scanTexts(view, u8, totalBytes) {
      // Kabul penceresi dosyanın KENDİ sınırlarından (başlık @49..80) alınır;
      // böylece hem UTM hem yerel koordinatlı çizimler çalışır.
      let yMin = 3800000, yMax = 4900000, xMin = 150000, xMax = 900000;
      if (totalBytes > 88) {
        const a = view.getFloat64(49, true), b = view.getFloat64(57, true);
        const c = view.getFloat64(65, true), d = view.getFloat64(73, true);
        if ([a, b, c, d].every(v => isFinite(v)) && c > a && d > b) {
          const py = Math.max(1, (c - a) * 0.05), px = Math.max(1, (d - b) * 0.05);
          yMin = a - py; yMax = c + py; xMin = b - px; xMax = d + px;
        }
      }
      const inY = v => v >= yMin && v <= yMax;
      const inX = v => v >= xMin && v <= xMax;
      // @TAB…/@TAR… — NetCAD'in iç tablo/tarama referansları, çizimde görünmez.
      // Elenmezse 78201412'de 1.495 sahte "yazı" üretiyorlar.
      const icRef = /^@[A-Z]{2,8}\d+$/;

      const out = [];
      for (let t = 200; t < totalBytes; t++) {
        // t-3 is a text flag (e.g. 4), not a constant delimiter.
        if (u8[t - 2] !== 0) continue;
        const len = u8[t - 1];
        if (len < 1 || t + len > totalBytes) continue;

        const bytes = [];
        let ok = true;
        for (let k = 0; k < len; k++) {
          const c = u8[t + k];
          if (c < 32 || c === 127) { ok = false; break; }
          bytes.push(c);
        }
        if (!ok) continue;
        const text = NCZParser._cp1254(bytes);
        if (!text.trim()) continue;
        if (icRef.test(text)) { t += len - 1; continue; }

        let x = null, y = null, coordinateOffset, recordStart, recordEnd;
        for (const delta of [90, 118]) {
          const D = t - delta, H = D - 8;
          if (H < 0 || ![0x15, 0x16].includes(u8[H]) ||
              ![0, 5].includes(u8[H + 5]) || u8[H + 6] !== 5) continue;
          const end = H + 5 + view.getUint32(H + 1, true);
          if (end < t + len || end > totalBytes) continue;
          const yv = view.getFloat64(D, true), xv = view.getFloat64(D + 8, true);
          if (inY(yv) && inX(xv)) {
            y = yv; x = xv; coordinateOffset = D; recordStart = H; recordEnd = end;
            break;
          }
        }
        if (x === null) continue;                            // konumu yoksa yazı da yok

        let h = 0;
        if (t >= 12) {
          const v = view.getFloat32(t - 12, true);
          if (isFinite(v) && v > 0.02 && v < 1000) h = v;
        }
        if (!h) h = 2.5;

        const zv = view.getFloat32(coordinateOffset + 16, true);
        const angle = view.getFloat32(t - 8, true);
        out.push({ offset: t, coordinateOffset, recordStart, recordEnd, x, y,
          z: Number.isFinite(zv) ? zv : 0, text, height: h,
          rotation: Number.isFinite(angle) ? angle * 180 / Math.PI : 0 });
        t += len - 1;                                        // aynı metni tekrar tarama
      }
      return out;
    }

    /**
     * Nesne akışındaki TABAKA İŞARETÇİLERİNİ bulur.
     *
     * Netcad, objeleri tabaka bloklarına dizer ve blok içinde "geçerli
     * tabaka"yı şu 8 baytlık başlıkla bildirir:
     *
     *     ?? ??  00 00 00  YY YY  LL
     *     ^^     ^^^^^^^^  ^^^^^  ^^
     *     |      üç sıfır  eşit   tabaka indeksi (tabaka tablosundaki sıra)
     *     0x10-0x20
     *
     * Bu desen, aynı projenin .ncz + .dxf çiftiyle doğrulandı:
     * 738 objenin 738'i doğru tabakaya yerleşti.
     */
    static _findLayerMarkers(u8, layerCount) {
      const out = [];
      if (layerCount < 1) return out;

      for (let o = 8; o < u8.length; o++) {
        if (u8[o - 6] !== 0 || u8[o - 5] !== 0 || u8[o - 4] !== 0) continue;
        const y1 = u8[o - 3], y2 = u8[o - 2];
        if (y1 === 0 || y1 !== y2) continue;          // eşit ve sıfırdan farklı çift
        const idx = u8[o - 1];
        if (idx >= layerCount) continue;              // geçerli tabaka indeksi
        const head = u8[o - 8];
        if (head < 0x10 || head > 0x20) continue;     // kayıt başlığı aralığı
        out.push({ at: o, layerIndex: idx });
      }
      return out;
    }

    /**
     * CAD metin dosyasını (DXF) doğru kod sayfasıyla çözer.
     *
     * Netcad'in ürettiği DXF başlığında `$DWGCODEPAGE / ANSI_1254` yazar ve
     * gövde UTF-8 DEĞİL, Windows-1254'tür. UTF-8 varsayılırsa "ÖMERBEY DERESİ"
     * → "?MERBEY DERES?" olur. Kod sayfası başlıktan okunur.
     *
     * @param {Buffer|Uint8Array|ArrayBuffer} data
     * @returns {string}
     */
    static decodeCadText(data) {
      const u8 = (data instanceof Uint8Array) ? data : new Uint8Array(NCZParser._toArrayBuffer(data));

      // UTF-8 BOM varsa tartışma yok
      if (u8[0] === 0xEF && u8[1] === 0xBB && u8[2] === 0xBF) {
        return NCZParser._utf8(u8.subarray(3));
      }

      // Başlıktaki $DWGCODEPAGE değerini bul (ilk 8 KB yeterli)
      let head = '';
      const scan = Math.min(u8.length, 8192);
      for (let i = 0; i < scan; i++) head += String.fromCharCode(u8[i]);
      const m = /\$DWGCODEPAGE\s*[\r\n]+\s*3\s*[\r\n]+([^\r\n]+)/i.exec(head);
      const cp = m ? m[1].trim().toUpperCase() : '';

      // UTF-8 diyorsa ya da hiç 0x80+ bayt yoksa doğrudan UTF-8
      if (cp === 'UTF8' || cp === 'UTF-8') return NCZParser._utf8(u8);
      let high = false;
      for (let i = 0; i < u8.length; i++) { if (u8[i] >= 0x80) { high = true; break; } }
      if (!high) return NCZParser._utf8(u8);

      // ANSI_1254 (Türkçe) — Netcad'in varsayılanı
      if (cp === 'ANSI_1254' || cp === '') {
        // Kod sayfası yazmıyorsa: geçerli UTF-8 ise UTF-8, değilse CP1254
        if (cp === '' && NCZParser._isValidUtf8(u8)) return NCZParser._utf8(u8);
        return NCZParser._cp1254(u8);
      }

      // Diğer ANSI kod sayfaları için tarayıcı/Node çözücüsünü dene
      const label = cp.replace(/^ANSI_/, 'windows-');
      try {
        if (typeof TextDecoder !== 'undefined') return new TextDecoder(label).decode(u8);
      } catch (e) { /* bilinmeyen kod sayfası → CP1254'e düş */ }
      return NCZParser._cp1254(u8);
    }

    /**
     * Metni Netcad/AutoCAD'in beklediği ANSI (CP1254) baytlarına çevirir.
     * Kod sayfasında karşılığı olmayan karakterler DXF'in kendi
     * `\U+XXXX` kaçışıyla yazılır — AutoCAD ve Netcad bunu çözer.
     * @returns {Uint8Array}
     */
    static encodeAnsi(text) {
      const TO = {};
      const HIGH = {
        0x80: '€', 0x82: '‚', 0x83: 'ƒ', 0x84: '„', 0x85: '…', 0x86: '†', 0x87: '‡',
        0x88: 'ˆ', 0x89: '‰', 0x8A: 'Š', 0x8B: '‹', 0x8C: 'Œ', 0x91: '‘', 0x92: '’',
        0x93: '“', 0x94: '”', 0x95: '•', 0x96: '–', 0x97: '—', 0x98: '˜', 0x99: '™',
        0x9A: 'š', 0x9B: '›', 0x9C: 'œ', 0x9F: 'Ÿ', 0xD0: 'Ğ', 0xDD: 'İ', 0xDE: 'Ş',
        0xF0: 'ğ', 0xFD: 'ı', 0xFE: 'ş', 0xC7: 'Ç', 0xE7: 'ç', 0xD6: 'Ö', 0xF6: 'ö',
        0xDC: 'Ü', 0xFC: 'ü'
      };
      for (const b in HIGH) TO[HIGH[b]] = Number(b);

      const out = [];
      for (const ch of String(text)) {
        const cp = ch.codePointAt(0);
        if (cp < 0x80) { out.push(cp); continue; }
        if (TO[ch] !== undefined) { out.push(TO[ch]); continue; }
        // CP1254'te doğrudan karşılığı olan Latin-1 aralığı
        if (cp <= 0xFF && !(cp >= 0x80 && cp <= 0x9F)) { out.push(cp); continue; }
        // Kalanlar: DXF unicode kaçışı
        const esc = '\\U+' + cp.toString(16).toUpperCase().padStart(4, '0');
        for (let i = 0; i < esc.length; i++) out.push(esc.charCodeAt(i));
      }
      return new Uint8Array(out);
    }

    static _utf8(u8) {
      if (typeof TextDecoder !== 'undefined') return new TextDecoder('utf-8').decode(u8);
      return Buffer.from(u8).toString('utf-8');
    }

    /** Bayt dizisi geçerli UTF-8 mi (kod sayfası belirtilmemişse karar için) */
    static _isValidUtf8(u8) {
      let i = 0;
      while (i < u8.length) {
        const c = u8[i];
        if (c < 0x80) { i++; continue; }
        let n;
        if ((c & 0xE0) === 0xC0) n = 1;
        else if ((c & 0xF0) === 0xE0) n = 2;
        else if ((c & 0xF8) === 0xF0) n = 3;
        else return false;
        if (i + n >= u8.length) return false;
        for (let k = 1; k <= n; k++) {
          if ((u8[i + k] & 0xC0) !== 0x80) return false;
        }
        i += n + 1;
      }
      return true;
    }

    // Netcad ANSI (CP1254) → Unicode; Türkçe harfler doğru okunsun
    static _cp1254(bytes) {
      const HIGH = {
        0x80: '€', 0x82: '‚', 0x83: 'ƒ', 0x84: '„', 0x85: '…', 0x86: '†', 0x87: '‡',
        0x88: 'ˆ', 0x89: '‰', 0x8A: 'Š', 0x8B: '‹', 0x8C: 'Œ', 0x91: '‘', 0x92: '’',
        0x93: '“', 0x94: '”', 0x95: '•', 0x96: '–', 0x97: '—', 0x98: '˜', 0x99: '™',
        0x9A: 'š', 0x9B: '›', 0x9C: 'œ', 0x9F: 'Ÿ', 0xD0: 'Ğ', 0xDD: 'İ', 0xDE: 'Ş',
        0xF0: 'ğ', 0xFD: 'ı', 0xFE: 'ş', 0xC7: 'Ç', 0xE7: 'ç', 0xD6: 'Ö', 0xF6: 'ö',
        0xDC: 'Ü', 0xFC: 'ü'
      };
      let s = '';
      for (const b of bytes) s += (b < 0x80) ? String.fromCharCode(b) : (HIGH[b] || String.fromCharCode(b));
      return s;
    }

    // Ad olabilecek bir metin mi (tabaka / nesne adı)
    static _isName(s) {
      return s.length > 0 && /^[A-Za-z0-9ÇĞİÖŞÜçğıöşü@_.\-/+()# ]+$/.test(s) && /[A-Za-z0-9]/.test(s);
    }

    /**
     * Tabaka tablosunu okur.
     *
     * Gerçek dosyalarda tabaka kayıtları **tam 29 bayt aralıklı** bir dizidir
     * ve kayıt gövdesi `<uzunluk> <ad>` ile başlar. Kayıtların çoğu `12 00`
     * imzası taşır, ama dizinin İLK kaydı taşımaz — bu yüzden yalnızca imza
     * aranırsa baştaki tabakalar (ör. "0", "GÜZ", "3", "NOKTA") kaçar.
     *
     * Bu nedenle: imzayla bir çıpa bulunur, sonra 29 baytlık adımlarla
     * dizinin başına ve sonuna kadar yürünür.
     */
    static _readLayerTable(u8) {
      // 1) KESİN YOL — BAŞLIKTAKİ İŞARETÇİ.
      // Tabaka tablosunun yeri başlıkta yazılıdır: u32@13 = tablo başı,
      // u32@29 = tablo sonu. Her iki NetCAD sürümünde de doğrulandı
      // (8.5: 78201412 → 19 tabaka, 2022 YENİCE → 32; 5.2: KADASTRO
      // DURUMU → 14, VAZIYET PLANI → 20 — hepsi NetCAD ekranıyla birebir).
      //
      // Bu ŞART: dosyanın herhangi bir yerinde "en uzun dizi" aramak,
      // NetCAD'in ŞABLON tablosunu (DUZ, TARLA, ÇİT-1, TOPRAKYOL…) buluyordu.
      // Şablon her çizimde gömülü durur ama çizimin GERÇEK tabakaları değildir.
      const hdr = NCZParser._layerTableFromHeader(u8);
      if (hdr) return hdr;
      // 2) Yedek: başlık işaretçisi bozuksa eski sezgisel tarama
      return NCZParser._readLayerTableHeuristic(u8);
    }

    /**
     * GÖMÜLÜ ÇİZGİ TİPİ (HAT TİPİ) TABLOSU — 23.09.2026'da çözüldü.
     *
     * Her Netcad çizimi, şablonundaki çizgi tiplerini dosyaya gömer. Kayıtlar
     * 219 bayt aralıklı bir dizidir; dizinin başı "DUZ" kaydıdır:
     *
     *     B+5   ad uzunluğu      B+6   ad (CP1254)
     *     B+27  desen dizisi     (float32, 4 bayt aralıklı, sıfırla biter)
     *
     * Desen değerleri ÇİZİM BİRİMİ (metre):
     *     pozitif  → o boyda çizgi        negatif → o boyda boşluk
     *     ≥ 1000   → sembol kodu (sembol kütüphanesinden işaret basılır)
     *
     * Ölçülen örnekler (TIR_KANALİZASYON.NCZ):
     *     DUZ        [500]                              (kesiksiz)
     *     TARLA      [0.2, -0.75]
     *     TOPRAKYOL  [2, -1]
     *     KANALIZAS  [5, -0.5, 1132, -1, 5, -1]         → 12,5 m'de bir ok
     *     BORUUST    [10, 1141, 10]
     * KANALIZAS'ın toplam boyu (12,5 m) Netcad ekranındaki desenle örtüşüyor.
     *
     * NOT: hangi tabakanın/nesnenin hangi tipi kullandığı NCZ'de BULUNAMADI
     * (nesne kayıtları ve tabaka tablosu bayt bayt karşılaştırıldı; tabloya
     * gönderme yok). Bu yüzden tip, kullanıcı tarafından atanır.
     */
    /**
     * Dosyanın kullandığı SEMBOL KÜTÜPHANELERİ (.NCS), dosyadaki sırayla.
     * Tabaka tablosundan hemen sonra yazı tipleri (.NCF) ve sembol kütüphaneleri
     * (.NCS) <uzunluk><ad> olarak dizilir; sembol kaydındaki kütüphane sırası
     * YALNIZ .NCS'ler arasındaki sıradır (25.09.2026: 12 dosyada doğrulandı —
     * değer 0/1/2, yazı tipleri sayılmıyor).
     */
    static sembolKutuphaneleri(inputData) {
      const u8 = inputData instanceof Uint8Array ? inputData : new Uint8Array(inputData);
      if (u8.length < 64) return [];
      const son = (u8[29] | (u8[30] << 8) | (u8[31] << 16) | (u8[32] << 24)) >>> 0;
      if (!(son > 0 && son < u8.length)) return [];
      const out = [];
      for (let o = son; o < Math.min(u8.length, son + 6000); o++) {
        const n = u8[o];
        if (n < 5 || n > 40) continue;
        let s = '', ok = true;
        for (let k = 0; k < n; k++) {
          const c = u8[o + 1 + k];
          if (c < 32 || c > 126) { ok = false; break; }
          s += String.fromCharCode(c);
        }
        if (ok && /\.NCS$/i.test(s)) { out.push(s.toUpperCase()); o += n; }
      }
      return out;
    }

    static hatTipleri(inputData) {
      const u8 = inputData instanceof Uint8Array ? inputData : new Uint8Array(inputData);
      const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
      const ADIM = 219;
      // Dizinin başı: <03>"DUZ"
      let bas = -1;
      for (let i = 0; i + 4 < u8.length; i++) {
        if (u8[i] === 3 && u8[i + 1] === 0x44 && u8[i + 2] === 0x55 && u8[i + 3] === 0x5A) { bas = i - 5; break; }
      }
      if (bas < 0) return [];
      const out = [];
      for (let i = 0; i < 2000; i++) {
        const B = bas + i * ADIM;
        if (B + ADIM > u8.length) break;
        const len = u8[B + 5];
        if (len < 1 || len > 20) break;
        const bytes = [];
        let bozuk = false;
        for (let k = 0; k < len; k++) {
          const c = u8[B + 6 + k];
          if (c < 32 || c === 127) { bozuk = true; break; }
          bytes.push(c);
        }
        if (bozuk) break;
        const ad = NCZParser._cp1254(bytes).trim();
        if (!ad) break;
        const desen = [];
        for (let k = 0; k < 40; k++) {
          const o = B + 27 + k * 4;
          if (o + 4 > u8.length) break;
          const v = dv.getFloat32(o, true);
          if (!isFinite(v) || v === 0) break;
          if (Math.abs(v) > 1e6) break;
          desen.push(+v.toFixed(4));
        }
        const h = { ad, desen, ofset: B };
        // UÇ SEMBOLLERİ (04.11.2026 — PLANKADASTROLU.NCZ'nin kanalizasyon hatları, Netcad'in
        // LTYPES\NETPLOT.ncpml tanımlarıyla doğrulandı: KOPRU1 1185/1186 ↔ 185 StartCap /
        // 186 EndCap, PARSELHAT 1211/1000 ↔ 211 StartCap, YENIHAT 5212/1254 ↔ uçlarda 1,25 m
        // daire + bitişte ok, PaddingEnd 4,65):
        //   +103 f32  SON BOŞLUK (m): çizgi bitişten bu kadar önce kesilir (okun tabanı)
        //   +107 u16  BAŞLANGIÇ UCU sembolü   +109 u16  BİTİŞ UCU sembolü
        //   kod = boy × 1000 + glif (F2.NCS; 1000 / 0 = yok). Başlangıç boşluğu desenin baştaki
        //   eksi değeridir (YENIHAT −1,25: hat düğüm dairesinin kenarından başlar).
        // Bazı tiplerde bu baytlar başka bir şey taşıyor (97, 25088, 64408…): yalnız 1000–9999
        // aralığındaki, glifi 1–255 olan kodlar kabul edilir.
        const ucKod = (o) => {
          const c = dv.getUint16(B + o, true);
          return c >= 1000 && c <= 9999 && c % 1000 >= 1 && c % 1000 <= 255 ? c : 0;
        };
        const basUc = ucKod(107), sonUc = ucKod(109);
        if (basUc || sonUc) {
          const sb = dv.getFloat32(B + 103, true);
          h.basUc = basUc; h.sonUc = sonUc;
          h.sonBosluk = Number.isFinite(sb) && sb > 0 && sb < 1000 ? +sb.toFixed(4) : 0;
        }
        out.push(h);
      }
      return out;
    }

    /**
     * NESNE BAZINDA ÇİZGİ TİPİ  —  kayıt gövdesinde `D+25` (eski dosyalarda `D+24`
     * de aynı değeri taşır), dosyanın KENDİ gömülü tablosuna indeks; 0 = DUZ.
     *
     * 29.09.2026 GERÇEK HATA: bu alan yalnız OKUNUYORDU (`props.nczHatNo`), hiç
     * YAZILMIYORDU. Sonuç: kanalizasyon (kesikli + oklu) çizgisiyle çizilen bir
     * hat kaydedilip açılınca DÜZ geliyordu. Üstelik yeni nesne prototipten
     * kopyalandığı için prototipin çizgi tipini MİRAS ALIYORDU.
     *
     * Ölçüm (D:\İŞLER, 198 dosya): alan yalnız tür 2 (çizgi) ve tür 7 (çoklu
     * doğru/alan) kayıtlarında dolu; nokta/yazı/daire/yay/sembol'de hep 0.
     * Tür 2'de D+24 %96,7 sıfır, dolu olduğunda D+25 ile AYNI. Sıfır olmayan
     * hiçbir D+25 tablo sınırını aşmıyor (%0,0) — indeks düzeni kesin.
     * En sık çözülenler: TONÇ-2, TONÇ-1, DUVAR-1, TEL-1, KANALIZAS, YENIHAT.
     */
    static get HAT_ALAN_TURLERI() { return [2, 7]; }

    /** HaritaCAD'in yerleşik adları → Netcad tablosundaki karşılıkları. */
    static get HAT_ESLEME() {
      return { DASHED: 'KESIK', DOTTED: 'NOKTALI', DASHDOT: 'KESIK-NOKTA', CENTER: 'EKSEN',
               HIDDEN: 'KESIK', CONTINUOUS: '' };
    }

    /**
     * Nesnenin çizgi tipi adı (büyük harf); düz/yok ise boş dize.
     *
     * TÜRKÇE TUZAĞI: burada `toLocaleUpperCase('tr')` KULLANILMAZ. Türkçe yerelde
     * `'kanalizas'` → `'KANALİZAS'` (noktalı İ) olur; Netcad tablosundaki ad ise
     * `KANALIZAS` (noktasız I) — eşleşme sessizce kaybolur, çizgi tipi yazılmaz.
     * Değişmez büyütme `i`→`I` verir; tablodan aynen kopyalanan adlarda (ÇİT-1,
     * MÜCAVİR) harf zaten büyük geldiği için `İ` olduğu gibi kalır.
     */
    static _hatAdi(f) {
      const st = f.style || {}, pr = f.properties || {};
      const ham = st.lineStyle != null ? st.lineStyle : pr.hatTipi;
      if (ham == null) return '';
      const ad = String(ham).trim();
      if (!ad) return '';
      const b = ad.toUpperCase();
      if (b === 'SOLID' || b === 'DUZ' || b === 'DÜZ' || b === 'CONTINUOUS') return '';
      return b;
    }

    /** Dosyanın çizgi tipi tablosu: {tablo, indeks: Map(BÜYÜKAD → no)} — iskelette önbelleklenir. */
    static _hatTablosu(src, isk) {
      if (isk && isk._hatTablo) return isk._hatTablo;
      const tablo = NCZParser.hatTipleri(src);
      const indeks = new Map();
      tablo.forEach((h, i) => {
        if (h && h.ad) {
          const b = h.ad.toUpperCase();
          if (!indeks.has(b)) indeks.set(b, i);
        }
      });
      const sonuc = { tablo, indeks };
      if (isk) isk._hatTablo = sonuc;
      return sonuc;
    }

    /**
     * YAZI TİPİ TABLOSU (12.11.2026) — başlık @29'un gösterdiği bölüm (tabaka tablosunun hemen ardı):
     *   0x0b <u32 boy = 4 + n×80> <u32 n>  n × [<uzunluk u8><ad CP1254>, 80 bayta sıfır dolgu]
     * Ad, Netcad'in FONT klasöründeki dosyadır: "ARIAL.NCF", "F1.NCF", "TIMES NEW ROMAN.NCF"…
     * Yazı kaydı bu tabloya indeksle bağlanır (bkz. _yaziTipiYeri). Arşivde 1504/1504 dosyada var;
     * ardından hep sembol kütüphanesi tablosu (0x0c, başlık @33) gelir. Tutarsızsa null.
     */
    static yaziTipleri(inputData) {
      const u8 = inputData instanceof Uint8Array ? inputData : new Uint8Array(inputData);
      const B = NCZParser._yaziTipiBolumu(u8);
      return B ? B.adlar : null;
    }

    static _yaziTipiBolumu(u8) {
      if (!u8 || u8.length < 49) return null;
      const v = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
      const bas = v.getUint32(29, true), veriBas = v.getUint32(41, true);
      if (!(bas >= 49 && bas + 9 <= u8.length && bas < veriBas && veriBas <= u8.length) || u8[bas] !== 0x0b) return null;
      const boy = v.getUint32(bas + 1, true), n = v.getUint32(bas + 5, true);
      if (!(n >= 1 && n <= 255 && boy === 4 + n * 80 && bas + 5 + boy <= veriBas)) return null;
      const adlar = [];
      for (let i = 0; i < n; i++) {
        const q = bas + 9 + i * 80, m = u8[q];
        if (m > 79) return null;
        adlar.push(NCZParser._cp1254(Array.from(u8.subarray(q + 1, q + 1 + m))));
      }
      return { bas, son: bas + 5 + boy, adlar };
    }

    /** "ARIAL.NCF" / "Arial" → "ARIAL" (Semboloji ▸ Yazı Tipleri adı); boş → ''. */
    static _yaziTipiAdi(ad) {
      return String(ad || '').trim().replace(/\.NCF$/i, '').trim().toUpperCase();
    }

    /**
     * Yazı kaydında yazı tipi indeksinin yeri: metnin uzunluk baytından hemen önce — normal kayıtta D+88,
     * 28 bayt uzun çeşitte (yükseklik D+106, tabloya bağlı yazı) D+116.
     */
    static _yaziTipiYeri(D, hOfs, yaziOfs) {
      if (hOfs === 106) return D + 116;
      if (hOfs === 78) return D + 88;
      return yaziOfs === 117 ? D + 116 : D + 88;
    }

    /** Kaynağın yazı tipi tablosu {bas, son, adlar, indeks: Map(AD → no)} ya da null — iskelette önbelleklenir. */
    static _yaziTipiTablosu(src, isk) {
      if (isk && isk._yaziTipTablo && isk._yaziTipTablo.src === src) return isk._yaziTipTablo.T;
      let T = NCZParser._yaziTipiBolumu(src);
      // Bölümler birleştirilirken yeri kesin olmalı: tabaka tablosunun sonu ile aynı
      if (T && isk && isk.tabloSon != null && T.bas !== isk.tabloSon) T = null;
      if (T) {
        T.indeks = new Map();
        T.adlar.forEach((a, i) => { const b = NCZParser._yaziTipiAdi(a); if (b && !T.indeks.has(b)) T.indeks.set(b, i); });
      }
      if (isk) isk._yaziTipTablo = { src, T };
      return T;
    }

    /**
     * Yazının kaydına yazılacak yazı tipi indeksi. Ad style.fontFamily'den; YENİ yazıda ad yoksa ARIAL (uygulama
     * yazıyı düz sans-serif çizer, Netcad'in F1'i ince vektör yazıdır). Kaynak kaydı olup adı olmayan yazının
     * baytına dokunulmaz (null). Tabloda olmayan ad, yazımda tablonun SONUNA eklenir (isk._yaziTipiEk) —
     * var olan indeksler değişmez.
     */
    static _yaziTipiNo(f, src, isk, yeni) {
      const T = NCZParser._yaziTipiTablosu(src, isk);
      if (!T || !isk) return null;
      const ad = NCZParser._yaziTipiAdi(f.style && f.style.fontFamily) || (yeni ? 'ARIAL' : '');
      if (!ad) return null;
      if (T.indeks.has(ad)) return T.indeks.get(ad);
      const ek = isk._yaziTipiEk || (isk._yaziTipiEk = []);
      let j = ek.indexOf(ad);
      if (j < 0) {
        if (T.adlar.length + ek.length >= 255 || NCZParser._cp1254Yaz(ad + '.NCF').length > 79) return null;
        ek.push(ad); j = ek.length - 1;
      }
      return T.adlar.length + j;
    }

    /** Kayıttaki indeksin çözülmüş adı (büyük harf); DUZ ve çözülemeyen → boş dize. */
    static _kayittakiHatAdi(u8, D, tablo) {
      if (!tablo || !tablo.length || D + 26 > u8.length) return '';
      const no = u8[D + 25] || u8[D + 24];
      if (!no || !tablo[no] || !tablo[no].ad) return '';
      const b = tablo[no].ad.toUpperCase();
      return b === 'DUZ' ? '' : b;
    }

    /** İstenen adın bu dosyadaki indeksi; yazılamıyorsa null (baytlara DOKUNULMAZ). */
    static _hatIndeksi(ad, indeks) {
      if (!ad) return 0;                                   // DUZ
      if (indeks.has(ad)) return indeks.get(ad);
      const es = NCZParser.HAT_ESLEME[ad];
      if (es === '') return 0;
      if (es && indeks.has(es)) return indeks.get(es);
      return null;
    }

    /**
     * Tabaka tablosunu BAŞLIK İŞARETÇİSİNDEN okur (kesin yöntem).
     * Kayıtlar 29 bayt aralıklı; kayıt `<uzunluk><ad>` (CP1254) ile başlar.
     * Dizinin tablo başına göre hizası sabit değil (ölçülen: +22), bu yüzden
     * ilk 96 bayt içinde en uzun geçerli diziyi veren hiza seçilir.
     * Tablo, dolgu/çöp bayta rastlayınca biter — u32@29 üst sınırdır.
     */
    static _layerTableFromHeader(u8) {
      if (u8.length < 64) return null;
      const u32 = (o) => (u8[o] | (u8[o + 1] << 8) | (u8[o + 2] << 16) | (u8[o + 3] << 24)) >>> 0;
      const bas = u32(13), son = u32(29);
      if (!(bas > 0 && son > bas && son <= u8.length && (son - bas) < 4194304)) return null;

      const STRIDE = 29;
      // KESİN DÜZEN (Netcad 8.6 ile doğrulandı): <06><u32 boy-5>…<u16@16 sayı> + sayı×29.
      // Ad, kayıt başına +22'de. Tek tabakalı dosyada aşağıdaki "en uzun dizi"
      // araması (en az 2 ister) başarısız olup şablon çizgi tipi adlarını
      // tabaka sanıyordu.
      const sayi = u8[bas + 16] | (u8[bas + 17] << 8);
      // TABLO BOYU = 18 + sayı×29 ve u32@+1 = boy − 5. Eskiden tablonun SONU
      // (u32@29) tam bu boya eşit olmalı deniyordu; oysa bazı dosyalarda tablodan
      // sonra üstveri ("Administrator", tarih…) geliyor ve son daha ileride oluyor.
      // O dosyalarda kesin yol atlanıp sezgisel tarama ÇİZGİ TİPİ tablosunu
      // tabaka sanıyordu (25.09.2026: karacapınar_itrf96…NCZ → gerçekte 1 tabaka
      // "PARSEL_ALN" iken 208 sahte tabaka "DUZ, TARLA, ÇİT-1…" okunuyordu).
      const tabloBoy = 18 + sayi * STRIDE;
      if (u8[bas] === 6 && sayi >= 1 && u32(bas + 1) === tabloBoy - 5 && bas + tabloBoy <= son + 4) {
        const kesin = [];
        for (let i = 0; i < sayi; i++) {
          const p = bas + 22 + i * STRIDE, len = u8[p];
          if (len > 20 || p + 1 + len > bas + tabloBoy) { kesin.length = 0; break; }
          const bytes = Array.from(u8.subarray(p + 1, p + 1 + len));
          kesin.push({ off: p, name: NCZParser._cp1254(bytes).trim() || String(i), color: u8[p + 21], bayrak: u8[p - 4], adsiz: !len });
        }
        // Tekrar elenmez: kayıtlardaki tabaka NUMARASI bu dizinin sırasıdır
        if (kesin.length === sayi) {
          // ADSIZ YUVA (ad uzunluğu 0; Netcad boş yuvayı "_NC_DEFAULT" ile başlatır — silinen tabaka da böyle
          // boşaltılır, bkz. writeNetcad): dizide yeri korunur (kayıtlar sıra numarasıyla bağlı), `adsiz` işaretlenir;
          // içe aktarma, nesnesi yoksa ondan tabaka kurmaz.
          const dizi = kesin.map(r => Object.assign({
            name: r.name, color: NCZParser._netcadColor(r.color, r.name), opacity: 1 }, NCZParser.tabakaBayraklari(r.bayrak),
            r.adsiz ? { adsiz: true } : {}));
          return NCZParser._hizaIsaretle(dizi, 22, STRIDE);
        }
      }
      const oku = (p) => {
        const len = u8[p];
        if (len < 1 || len > STRIDE - 1 || p + 1 + len > u8.length) return null;
        const bytes = [];
        for (let k = 0; k < len; k++) {
          const c = u8[p + 1 + k];
          if (c < 32 || c === 127) return null;
          bytes.push(c);
        }
        const ad = NCZParser._cp1254(bytes).trim();
        return NCZParser._isName(ad) ? ad : null;
      };

      let best = null;
      for (let kayma = 0; kayma < 96; kayma++) {
        const run = [];
        // `p < son`: SON kayıt tablonun bitişine dayanır, tam 29 bayt sığmaz;
        // `p + STRIDE <= son` dersek dizinin son tabakası (ör. 19_KESIT) düşer.
        for (let p = bas + kayma; p < son; p += STRIDE) {
          const ad = oku(p);
          if (ad === null) break;
          run.push({ off: p, name: ad, color: u8[p + 21] });
        }
        if (run.length >= 2 && (!best || run.length > best.length)) best = run;
      }
      if (!best || best.length < 2 || best.length > 400) return null;
      // Dizinin tablo başına göre hizası yazıcıya da gerekir: ad alanları AYNI
      // yere geri yazılmalı (25.09.2026: hizası 22 olmayan dosyada yazıcı tabaka
      // adlarını 22'ye yazıp tabloyu bozuyordu — 127 bayt fark).
      return NCZParser._hizaIsaretle(NCZParser._layerRecsToLayers(best), best[0].off - bas, STRIDE);
    }

    /**
     * TABAKA BAYRAKLARI — kaydın ilk baytı (adın 4 bayt önü). Netcad'in kendi tanımı (Netcad.Interop.dll,
     * Netcad.Interop.Types.TLayerAttribs — Delphi kümesi, bit = sıra): LOn 0 · LLock 1 · LPointName 2 · LPointZ 3 ·
     * LPointCode 4 · (5–7 alan adı / dolgu / balastro: iki Netcad tanımında sırası farklı, kullanılmaz).
     * Arşiv (900 dosya, 14 855 tabaka): fd 11 193 (açık, kilitsiz, hepsi gösterilir), fc 3 006 (KAPALI), ff kilitli,
     * f9 nokta adı kapalı, ed nokta kodu kapalı. 12.11.2026, kullanıcı: "tabakaları kapatıp kaydedince yeniden
     * açtığımda hepsi açık geliyor" — okuyucu her tabakayı açık kuruyordu, yazıcı bayrağı hiç yazmıyordu.
     */
    static tabakaBayraklari(b) {
      if (!Number.isInteger(b)) return { visible: true, locked: false };
      return { visible: !!(b & 1), locked: !!(b & 2), noktaAdlari: !!(b & 4), noktaKotlari: !!(b & 8), noktaKodlari: !!(b & 16), balastrolar: !!(b & 128) };
    }

    /** Uygulamadaki tabakanın bayrak baytı: yalnız değeri bilinen bitler değişir, ötekiler kaynaktan kalır. */
    static tabakaBayragiYaz(b, l) {
      let y = b;
      const bit = (m, v) => { if (typeof v === 'boolean') y = v ? (y | m) : (y & ~m); };
      bit(1, l.visible === undefined ? undefined : l.visible !== false);
      bit(2, l.locked === undefined ? undefined : l.locked === true);
      bit(4, l.noktaAdlari); bit(8, l.noktaKotlari); bit(16, l.noktaKodlari); bit(128, l.balastrolar);
      return y & 0xff;
    }

    /** Tabaka dizisine tablo hizası/adımı iliştirir (sayılabilir alan değildir). */
    static _hizaIsaretle(dizi, hiza, adim) {
      try {
        Object.defineProperty(dizi, 'hiza', { value: hiza, enumerable: false });
        Object.defineProperty(dizi, 'adim', { value: adim, enumerable: false });
      } catch (e) { /* yok */ }
      return dizi;
    }

    /** Ham kayıt dizisini tabaka nesnelerine çevirir (tekrarları eler). */
    static _layerRecsToLayers(recsRaw) {
      const recs = [];
      const seen = new Set();
      for (const r of recsRaw) {
        if (seen.has(r.name)) continue;
        seen.add(r.name);
        recs.push({ name: r.name, netcadColor: r.color });
      }
      return recs.map(r => ({
        name: r.name,
        color: NCZParser._netcadColor(r.netcadColor, r.name),
        visible: true,
        locked: false,
        opacity: 1
      }));
    }

    static _readLayerTableHeuristic(u8) {
      // KAYIT ADIMI SÜRÜME GÖRE DEĞİŞİR.
      // Netcad 5.2 dosyalarında tabaka kayıtları 219 BAYT aralıklıdır ve kayıt
      // doğrudan <uzunluk><ad> ile başlar — `12 00` imzası YOKTUR. Eski kod 29
      // bayt + imza varsaydığı için 5.2 dosyalarında tabloyu hiç bulamıyor,
      // her şey tek "0" katmanına düşüyordu (gerçek dosyada 117 tabaka var).
      // Bu yüzden birkaç adım denenir, EN UZUN geçerli dizi kazanır.
      const STRIDES = [219, 29];

      // <uzunluk><ad> — `base` kayıt içinde adın başladığı kaydırma
      const mkRead = (base) => (o) => {
        if (o < 0 || o + base >= u8.length) return null;
        const len = u8[o + base];
        if (len < 1 || len > 31 || o + base + 1 + len > u8.length) return null;
        const bytes = [];
        for (let k = 0; k < len; k++) {
          const c = u8[o + base + 1 + k];
          if (c < 32 || c === 127) return null;
          bytes.push(c);
        }
        const name = NCZParser._cp1254(bytes).trim();
        return NCZParser._isName(name) ? name : null;
      };

      let best = [];
      let bestBase = 2;
      let bestStride = 29;
      // base 0 → kayıt uzunluk baytıyla başlar (5.2); base 2 → `12 00` imzalı (eski)
      for (const STRIDE of STRIDES) {
        for (const base of [0, 2]) {
          const readRecord = mkRead(base);
          const tried = new Set();
          // Dosyanın başındaki başlık bölgesi taranır; tablo hep baştadır.
          const limit = Math.min(u8.length, 262144);
          for (let a = 0; a < limit; a++) {
            if (tried.has(a) || readRecord(a) === null) continue;
            const run = [{ off: a, name: readRecord(a) }];
            for (let o = a + STRIDE; ; o += STRIDE) {
              const n = readRecord(o);
              if (n === null) break;
              run.push({ off: o, name: n });
              tried.add(o);
            }
            if (run.length > best.length) { best = run; bestBase = base; bestStride = STRIDE; }
          }
        }
        // ERKEN ÇIKMA YOK: NetCAD 5.2 dosyaları 219, 8.5 dosyaları 29 bayt
        // adımlı. Yanlış adım tesadüfen 5+ 'ad' bulup erken durabiliyordu;
        // artık TÜM adımlar denenir, EN UZUN dizi kazanır.
      }
      // Renk: 29'luk kayıtta 23. bayt; 219'luk kayıtta da aynı alan kullanılır
      const readColor = (o) => u8[o + (bestBase === 0 ? 21 : 23)];

      // 3. Sırayı koruyarak tekrarları ele
      const recs = [];
      const seen = new Set();
      for (const r of best) {
        if (seen.has(r.name)) continue;
        seen.add(r.name);
        recs.push({ name: r.name, netcadColor: readColor(r.off) });
      }

      // Tablo makul boyutta değilse güvenme
      if (recs.length === 0 || recs.length > 400) return [{
        name: '0', color: '#58a6ff', visible: true, locked: false, opacity: 1
      }];

      const dizi = recs.map(r => ({
        name: r.name,
        color: NCZParser._netcadColor(r.netcadColor, r.name),
        visible: true,
        locked: false,
        opacity: 1
      }));
      // Yazıcı adları AYNI yere geri yazsın: dizinin tablo başına göre hizası
      // (u32@13) ve adımı iliştirilir. 25.09.2026: hizası 22 olmayan dosyada
      // adlar yanlış yere yazılıp tablo bozuluyordu.
      const tabloBas = (u8[13] | (u8[14] << 8) | (u8[15] << 16) | (u8[16] << 24)) >>> 0;
      const ilk = best.length ? best[0].off + bestBase : null;
      if (ilk != null && ilk >= tabloBas && ilk - tabloBas < 4096)
        return NCZParser._hizaIsaretle(dizi, ilk - tabloBas, bestStride);
      return dizi;
    }

    /**
     * Netcad palet numarasını renge çevirir.
     * 14.09.2026: ACIÖZ_ITRF_02072010.NCZ Netcad 8.6'da açıkken Katman
     * Yöneticisi'ndeki renk dairelerinden PİKSEL OKUNARAK düzeltildi (✓).
     * Eski tablo .dxf çıktısından türetilmişti; 6, 7, 8, 9, 10, 13 ve 66
     * Netcad ekranıyla uyuşmuyordu (ör. 10 macenta iken açık yeşil çiziliyordu).
     * ✓ işaretsizler doğrulanmadı.
     */
    /**
     * NETCAD PALETİ — 256 rengin TAMAMI (25.09.2026).
     * Kaynak: kurulu Netcad'in `NETCAD.PAL` dosyası (1024 bayt = 256 × RGBA).
     * Eskiden yalnız 25 giriş elle yazılıydı, gerisi tabaka ADINA göre uyduruluyordu;
     * bu yüzden ör. DERE (121) yeşil, KESİT (183) rastgele çıkıyordu. Artık
     * tablo birebir Netcad'inki: 16 = siyah, 121 = #275d8f (lacivert), 183 = #f6d2ac…
     * Tablo burada GÖMÜLÜ; Netcad kurulu olmayan bilgisayarda da aynı çalışır.
     */
    static get NETCAD_PALET() {
      return NCZParser._PALET || (NCZParser._PALET = [
        '#ffffff', '#0000ff', '#00ff00', '#00ffff', '#ff0000', '#ff8000', '#808000', '#ffcc00', '#c0c0c0', '#0080ff', '#ff00ff', '#80ff80', '#8080ff', '#ff8080', '#ffff00', '#ffffff',
        '#000000', '#0000db', '#00db00', '#00dbdb', '#db0000', '#db6e00', '#6e6e00', '#dfb300', '#b43147', '#006edb', '#db00db', '#6fdf6f', '#6e6edb', '#df6f6f', '#dfdf00', '#7d5546',
        '#666666', '#0000b7', '#00b700', '#00b7b7', '#b70000', '#b75c00', '#5c5c00', '#bf9a00', '#963443', '#005cb7', '#b700b7', '#5fbf5f', '#5c5cb7', '#bf5f5f', '#bfbf00', '#725347',
        '#999999', '#000093', '#009300', '#009393', '#930000', '#934a00', '#4a4a00', '#9f8100', '#7d343f', '#004a93', '#930093', '#509f50', '#4a4a93', '#9f5050', '#9f9f00', '#604237',
        '#cccccc', '#00006f', '#006f00', '#006f6f', '#6f0000', '#6f3800', '#383800', '#7f6800', '#6a343a', '#00386f', '#6f006f', '#407f40', '#38386f', '#7f4040', '#7f7f00', '#553329',
        '#ffffff', '#00005f', '#004b00', '#004b4b', '#4b0000', '#4b2600', '#262600', '#5f4f00', '#583235', '#00264b', '#4b004b', '#305f30', '#26264b', '#5f3030', '#5f5f00', '#472b24',
        '#344449', '#16305c', '#005b3d', '#52196e', '#ff2424', '#ce2410', '#9acf19', '#e5811f', '#671c4f', '#004d80', '#a51d62', '#577735', '#007a90', '#d52b31', '#ffff24', '#81261e',
        '#546065', '#37406a', '#00714a', '#5f3f83', '#ff4848', '#d6311f', '#a8d549', '#e88d3d', '#7d1d5f', '#275d8f', '#d71c78', '#687e52', '#088ca3', '#dc4c44', '#ffff48', '#a12b1f',
        '#738289', '#515b80', '#00815c', '#7c609b', '#ff6c6c', '#db4c34', '#b3da69', '#eb9c59', '#8c3b71', '#486ea1', '#e04687', '#68943e', '#44a1b8', '#e16658', '#ffff6c', '#b35a35',
        '#859697', '#707292', '#4da98a', '#9f8cbb', '#ff9090', '#e0674c', '#c1e281', '#eead73', '#9e5685', '#6585b8', '#d35d8e', '#78a355', '#85bcd0', '#e67f6f', '#ffff90', '#c5714d',
        '#99aeb2', '#9d9db5', '#77c1a7', '#ac97c2', '#ffb4b4', '#e67f66', '#d2e99b', '#f2c08c', '#c089ae', '#84a0d1', '#d1769b', '#8ab46c', '#b3cce4', '#eb9988', '#ffffb4', '#da8967',
        '#d7e4e8', '#b6c3d9', '#a2d3c3', '#b9a4cb', '#ffd8d8', '#eb9981', '#e3f1c4', '#f6d2ac', '#e0b1ce', '#a7bbe0', '#d08ba7', '#bfe0a4', '#dcebf1', '#f2b8a8', '#ffffd8', '#f3c2a5',
        '#b36763', '#b56675', '#d52a4a', '#e57774', '#e05567', '#b88082', '#6b515c', '#8c536c', '#f097ba', '#b97f97', '#bd9caa', '#945e84', '#b44e8b', '#8c1d72', '#6e4285', '#5d396f',
        '#f4c5b0', '#eb9981', '#e4775d', '#b2663d', '#8a5444', '#f3c58d', '#f3c500', '#eb9a67', '#eb9a48', '#e47744', '#bb9e60', '#b68159', '#bfbf64', '#4b4941', '#b3da7a', '#7bc128',
        '#76858f', '#5b646b', '#404447', '#485d5d', '#3c7068', '#5b7b7a', '#408d81', '#408d6a', '#3caebf', '#428d99', '#92ac9c', '#b3dbc5', '#77c19d', '#76867b', '#758669', '#92ac68',
        '#ec999c', '#6d6059', '#b8aed3', '#8c7fb3', '#6675af', '#6c5c99', '#776d92', '#4a5373', '#4c4759', '#5f6b81', '#0075be', '#75c0ef', '#92aabb', '#76858f', '#5b646b', '#ff0000'
      ]);
    }

    static _netcadColor(idx, name) {
      const P = NCZParser.NETCAD_PALET;
      if (idx >= 0 && idx < P.length) return P[idx];
      // Palet dışı (olmamalı): ada göre kararlı bir renk üret
      return NCZParser._layerColor(name);
    }

    static _layerColor(name) {
      const map = {
        'HAT': '#00e5ff', 'NOKTA': '#e040fb', 'KUZEY': '#00e5ff', 'YAZI': '#ffffff',
        'CIZPEN': '#e6edf3', '@KO': '#3fb950', 'NADI': '#8b949e', '0': '#58a6ff',
        'GÜZ': '#f85149', 'GUZ': '#f85149'
      };
      if (map[name]) return map[name];
      if (name.startsWith('KO_')) return '#3fb950';
      // Ada göre kararlı renk — aynı tabaka her açılışta aynı renkte olsun
      const palette = ['#58a6ff', '#f0883e', '#d29922', '#bc8cff', '#3fb950', '#ff7b72', '#79c0ff', '#ffa657'];
      let h = 0;
      for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
      return palette[h % palette.length];
    }

    /**
     * 24 baytlık adımla koordinat zincirlerini tarar ve her zincirin
     * önündeki uzunluk öncüllü nesne adını bulur.
     */
    static _scanChains(view, u8, totalBytes) {
      // İKİ GEÇİŞ:
      //  1) COĞRAFİ: koordinatlar UTM aralığında (yer referanslı çizimler)
      //  2) YEREL  : çizim kendi yerel sisteminde (ör. X -282…1498). Sabit UTM
      //     penceresi bu dosyalarda HİÇBİR ŞEY bulamıyordu — gerçek bir NetCAD
      //     dosyasında (TERFIISALESIII.NCZ) 0 nesne çıkıyordu. Yerel geçişte
      //     pencere yoktur; bunun yerine "tutarlılık" aranır: art arda gelen
      //     üçlüler makul ve BİRBİRİNE YAKIN olmalı (dağınık çöp elenir).
      const geo = NCZParser._scanChainsPencere(view, u8, totalBytes, 'geo');
      if (geo.length >= 3) return geo;
      return NCZParser._scanChainsPencere(view, u8, totalBytes, 'yerel');
    }

    static _scanChainsPencere(view, u8, totalBytes, kip) {
      const geoKip = (kip === 'geo');
      const isEast = v => geoKip ? (v >= 150000 && v <= 900000) : (isFinite(v) && Math.abs(v) < 1e7);
      const isNorth = v => geoKip ? (v >= 3800000 && v <= 4900000) : (isFinite(v) && Math.abs(v) < 1e7);
      // Yerel kipte zincir en az bu kadar nokta içermeli ve kutusu tutarlı olmalı
      const MIN_NOKTA = geoKip ? 1 : 4;
      const MAX_KUTU = 1e6;

      const chains = [];
      let i = 0;
      while (i + 24 <= totalBytes) {
        const a = view.getFloat64(i, true);
        const b = view.getFloat64(i + 8, true);
        const yxFirst = isNorth(a) && isEast(b);   // Netcad kayıt sırası: Y (yukarı), X (sağa)
        const xyFirst = isEast(a) && isNorth(b);

        if (!yxFirst && !xyFirst) { i++; continue; }

        // İKİ KAYIT ADIMI VAR (NCZ+DXF Rosetta çiftiyle kanıtlandı):
        //   24 bayt = (Y, X, Z)  → kotlu noktalar
        //   16 bayt = (Y, X)     → ÇİZGİ / POLYLINE geometrisi (kotsuz)
        // Eski kod yalnız 24'ü tarıyordu; çizgiler hiç görülmüyor, çizim tek tük
        // noktaya düşüyordu (78201412 dosyasında 2.225 LINE gözden kaçıyordu).
        // Her başlangıçta İKİSİ de denenir, uygun olan kazanır.
        const zincirOku = (adim) => {
          const pts = [];
          let c = i;
          while (c + adim <= totalBytes) {
            const p = view.getFloat64(c, true);
            const q = view.getFloat64(c + 8, true);
            let zv = 0;
            if (adim === 24) {
              const z = view.getFloat64(c + 16, true);
              zv = (z >= -500 && z <= 6000) ? z : 0;
            }
            if (yxFirst && isNorth(p) && isEast(q)) pts.push({ x: q, y: p, z: zv });
            else if (xyFirst && isEast(p) && isNorth(q)) pts.push({ x: p, y: q, z: zv });
            else break;
            c += adim;
          }
          return { pts, son: c };
        };
        const z24 = zincirOku(24);
        const z16 = zincirOku(16);
        // 24'lük zincir 2+ nokta veriyorsa kot bilgisi gerçektir → onu yeğle.
        const sec = (z24.pts.length >= 2 && z24.pts.length >= z16.pts.length) ? z24 : z16;
        const points = sec.pts;
        let cur = sec.son;

        let kabul = points.length >= MIN_NOKTA;
        if (kabul && !geoKip) {
          // Yerel kipte: zincirin sınır kutusu makul olmalı (rastgele
          // baytların oluşturduğu dağınık "zincirler" böyle elenir)
          let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
          for (const pt of points) {
            if (pt.x < x0) x0 = pt.x; if (pt.x > x1) x1 = pt.x;
            if (pt.y < y0) y0 = pt.y; if (pt.y > y1) y1 = pt.y;
          }
          if ((x1 - x0) > MAX_KUTU || (y1 - y0) > MAX_KUTU) kabul = false;
        }
        if (kabul) {
          chains.push({ offset: i, points, name: NCZParser._nameBefore(u8, i) });
          i = cur;
        } else {
          i++;
        }
      }
      return chains;
    }

    /**
     * Zincirin önünde uzunluk öncüllü nesne adı arar.
     * Gerçek dosyalarda ad ile koordinatlar arasında 16-23 baytlık
     * sabit bir alan bulunur.
     */
    static _nameBefore(u8, offset, minGap = 12, maxGap = 28) {
      for (let back = minGap; back <= maxGap + 40; back++) {
        const p = offset - back;
        if (p < 0) break;
        const len = u8[p];
        if (len < 2 || len > 40) continue;
        const end = p + 1 + len;
        if (end > offset) continue;
        const gap = offset - end;
        if (gap < minGap || gap > maxGap) continue;

        const bytes = [];
        let ok = true;
        for (let k = 0; k < len; k++) {
          const c = u8[p + 1 + k];
          if (c < 32 || c === 127) { ok = false; break; }
          bytes.push(c);
        }
        if (!ok) continue;

        const name = NCZParser._cp1254(bytes).trim();
        if (NCZParser._isName(name)) return name;
      }
      return null;
    }
  }

  return NCZParser;
}));
