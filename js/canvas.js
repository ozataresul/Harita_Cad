/* ============================================================
   HaritaCAD - Canvas Motoru
   Viewport (pan/zoom), Grid, Renderer
   ============================================================ */

window.HaritaCAD = window.HaritaCAD || {};

// ============================================================
//  VIEWPORT - Kamera ve Koordinat Dönüşümü
// ============================================================
HaritaCAD.Viewport = class Viewport {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.centerX = 0;
    this.centerY = 0;
    this.zoom = 1;        // piksel / dünya birimi
    this.minZoom = 0.0001;
    this.maxZoom = 50000;
    this.isPanning = false;
    this.lastPanX = 0;
    this.lastPanY = 0;
    this.dpr = window.devicePixelRatio || 1;
    this.width = 0;
    this.height = 0;
    this.resize();
  }

  resize() {
    const container = this.canvas.parentElement;
    if (!container) return;
    this.dpr = window.devicePixelRatio || 1;
    const w = container.clientWidth;
    // Proje sekmeleri çubuğu tuvalin üstünde yer kaplar
    const cubuk = document.getElementById('proje-sekmeleri');
    const h = Math.max(1, container.clientHeight - (cubuk ? cubuk.offsetHeight : 0));
    this.canvas.width = w * this.dpr;
    this.canvas.height = h * this.dpr;
    this.canvas.style.width = w + 'px';
    this.canvas.style.height = h + 'px';
    this.width = w;
    this.height = h;
  }

  beginDraw() {
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
  }

  worldToScreen(wx, wy) {
    return {
      x: (wx - this.centerX) * this.zoom + this.width / 2,
      y: -(wy - this.centerY) * this.zoom + this.height / 2
    };
  }

  screenToWorld(sx, sy) {
    return {
      x: (sx - this.width / 2) / this.zoom + this.centerX,
      y: -(sy - this.height / 2) / this.zoom + this.centerY
    };
  }

  zoomAt(screenX, screenY, factor) {
    const before = this.screenToWorld(screenX, screenY);
    this.zoom *= factor;
    this.zoom = Math.max(this.minZoom, Math.min(this.maxZoom, this.zoom));
    const after = this.screenToWorld(screenX, screenY);
    this.centerX += before.x - after.x;
    this.centerY += before.y - after.y;
  }

  pan(dx, dy) {
    this.centerX -= dx / this.zoom;
    this.centerY += dy / this.zoom;
  }

  fitToBounds(bounds, padding = 60) {
    if (!bounds) return;
    const ww = bounds.maxX - bounds.minX;
    const wh = bounds.maxY - bounds.minY;
    if (ww === 0 && wh === 0) {
      this.centerX = bounds.minX;
      this.centerY = bounds.minY;
      this.zoom = 1;
      return;
    }
    const sx = (this.width - padding * 2) / (ww || 1);
    const sy = (this.height - padding * 2) / (wh || 1);
    this.zoom = Math.min(sx, sy);
    this.centerX = (bounds.minX + bounds.maxX) / 2;
    this.centerY = (bounds.minY + bounds.maxY) / 2;
  }

  getVisibleBounds() {
    const tl = this.screenToWorld(0, 0);
    const br = this.screenToWorld(this.width, this.height);
    return { minX: tl.x, maxX: br.x, minY: br.y, maxY: tl.y };
  }

  getScaleString() {
    const mpp = 1 / this.zoom;
    const scales = [10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000, 25000, 50000, 100000, 250000, 500000, 1000000];
    let best = scales[scales.length - 1];
    for (const s of scales) {
      if (mpp * 1000 <= s) { best = s; break; }
    }
    return '1:' + best.toLocaleString('tr-TR');
  }

  getZoomPercent() {
    return Math.round(this.zoom * 100) + '%';
  }
};

// ============================================================
//  GRID - Izgara Çizimi
// ============================================================
HaritaCAD.Grid = class Grid {
  constructor() {
    this.visible = true;
    this.color = '#141d29';
    this.majorColor = '#1c2b3d';
    this.majorEvery = 5;
    this.labelColor = '#3a5068';
    this.showLabels = true;
    this.originColor = '#ff444488';
  }

  /** parlak: çizim alanı açık zeminli mi (beyaz kâğıt / açık tema) — ızgara renkleri ona göre */
  draw(ctx, viewport, parlak = false) {
    if (!this.visible) return;
    const renk = parlak ? '#e9edf1' : this.color, anaRenk = parlak ? '#d5dde4' : this.majorColor;
    const yaziRenk = parlak ? '#8696a3' : this.labelColor;

    const bounds = viewport.getVisibleBounds();
    const targetScreenSpacing = 50;
    const worldSpacing = targetScreenSpacing / viewport.zoom;
    const niceSpacing = this._nice(worldSpacing);

    const startX = Math.floor(bounds.minX / niceSpacing) * niceSpacing;
    const startY = Math.floor(bounds.minY / niceSpacing) * niceSpacing;
    const endX = Math.ceil(bounds.maxX / niceSpacing) * niceSpacing;
    const endY = Math.ceil(bounds.maxY / niceSpacing) * niceSpacing;

    let count = 0;

    // Dikey çizgiler
    for (let x = startX; x <= endX; x += niceSpacing) {
      if (++count > 300) break;
      const major = Math.abs(Math.round(x / niceSpacing) % this.majorEvery) === 0;
      ctx.strokeStyle = major ? anaRenk : renk;
      ctx.lineWidth = major ? 0.8 : 0.5;
      const s1 = viewport.worldToScreen(x, bounds.minY);
      const s2 = viewport.worldToScreen(x, bounds.maxY);
      ctx.beginPath();
      ctx.moveTo(Math.round(s1.x) + 0.5, s1.y);
      ctx.lineTo(Math.round(s2.x) + 0.5, s2.y);
      ctx.stroke();

      if (this.showLabels && major) {
        ctx.fillStyle = yaziRenk;
        ctx.font = '10px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.fillText(this._label(x), s2.x, viewport.height - 4);
      }
    }

    count = 0;
    // Yatay çizgiler
    for (let y = startY; y <= endY; y += niceSpacing) {
      if (++count > 300) break;
      const major = Math.abs(Math.round(y / niceSpacing) % this.majorEvery) === 0;
      ctx.strokeStyle = major ? anaRenk : renk;
      ctx.lineWidth = major ? 0.8 : 0.5;
      const s1 = viewport.worldToScreen(bounds.minX, y);
      const s2 = viewport.worldToScreen(bounds.maxX, y);
      ctx.beginPath();
      ctx.moveTo(s1.x, Math.round(s1.y) + 0.5);
      ctx.lineTo(s2.x, Math.round(s2.y) + 0.5);
      ctx.stroke();

      if (this.showLabels && major) {
        ctx.fillStyle = yaziRenk;
        ctx.font = '10px "JetBrains Mono", monospace';
        ctx.textAlign = 'left';
        ctx.fillText(this._label(y), 4, s1.y - 3);
      }
    }

    // Orijin çizgileri
    const ox = viewport.worldToScreen(0, 0);
    if (ox.x >= -10 && ox.x <= viewport.width + 10) {
      ctx.strokeStyle = this.originColor;
      ctx.lineWidth = 1;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.moveTo(ox.x, 0);
      ctx.lineTo(ox.x, viewport.height);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    if (ox.y >= -10 && ox.y <= viewport.height + 10) {
      ctx.strokeStyle = this.originColor;
      ctx.lineWidth = 1;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.moveTo(0, ox.y);
      ctx.lineTo(viewport.width, ox.y);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  _nice(value) {
    const exp = Math.floor(Math.log10(value));
    const frac = value / Math.pow(10, exp);
    let nice;
    if (frac <= 1.5) nice = 1;
    else if (frac <= 3) nice = 2;
    else if (frac <= 7) nice = 5;
    else nice = 10;
    return nice * Math.pow(10, exp);
  }

  _label(value) {
    if (Math.abs(value) < 0.001) return '0';
    if (Math.abs(value) >= 1000) return value.toLocaleString('tr-TR', { maximumFractionDigits: 0 });
    return value.toLocaleString('tr-TR', { maximumFractionDigits: 2 });
  }
};

// ============================================================
//  RENDERER - Çizim Motoru
// ============================================================
HaritaCAD.Renderer = class Renderer {
  constructor(viewport, grid) {
    this.viewport = viewport;
    this.grid = grid;
    this.bgColor = '#0a0e14';
    this.selColor = '#58a6ff';
    this.snapColor = '#3fb950';
    this.previewColor = '#8b949e';
    this.measureColor = '#f0c040';
    this.gripColor = '#58a6ff';        // tutamaç kenarı
    this.gripFillColor = '#0d1117';    // tutamaç içi (koyu zemin)
    this.gripActiveColor = '#f0c040';  // sürüklenen / imleç altındaki tutamaç

    /* ÇIKTI KİPİ (Çizdir / PDF / yazıcı) — 29.09.2026'da eklendi.
       Kullanıcı: "çıktı alırken çıktıda ölçek büyük olunca bazı objeleri çıkarmıyor."
       GERÇEK SEBEP: bir CSS pikselinden küçük kalan nesne `_tekPiksel` ile TEK NOKTAYA
       indiriliyor. Ekranda bu doğru (gözle aynı, kare başına yüz binlerce nesnede
       ömür kurtarıyor); BASKIDA yanlış: eşik `1 / vp.zoom` ve baskıda zoom ölçekle
       küçülüyor (1/1000 → 3,78 px/m; 1/5000 → 0,76; 1/25000 → 0,15). Yani
       1/5000'de 1,3 m, 1/25000'de 6,6 m altındaki HER ŞEY 1 piksellik noktaya iner —
       300 dpi'de 0,08 mm, kâğıtta görünmez. Ölçek büyüdükçe daha çok obje kaybolur.
       `tamCizim` açıkken bu kısaltma yapılmaz; pencere elemesi (kâğıt dışı) sürer. */
    this.tamCizim = false;
    /* Tabaka Özellikleri ▸ Ölçek aralığı için ölçek paydası. Ekranda `1000 / zoom`
       (durum çubuğuyla aynı) kullanılır; baskıda bu formül YANLIŞ sonuç verir
       (1/1000 baskıda 265 çıkıyordu), o yüzden çıktı yolu gerçek ölçeği yazar. */
    this.olcekPaydasi = null;

    /* OKUNURLUK EŞİĞİ — ÇIKTIDA KÂĞIT ÖLÇÜSÜ, EKRANDA CİHAZ PİKSELİ.
       30.09.2026'da (2. tur) düzeltildi. Çizicide "bu kadar küçükse çizme" eşikleri
       var (yazı 3, çizgi deseni 1.2, çizgi tipi glifi 3). Bunlar EKRAN pikseli
       varsayımıyla yazılmıştı; baskıda iki ayrı yanlış çıkıyordu:
         · Kavramsal: KÂĞITTA 1 çizim birimi HER ZAMAN 1/96 inç = 0,265 mm'dir;
           dpi bunu değiştirmez (dpi yalnız raster örnekleme sıklığıdır).
         · Pratik: `cizdir.js` RASTER sayfayı `kat = dpi/96` ile, VEKTÖR (SVG)
           sayfayı `kat = 1` ile çiziyor. dpr'ye bakan bir eşik bu iki yolu FARKLI
           davrandırıyordu — ölçülen: 1/5000'de raster 160 yazı, vektör 91 yazı.
       Artık çıktıda eşik `ciktiEnAzPx` ile kâğıda göre belirlenir ve iki yol da
       aynı davranır. 0,8 birim ≈ 0,21 mm: altında gerçekten hiçbir şey okunmaz. */
    this.ciktiEnAzPx = 0.8;
    this._esikCarpani = 1;      // render() her karede yazar

    /* KÂĞIT KALEMİ (mm) — 02.10.2026, kullanıcı: "bu semboller çıktıda çok kalın
       görünüyor." Ölçüldü: çıktıda HER ŞEY aynı kalınlıkta çıkıyordu — çizgi de
       simge de 1 çizim birimi. Kâğıtta 1 birim = 1/96 inç = 0,265 mm, yani kalın
       uçlu bir kalem. Uzun bir çizgide göze batmıyor ama 1,3 mm'lik bir baca
       simgesinde çizgi çapın beşte birini kaplıyor, simge "şişman" görünüyor.
       (Çerçeve zaten 0,6 birimle "ince" diye çiziliyordu — kodun kendisi 1'in
       kalın olduğunu kabul ediyormuş.)
       Artık çıktıda kalınlıklar bu kaleme göre ölçekleniyor. 0,18 mm standart
       ince pafta kalemidir; Çizdir panelinden değiştirilebilir.
       EKRANDA DEĞİŞMEZ: ekranda piksel kalınlığı anlamlıdır, mm değil. */
    this.ciktiKalemMm = 0.18;
    this._kalemCarpani = 1;     // render() her karede yazar
    /* RASTER ÇIKTIDA KALEM TABANI (çizim birimi). İnce kalem bir CİHAZ pikselinden
       dar kalırsa kenar yumuşatma çizgiyi griye çeviriyor: 100 dpi'de 0,18 mm =
       0,71 piksel ve renkli hatlar kâğıtta soluk çıkıyordu (arayüz testi yakaladı).
       Rasterde taban 1 cihaz pikseli (= 1/dpr çizim birimi); VEKTÖRDE piksel
       ızgarası olmadığı için taban YOKTUR, 0 kalır. Değeri Çizdir yazar — hangi
       yoldan çizdiğini yalnız o bilir. */
    this.ciktiEnAzKalemPx = 0;
  }

  clear() {
    const ctx = this.viewport.ctx;
    ctx.fillStyle = this.bgColor;
    ctx.fillRect(0, 0, this.viewport.width, this.viewport.height);
  }

  render(project, state = {}) {
    const ctx = this.viewport.ctx;
    const vp = this.viewport;
    vp.beginDraw();

    this.clear();
    this.grid.draw(ctx, vp, this._zeminParlak());

    // WMS tile'ları çiz
    if (state.wmsTiles) {
      this._drawWmsTiles(ctx, vp, state.wmsTiles);
    }

    // Feature'ları çiz
    const vo = state.viewOptions || {};
    this.renkModu = HaritaCAD.Renderer.renkModuAdi(this.renkModuZorla || vo.colorMode);
    // Netcad'den gelen çizgi tipi desenleri METRE cinsindendir (semboloji.js):
    // kesik boyları çizimle ölçeklensin diye o karenin piksel/birim oranı verilir.
    /* Okunurluk eşiği katsayısı — ölçülen boy bununla ÇARPILIP yerleşik eşiklerle
       karşılaştırılır (bkz. ciktiEnAzPx). Ekranda cihaz pikseli (dpr), çıktıda
       kâğıt ölçüsü; çıktıda raster ve vektör yolları böylece AYNI davranır. */
    this._esikCarpani = this.tamCizim
      ? 3 / (this.ciktiEnAzPx > 0 ? this.ciktiEnAzPx : 0.8)
      : (vp.dpr || 1);
    // Kâğıt kalemi: 1 çizim birimi = 1/96 inç = 0,2646 mm
    this._kalemCarpani = this.tamCizim && this.ciktiKalemMm > 0
      ? this.ciktiKalemMm / (25.4 / 96)
      : 1;
    if (HaritaCAD.Semboloji) {
      HaritaCAD.Semboloji.olcek = vp.zoom || 0;
      HaritaCAD.Semboloji.esikCarpani = this._esikCarpani;
      HaritaCAD.Semboloji.kalemCarpani = this._kalemCarpani;
    }
    // Ölçek paydası: ekranda durum çubuğuyla aynı; çıktıda gerçek baskı ölçeği
    const olcek = this.olcekPaydasi != null ? this.olcekPaydasi : 1000 / (vp.zoom || 1);
    // GÖRÜNÜR PENCERE ELEMESİ — ekran dışındaki nesne için çizim hiç başlatılmaz.
    // Pay: nokta sembolü, nokta adı/kotu yazısı, kalın çizgi ve semboloji işaretleri
    // ekran pikseli olarak çizilir ve pencere kenarından içeri taşabilir.
    const gv = vp.getVisibleBounds();
    const pay = 64 / (vp.zoom || 1);
    const pencere = { minX: gv.minX - pay, maxX: gv.maxX + pay, minY: gv.minY - pay, maxY: gv.maxY + pay };
    const enKucuk = 1 / (vp.zoom || 1);             // 1 ekran pikselinin dünya karşılığı
    let cizilen = 0, elenen = 0, kucuk = 0;
    this._sonPikselRenk = null;
    // BALASTROLAR (Netcad): tabakasında "Balastrolar" işaretli NOKTALAR, Görünüm ▸ Balastrolar açıkken en sona bırakılır;
    // çevrelerine Balastro Yarıçapı (dünya birimi, Netcad varsayılanı 0.65) kadar zemin renginde dolu daire çizilir —
    // altındaki çizgiler dairenin kenarında kesilmiş görünür — sonra daire çevresi ve noktanın kendisi (adı, kotu).
    const balastroAcik = vo.blastros !== false;
    const balastroR = Number(vo.balastroYaricap) > 0 ? Number(vo.balastroYaricap) : 0.65;
    const balastrolar = [];
    // REFERANS ÇİZİMLERİ (Referanslar ▸ Ekle ▸ Çizim) projenin tabakalarından ÖNCE, yani altta çizilir;
    // her referans tabakası kendi saydamlığını (opacity) ve renk modunu (_refRenkModu) taşır.
    const anaRenkModu = this.renkModu;
    const katmanlar = state.referansKatmanlari && state.referansKatmanlari.length
      ? state.referansKatmanlari.concat(project.layers) : project.layers;
    for (const layer of katmanlar) {
      if (!layer.visible) continue;
      // Tabaka Özellikleri ▸ Ölçek: ölçeğe bağlı görünürlük
      if (layer.olcekAraligi && (olcek < (layer.olcekMin || 0) || olcek > (layer.olcekMax || Infinity))) continue;
      // Referansın renk modu (Tek Renk / Gri) — görünümün kendi modu renkli değilse o geçerli
      this.renkModu = layer._refRenkModu && anaRenkModu === 'renkli'
        ? HaritaCAD.Renderer.renkModuAdi(layer._refRenkModu) : anaRenkModu;
      ctx.globalAlpha = layer.opacity;
      for (const feature of layer.features) {
        if (!feature.visible) continue;
        if (state.preview?.hiddenIds?.has(feature.id)) continue;
        // Seçili nesne ASLA elenmez ve ASLA tek piksele inmez: düzenleme sırasında
        // geometri değişirken tutamaçlarıyla birlikte tam görünür kalsın.
        const karar = feature.selected ? 1 : this._elemeKarari(feature, pencere, enKucuk);
        if (karar === 0) { elenen++; continue; }
        // Çıktıda tek piksele indirme YOK: kâğıtta 0,08 mm'lik nokta görünmez
        if (karar === 2 && !this.tamCizim) { kucuk++; this._tekPiksel(ctx, vp, feature, layer); continue; }
        cizilen++;
        if (balastroAcik && layer.balastrolar && feature.type === 'point') { balastrolar.push([feature, layer]); continue; }
        this._drawFeature(ctx, vp, feature, layer, vo);
        this._sonPikselRenk = null;                 // _drawFeature fillStyle'ı değiştirdi

      }
      ctx.globalAlpha = 1;
      this._sonPikselRenk = null;                   // globalAlpha değişti, renk önbelleği düşsün
    }
    this.renkModu = anaRenkModu;
    if (balastrolar.length) this._balastrolariCiz(ctx, vp, balastrolar, balastroR, vo);
    this.sonCizim = { cizilen, elenen, kucuk };

    // Araç önizlemesi
    if (state.preview) this._drawPreview(ctx, vp, state.preview);

    // Düzenleme tutamaçları (seçili objelerin üzerinde)
    if (state.grips) this._drawGrips(ctx, vp, state.grips);

    // Aday köşeler — imlecin yakınındaki objenin köşelerinde kırmızı "+"
    // (Netcad komut sırasında yakalanabilecek noktaları böyle gösterir)
    if (state.adaylar && state.adaylar.length) this._drawAdaylar(ctx, vp, state.adaylar);

    // Çizim hesap kılavuzları (açı yayı, uzunluk, eksenler, karelaj, vurgu)
    if (state.kilavuz) this._drawKilavuz(ctx, vp, state.kilavuz);

    // Snap göstergesi
    if (state.snap) this._drawSnap(ctx, vp, state.snap);

    // Ölçüm
    if (state.measure) this._drawMeasure(ctx, vp, state.measure);
  }

  /**
   * BALASTROLAR: önce bütün dairelerin içi zemin rengiyle boyanır (çizgiler kenarda kesilir), sonra çevreleri ve
   * noktalar çizilir — yan yana iki balastroda biri ötekinin çevresini silmesin diye iki geçiş.
   */
  _balastrolariCiz(ctx, vp, liste, R, vo) {
    const r = R * (vp.zoom || 1);
    const zemin = this.bgColor || '#0a0e14';
    if (r >= 1.5) {
      ctx.save();
      ctx.setLineDash([]);
      ctx.fillStyle = zemin;
      for (const [f, layer] of liste) {
        const s = vp.worldToScreen(f.geometry.x, f.geometry.y);
        ctx.globalAlpha = layer.opacity == null ? 1 : layer.opacity;
        ctx.beginPath(); ctx.arc(s.x, s.y, r, 0, Math.PI * 2); ctx.fill();
      }
      for (const [f, layer] of liste) {
        const s = vp.worldToScreen(f.geometry.x, f.geometry.y);
        ctx.globalAlpha = layer.opacity == null ? 1 : layer.opacity;
        ctx.strokeStyle = f.selected ? this.selColor : this._zeminRengi((f.style && f.style.color) || layer.color);
        ctx.lineWidth = this._kalem(1);
        ctx.beginPath(); ctx.arc(s.x, s.y, r, 0, Math.PI * 2); ctx.stroke();
      }
      ctx.restore();
    }
    for (const [f, layer] of liste) {
      ctx.globalAlpha = layer.opacity == null ? 1 : layer.opacity;
      this._drawFeature(ctx, vp, f, layer, vo);
    }
    ctx.globalAlpha = 1;
    this._sonPikselRenk = null;
  }

  /**
   * GÖRÜNÜR PENCERE ELEMESİ (culling).
   *
   * Eskiden her karede TÜM nesneler çizilirdi: 419.685 nesnelik mimari projede
   * kare başına ~1070 ms; 4 kat yakınlaşıp ekranda ~5.290 nesne kalınca bile
   * ~506 ms. Kaydırma ve yakınlaştırma bu yüzden donuyordu.
   *
   * Sınır kutusu HESAPLANIR, SAKLANMAZ: bayat kutu nesneyi ekrandan kaybettirir,
   * hesabı ise çizimden ucuzdur. Çok köşeli nesnede pencere içindeki ilk köşede
   * erken çıkılır. Kavisli (bulge) köşe, yazı, eğri ve resimde nesnenin kendi
   * getBounds'u kullanılır — onlar köşe kutusundan taşar.
   *
   * Ayrıca AYRINTI DÜZEYİ: tümünü göster görünümünde nesnelerin çoğu bir
   * pikselden küçüktür (419.685 nesnede kare başına ~1210 ms). Bir piksele
   * sığan nesne için yol/desen/renk kurmak yerine tek piksel boyanır — ekranda
   * zaten aynı görünür.
   *
   * @param {number} enKucuk  1 ekran pikselinin dünya birimi karşılığı
   * @returns {0|1|2} 0 = pencere dışı (çizme) · 1 = çiz · 2 = tek piksel
   */
  _elemeKarari(f, w, enKucuk) {
    const g = f.geometry;
    if (!g) return 1;
    // Sığan kutu tek çıkışta değerlendirilir; kapanış (closure) kurulmaz —
    // bu işlev kare başına yüz binlerce kez çağrılıyor.
    let nx, ny, xx, xy, tam = false;
    switch (f.type) {
      case 'point':
      case 'image':
        tam = true;                                 // küçülseler de tam çizilir (sembol boyu ekran pikseli)
        break;

      case 'line':
        if (g.x1 < g.x2) { nx = g.x1; xx = g.x2; } else { nx = g.x2; xx = g.x1; }
        if (g.y1 < g.y2) { ny = g.y1; xy = g.y2; } else { ny = g.y2; xy = g.y1; }
        break;

      case 'circle':
      case 'arc':                                   // yay için tam çember kutusu — güvenli taraf
        nx = g.cx - g.radius; xx = g.cx + g.radius;
        ny = g.cy - g.radius; xy = g.cy + g.radius;
        break;

      case 'rectangle':
        nx = Math.min(g.x, g.x + g.width);  xx = Math.max(g.x, g.x + g.width);
        ny = Math.min(g.y, g.y + g.height); xy = Math.max(g.y, g.y + g.height);
        break;

      case 'polyline':
      case 'polygon': {
        const pts = g.points;
        if (!pts || !pts.length) return 1;
        nx = Infinity; ny = Infinity; xx = -Infinity; xy = -Infinity;
        let enKavis = 0;
        for (let i = 0; i < pts.length; i++) {
          const p = pts[i];
          if (p.x < nx) nx = p.x;
          if (p.x > xx) xx = p.x;
          if (p.y < ny) ny = p.y;
          if (p.y > xy) xy = p.y;
          const kb = p.bulge < 0 ? -p.bulge : p.bulge;
          if (kb > enKavis) enKavis = kb;
        }
        // Kavisli kenar köşe kutusundan taşar. Elemede KESİN kutu gerekmez, yalnız
        // küçük olmayan kutu gerekir: kirişten sapma en çok |bulge|·kiriş/2, kiriş de
        // kutu köşegeninden uzun olamaz. Kenar başına yay çözmek (getBounds yolu)
        // 37.230 alanlı çizimde kare başına 56 ms yiyordu; bu tek taramayla biter.
        if (enKavis) {
          const tasma = enKavis * ((xx - nx) + (xy - ny)) / 2;
          nx -= tasma; ny -= tasma; xx += tasma; xy += tasma;
        }
        break;
      }

      case 'text': {
        // Yazının gerçek kutusu (satır bölme, dönme, hizalama) pahalı. Elemede
        // dayanak noktası çevresinde ÜST SINIR yarıçapı yeter: bütün köşeler bu
        // dairenin içindedir, dolayısıyla yazı asla yanlışlıkla elenmez.
        const t = String(g.text || '');
        const st = f.style || {};
        const h = st.fontSize || 2.5;
        let satir = 1;
        if (t.indexOf('\n') >= 0) for (let i = 0; i < t.length; i++) if (t.charCodeAt(i) === 10) satir++;
        const r = h * 0.62 * t.length * (st.squeeze || 1) + h + (satir - 1) * h * (5 / 3) * (st.lineSpacing || 1);
        nx = g.x - r; xx = g.x + r; ny = g.y - r; xy = g.y + r;
        break;
      }

      default: {                                    // eğri ve bilinmeyen türler
        const b = f.getBounds();
        if (!b) return 1;
        nx = b.minX; ny = b.minY; xx = b.maxX; xy = b.maxY;
      }
    }

    if (tam) {                                      // nokta / resim: yalnız pencere elemesi
      const b = f.getBounds();
      if (!b) return 1;
      return (b.maxX < w.minX || b.minX > w.maxX || b.maxY < w.minY || b.minY > w.maxY) ? 0 : 1;
    }
    if (xx < w.minX || nx > w.maxX || xy < w.minY || ny > w.maxY) return 0;
    return (xx - nx <= enKucuk && xy - ny <= enKucuk) ? 2 : 1;
  }

  /** Bir piksele sığan nesne: yol kurmadan tek piksel boyanır. */
  _tekPiksel(ctx, vp, f, layer) {
    const g = f.geometry;
    const x = g.x !== undefined ? g.x : (g.x1 !== undefined ? g.x1 : (g.cx !== undefined ? g.cx
            : (g.points && g.points.length ? g.points[0].x : (g.controlPoints && g.controlPoints.length ? g.controlPoints[0].x : undefined))));
    if (x === undefined) return;
    const y = g.y !== undefined ? g.y : (g.y1 !== undefined ? g.y1 : (g.cy !== undefined ? g.cy
            : (g.points && g.points.length ? g.points[0].y : (g.controlPoints && g.controlPoints.length ? g.controlPoints[0].y : 0))));
    const p = vp.worldToScreen(x, y);
    const renk = f.selected ? this.selColor : this._zeminRengi((f.style && f.style.color) || layer.color);
    if (renk !== this._sonPikselRenk) { ctx.fillStyle = renk; this._sonPikselRenk = renk; }
    ctx.fillRect(p.x, p.y, 1, 1);
  }

  // --- Düzenleme tutamaçları ---
  // Dolu kare = köşe/uç · içi boş kare = kenar ortası (yeni köşe)
  // Daire = merkez (taşı) · Eşkenar dörtgen = yarıçap / açı
  _drawGrips(ctx, vp, grips) {
    ctx.setLineDash([]);
    ctx.lineWidth = 1.5;

    for (const g of grips) {
      const p = vp.worldToScreen(g.x, g.y);
      const active = g.active || g.hover;
      const size = active ? 6 : 4.5;

      ctx.strokeStyle = active ? this.gripActiveColor : this.gripColor;
      ctx.fillStyle = active ? this.gripActiveColor : this.gripFillColor;

      ctx.beginPath();
      switch (g.kind) {
        case 'center':
          ctx.arc(p.x, p.y, size, 0, Math.PI * 2);
          break;
        case 'radius':
        case 'angle':
          ctx.moveTo(p.x, p.y - size);
          ctx.lineTo(p.x + size, p.y);
          ctx.lineTo(p.x, p.y + size);
          ctx.lineTo(p.x - size, p.y);
          ctx.closePath();
          break;
        case 'edge':
          // İçi boş: henüz köşe değil, sürüklenince oluşur
          ctx.rect(p.x - size + 1, p.y - size + 1, (size - 1) * 2, (size - 1) * 2);
          ctx.stroke();
          continue;
        default:
          ctx.rect(p.x - size, p.y - size, size * 2, size * 2);
          break;
      }
      ctx.fill();
      ctx.stroke();
    }
  }

  /**
   * TARAMA ÇİZİMİ (DWG/DXF HATCH — 25.09.2026).
   * properties.tarama = { kati, desen, cizgiler:[{aci, x, y, dx, dy, tire:[]}],
   *                       donme (rad), carpan }
   * geometry.points = dış sınır (kavisli olabilir), geometry.halkalar = delikler.
   * Katı dolgu çift-tek kuralıyla doldurulur (delikler boş kalır). Desenli
   * taramada sınır KIRPMA olarak kullanılır ve her desen çizgisi ailesi çizim
   * biriminde (metre) çizilir: yakınlaştırınca AutoCAD'deki gibi seyrekleşir.
   * Aralık ekranda 1,5 pikselden sıksa çizgiler yerine soluk dolgu basılır.
   */
  _taramaCiz(ctx, vp, feature, color) {
    const g = feature.geometry, t = feature.properties.tarama;
    const halka = (pts) => {
      if (!pts || pts.length < 2) return;
      const ilk = vp.worldToScreen(pts[0].x, pts[0].y);
      ctx.moveTo(ilk.x, ilk.y);
      for (let i = 0; i < pts.length; i++) {
        const p1 = pts[i], p2 = pts[(i + 1) % pts.length];
        const arc = p1.bulge && HaritaCAD.Geometry.bulgeToArc ? HaritaCAD.Geometry.bulgeToArc(p1, p2, p1.bulge) : null;
        if (arc) {
          const sc = vp.worldToScreen(arc.cx, arc.cy);
          ctx.arc(sc.x, sc.y, arc.radius * vp.zoom, -arc.startAngle, -arc.endAngle, arc.counterClockwise);
        } else {
          const s = vp.worldToScreen(p2.x, p2.y);
          ctx.lineTo(s.x, s.y);
        }
      }
      ctx.closePath();
    };
    const yol = () => { ctx.beginPath(); halka(g.points); for (const h of (g.halkalar || [])) halka(h); };
    const renk = feature.selected ? this.selColor : color;
    ctx.save();
    ctx.setLineDash([]);
    const cizgiler = (!t.kati && Array.isArray(t.cizgiler)) ? t.cizgiler : [];
    if (t.maske) {
      // WIPEOUT: arkasını zemin rengiyle örter (seçiliyken hafif görünür)
      yol();
      ctx.fillStyle = this.bgColor || '#0a0e14';
      if (feature.selected) ctx.globalAlpha *= 0.6;
      ctx.fill('evenodd');
    } else if (t.kati || !cizgiler.length) {
      yol();
      ctx.fillStyle = renk;
      if (!t.kati) ctx.globalAlpha *= 0.25;                 // deseni bilinmeyen tarama: soluk dolgu
      ctx.fill('evenodd');
    } else {
      yol();
      ctx.clip('evenodd');
      ctx.strokeStyle = renk;
      ctx.lineWidth = feature.selected ? 1.5 : 1;
      // Taramanın dünya kutusu
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const p of g.points) { if (p.x < x0) x0 = p.x; if (p.x > x1) x1 = p.x; if (p.y < y0) y0 = p.y; if (p.y > y1) y1 = p.y; }
      // Ekran dışını boşuna çizme: görünür pencereyle kesiştir
      const gv = vp.getVisibleBounds();
      x0 = Math.max(x0, gv.minX); y0 = Math.max(y0, gv.minY); x1 = Math.min(x1, gv.maxX); y1 = Math.min(y1, gv.maxY);
      if (x1 > x0 && y1 > y0) {
        const kose = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
        const don = t.donme || 0, carp = t.carpan || 1;
        const cd = Math.cos(don), sd = Math.sin(don);
        let soluk = false;
        for (const c of cizgiler) {
          const aci = (c.aci || 0) + don;
          const ux = Math.cos(aci), uy = Math.sin(aci), nx = -uy, ny = ux;
          const odx = ((c.dx || 0) * cd - (c.dy || 0) * sd) * carp, ody = ((c.dx || 0) * sd + (c.dy || 0) * cd) * carp;
          const aralik = odx * nx + ody * ny;
          if (!(Math.abs(aralik) * vp.zoom >= 1.5)) { soluk = true; continue; }
          const bx = c.x || 0, by = c.y || 0;
          let pMin = Infinity, pMax = -Infinity;
          for (const [x, y] of kose) { const v = (x - bx) * nx + (y - by) * ny; if (v < pMin) pMin = v; if (v > pMax) pMax = v; }
          let k0 = Math.floor(pMin / aralik), k1 = Math.ceil(pMax / aralik);
          if (k0 > k1) { const s = k0; k0 = k1; k1 = s; }
          if (k1 - k0 > 6000) { soluk = true; continue; }
          // Kesik deseni (çizim biriminde): + çizgi, − boşluk, 0 nokta
          const tire = (c.tire || []).map(v => v * carp);
          const desen = [];
          let desenBoy = 0;
          for (const v of tire) {
            const px = v === 0 ? 0.6 : Math.abs(v) * vp.zoom;
            // Canvas deseni çizgi/boşluk sırasıyla ister
            if ((desen.length % 2 === 0) !== (v >= 0)) desen.push(0);
            desen.push(Math.max(0.6, px));
            desenBoy += Math.abs(v);
          }
          if (desen.length % 2 === 1) desen.push(0);
          // Desen eşiği de aynı ölçüyle: baskıda kesikli tarama düz çizgiye dönüyordu
          const kesikli = desen.length > 0 && desenBoy * vp.zoom * this._esikCarpani >= 2;
          ctx.setLineDash(kesikli ? desen : []);
          ctx.beginPath();
          for (let k = k0; k <= k1; k++) {
            const px = bx + k * odx, py = by + k * ody;
            let tMin = Infinity, tMax = -Infinity;
            for (const [x, y] of kose) { const v = (x - px) * ux + (y - py) * uy; if (v < tMin) tMin = v; if (v > tMax) tMax = v; }
            const a = vp.worldToScreen(px + ux * tMin, py + uy * tMin);
            const b = vp.worldToScreen(px + ux * tMax, py + uy * tMax);
            if (kesikli) {
              // Desenin evresi çizginin taban noktasından başlar
              ctx.stroke();
              ctx.beginPath();
              ctx.lineDashOffset = -(((tMin % desenBoy) + desenBoy) % desenBoy) * vp.zoom;
            }
            ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y);
          }
          ctx.stroke();
        }
        if (soluk) {                                          // çok sık desen: soluk dolgu
          ctx.setLineDash([]);
          yol();
          ctx.fillStyle = renk;
          ctx.globalAlpha *= 0.3;
          ctx.fill('evenodd');
        }
      }
    }
    ctx.restore();
    // Seçiliyken sınır görünsün
    if (feature.selected) {
      ctx.save();
      ctx.setLineDash([4, 3]);
      ctx.strokeStyle = this.selColor;
      ctx.lineWidth = 1;
      yol();
      ctx.stroke();
      ctx.restore();
    }
  }

  /**
   * ZEMİNE GÖRE OKUNUR RENK (Netcad/AutoCAD davranışı).
   * Netcad beyaz kağıt üstünde çalışır; oradaki SİYAH nesneler koyu ekranda
   * görünmez oluyordu (TIR_KANALİZASYON.NCZ: renk 16'lı KANALİZASYON, BACAA,
   * BACASMBL, KNLKOT tabakaları koyu zeminde kayboluyordu). Siyaha çok yakın
   * renkler koyu zeminde açık, beyaza çok yakın renkler kağıtta koyu çizilir.
   * Tabakanın kendi rengi DEĞİŞMEZ — yalnız ekrana basılan renk seçilir.
   */
  /**
   * RENK MODU (Görünüm ▸ Renk Modu, Netcad: Renkli / Tek Renk (Siyah) / Gri). 20.11.2026, kullanıcı: "siyah beyaz
   * yapınca dönmüyor siyah beyaza; çıktı alırken de buradan siyah beyaz yapınca çıktı direk siyah beyaz çıkıyor".
   * Eskiden seçim kaydediliyor ama çizici hiç okumuyordu. Tek Renk: zemine karşıt tek renk (beyaz kâğıtta / açık
   * zeminde SİYAH, koyu ekran zemininde beyaz); Gri: parlaklığa göre gri ton (zeminde görünür kalacak aralıkta).
   * `renkModuZorla` (Çizdir'in kendi Renk seçimi) ekran ayarından önce gelir.
   */
  static renkModuAdi(v) {
    if (v === 'bw' || v === 'mono' || v === 'siyah') return 'tek';
    if (v === 'gray' || v === 'gri') return 'gri';
    return 'renkli';
  }

  _modRengi(renk) {
    const mod = this.renkModu;
    if (!mod || mod === 'renkli' || typeof renk !== 'string') return renk;
    const zemin = this._zeminParlak();
    if (mod === 'tek') return zemin ? '#000000' : '#ffffff';
    const rgb = HaritaCAD.Renderer.rgb(renk);
    if (!rgb) return renk;
    const p = 0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2];
    const g = Math.round(zemin ? p * 0.72 : 70 + p * 0.72);
    const h = g.toString(16).padStart(2, '0');
    return '#' + h + h + h;
  }

  /** Zemin açık mı (beyaz kâğıt / açık arka plan)? */
  _zeminParlak() {
    const rgb = HaritaCAD.Renderer.rgb(this.bgColor || '#0a0e14');
    return !!rgb && (0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2]) > 140;
  }

  /** '#rrggbb' / '#rgb' / 'rgb(r,g,b)' → [r,g,b] */
  static rgb(renk) {
    const s = String(renk || '').trim();
    let m = /^#([0-9a-f]{6})$/i.exec(s);
    if (m) { const v = parseInt(m[1], 16); return [(v >> 16) & 255, (v >> 8) & 255, v & 255]; }
    m = /^#([0-9a-f]{3})$/i.exec(s);
    if (m) return m[1].split('').map(c => parseInt(c + c, 16));
    m = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/i.exec(s);
    return m ? [+m[1], +m[2], +m[3]] : null;
  }

  /** Obje rengi: zemine uyarlama + renk modu (modsuz: Taramalar Renkli için modu atla). */
  _zeminRengi(renk, modsuz) {
    const r = this._zeminRengiHam(renk);
    return modsuz ? r : this._modRengi(r);
  }

  _zeminRengiHam(renk) {
    if (typeof renk !== 'string') return renk;
    const m = /^#([0-9a-fA-F]{6})$/.exec(renk.trim());
    if (!m) return renk;
    const v = parseInt(m[1], 16);
    const r = (v >> 16) & 255, g = (v >> 8) & 255, b = v & 255;
    const parlaklik = 0.299 * r + 0.587 * g + 0.114 * b;
    const kagit = this.bgColor === '#ffffff';
    // Yalnız nötr siyah/beyaz kalemler zemine uyarlanır. Saf mavi de düşük
    // parlaklıktadır; sarı da yüksektir ama bu renkler tabakadaki gibi kalmalı.
    const notr = Math.max(r, g, b) - Math.min(r, g, b) <= 12;
    if (notr && !kagit && parlaklik < 40) return '#e6edf3';
    if (notr && kagit && parlaklik > 215) return '#000000';
    return renk;
  }

  // --- Feature çizimi ---
  _drawFeature(ctx, vp, feature, layer, viewOptions = {}) {
    const s = feature.style || {};
    const color = this._zeminRengi(s.color || layer.color);
    const lw = s.lineWidth ?? layer.lineWidth ?? 0;
    // Canvas 0 kalınlığı kabul etmez; CAD'deki 0, ince ekran çizgisidir.
    const kalinlik = lw > 0 ? lw : 1;
    const ls = (s.lineStyle || layer.lineStyle || '').toLowerCase();
    const ps = s.pointSize || layer.pointSize;
    const vo = viewOptions;

    ctx.strokeStyle = feature.selected ? this.selColor : color;
    ctx.fillStyle = feature.selected ? this.selColor : color;

    // Kalınlık: tabakada "ölçekten bağımsız sabit piksel" varsa o; "Kalınlıklar
    // tabakadan" ya da Kalın Obje Çizimi açıksa tabaka/obje kalınlığı; yoksa 1 px
    // Çıktıda kalınlıklar kâğıt kalemine ölçeklenir (bkz. ciktiKalemMm)
    // KALIN OBJE ÇİZİMİ (Netcad ▸ Görünüm ▸ Kalınlık Ayarları): varsayılan AÇIK — tabakanın / objenin kalınlığı
    // çizilir; KAPATILINCA her şey ince (1 px) çizilir, objeye verilmiş kalınlık dahil (20.11.2026, kullanıcı: "tabakadan
    // kalın çizdim; kalın obje çizimi standart açık duracak, kapattığımda kalın objeler inceye dönecek, Netcad'de öyle").
    // Eskiden varsayılan kapalıydı ve objeye verilen kalınlık anahtardan bağımsız hep kalın çiziliyordu.
    if (vo.thickObjects === false) {
      ctx.lineWidth = this._kalem(feature.selected ? 2 : 1);
    } else if (layer.sabitKalinlik > 0) {
      ctx.lineWidth = this._kalem(feature.selected ? layer.sabitKalinlik + 1 : layer.sabitKalinlik);
    } else {
      ctx.lineWidth = this._kalem(feature.selected ? kalinlik + 1 : kalinlik);
    }

    // Çizgi tipi: Semboloji (js/semboloji.js) kesik deseni + işaretler/çift çizgi.
    // sem null değilse geometri çizildikten sonra susle() ile işaretler eklenir.
    const Sem = HaritaCAD.Semboloji;
    let sem = null;
    if (Sem) sem = Sem.hazirla(ctx, s.lineStyle || layer.lineStyle, s.hatOlcek);
    else if (ls === 'dashed') ctx.setLineDash([8, 4]);
    else if (ls === 'dotted') ctx.setLineDash([2, 4]);
    else if (ls === 'dashdot') ctx.setLineDash([12, 4, 3, 4]);
    else if (ls === 'center') ctx.setLineDash([16, 4, 4, 4]);
    else ctx.setLineDash([]);
    const susle = (noktalar, kapali) => { if (sem) Sem.susle(ctx, noktalar, sem, kapali); };
    const cemberNoktalari = (sc, r, a0, a1) => {
      const n = Math.max(12, Math.min(180, Math.round(Math.abs(a1 - a0) * r / 6)));
      const q = [];
      for (let i = 0; i <= n; i++) { const a = a0 + (a1 - a0) * i / n; q.push({ x: sc.x + r * Math.cos(a), y: sc.y + r * Math.sin(a) }); }
      return q;
    };

    const g = feature.geometry;
    switch (feature.type) {
      case 'point': {
        const sp = vp.worldToScreen(g.x, g.y);
        const pr = feature.properties;
        if (pr && pr.sembol) {
          // NETCAD SEMBOLÜ (NCZ tür 6) — kurulu Netcad'in kütüphanesinden GERÇEK şekli
          // (js/ncs.js). Ölçek boy × genislik/32; glifin Y ekseni sembol açısı yönünde
          // (1.564 NCZ'deki döndürülmüş sembollerin sınır kutularıyla doğrulandı).
          const NCS = HaritaCAD.NCS;
          const glif = NCS && pr.sembolKut != null ? NCS.glif(pr.sembolKut, pr.sembolNo) : null;
          if (NCS && pr.sembolKut && !glif) NCS.yukle(pr.sembolKut);
          if (glif) {
            ctx.save();
            ctx.setLineDash([]);
            ctx.strokeStyle = feature.selected ? this.selColor : color;
            ctx.lineWidth = this._kalem(feature.selected ? 2 : 1.2);
            NCS.ciz(ctx, glif, (x, y) => vp.worldToScreen(x, y), { x: g.x, y: g.y },
                    NCS.olcek(glif, pr.sembolBoy), pr.sembolAci || 0);
            ctx.restore();
            break;
          }
          // Kütüphane yoksa/yüklenmediyse: kutu boyunda genel işaret (çember + artı).
          const kutu = pr.sembolKutu || { x: (pr.sembolBoy || 1) * 3, y: (pr.sembolBoy || 1) * 3 };
          const rx = Math.abs(vp.worldToScreen(g.x + kutu.x / 2, g.y).x - sp.x);
          const ry = Math.abs(vp.worldToScreen(g.x, g.y + kutu.y / 2).y - sp.y);
          const r = Math.max(2.5, Math.min(rx || 0, ry || 0) * 0.72);
          ctx.save();
          ctx.strokeStyle = feature.selected ? this.selColor : color;
          ctx.lineWidth = this._kalem(feature.selected ? 2 : 1.2);
          ctx.beginPath(); ctx.arc(sp.x, sp.y, r, 0, Math.PI * 2); ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(sp.x - r, sp.y); ctx.lineTo(sp.x + r, sp.y);
          ctx.moveTo(sp.x, sp.y - r); ctx.lineTo(sp.x, sp.y + r);
          ctx.stroke();
          ctx.restore();
          break;
        }
        this._drawPointSymbol(ctx, sp.x, sp.y, ps, feature.selected, color, layer.noktaBuyuklugu);

        const ptName = feature.name || (feature.properties && feature.properties.name) || g.name;
        const ptZ = (g.z !== undefined && g.z !== null) ? g.z : (feature.properties && (feature.properties.z ?? feature.properties.Z));
        const ptCode = (feature.properties && (feature.properties.code || feature.properties.K)) || g.code;

        // ── ÖLÇÜ NOKTASI GÖSTERİMİ (Netcad düzeni) ──────────────────────
        // Nokta NO ÜSTTE sarı, KOT ALTTA kırmızı, ikisi de noktaya göre
        // YATAYDA ORTALI. Haritacılık standardı budur: sağa kaçık yazılar
        // yoğun ölçüde birbirine giriyordu, ortalı düzen okunur kalıyor.
        // Beyaz kağıtta (Çizdir) sarı okunmuyor: koyu altın / koyu kırmızı
        const kagit = this.bgColor === '#ffffff';
        const noRenk  = this._modRengi(kagit ? '#7a5a00' : '#ffd400');   // nokta numarası — sarı
        const kotRenk = this._modRengi(kagit ? '#b3001b' : '#ff2d2d');   // kot — kırmızı

        if (s.showPointLabels !== false && vo.showPointNames !== false && layer.noktaAdlari !== false && ptName) {
          ctx.save();
          ctx.font = '11px "JetBrains Mono", sans-serif';
          ctx.fillStyle = feature.selected ? this.selColor : noRenk;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'bottom';
          ctx.fillText(String(ptName), sp.x, sp.y - ps - 3);
          ctx.restore();
        }

        // z = 0 olan kayıtlar 'kot bilgisi yok' demektir (NCZ içe aktarımında
        // sık); her noktanın altına 0.000 yazmak ekranı çöpe çevirir.
        if (s.showPointLabels !== false && vo.showPointElevations !== false && layer.noktaKotlari !== false && ptZ !== undefined && ptZ !== null && Number(ptZ) !== 0) {
          ctx.save();
          ctx.font = '11px "JetBrains Mono", sans-serif';
          ctx.fillStyle = feature.selected ? this.selColor : kotRenk;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'top';
          ctx.fillText(Number(ptZ).toFixed(3), sp.x, sp.y + ps + 3);
          ctx.restore();
        }

        // Nokta kodu varsa sağa yazılır (numara/kot yerini kapmasın)
        if (vo.showPointCodes && layer.noktaKodlari !== false && ptCode) {
          ctx.save();
          ctx.font = '10px "JetBrains Mono", sans-serif';
          ctx.fillStyle = feature.selected ? this.selColor : '#9ca3af';
          ctx.textAlign = 'left';
          ctx.textBaseline = 'middle';
          ctx.fillText(String(ptCode), sp.x + ps + 5, sp.y);
          ctx.restore();
        }
        break;
      }
      case 'line': {
        const x1 = g.x1 !== undefined ? g.x1 : (g.points && g.points[0] ? g.points[0].x : 0);
        const y1 = g.y1 !== undefined ? g.y1 : (g.points && g.points[0] ? g.points[0].y : 0);
        const x2 = g.x2 !== undefined ? g.x2 : (g.points && g.points[1] ? g.points[1].x : 0);
        const y2 = g.y2 !== undefined ? g.y2 : (g.points && g.points[1] ? g.points[1].y : 0);
        const s1 = vp.worldToScreen(x1, y1);
        const s2 = vp.worldToScreen(x2, y2);
        // Uç sembollü çizgi tipinde hat bitişten "son boşluk" kadar önce biter (bkz. polyline)
        const uclu = sem && sem.metrik && sem.metrik.uclar ? sem : null;
        const s2k = uclu ? Sem.sonuKirp([s1, s2], sem) : [s1, s2];
        ctx.beginPath(); ctx.moveTo(s1.x, s1.y); if (s2k.length > 1) ctx.lineTo(s2k[1].x, s2k[1].y); ctx.stroke();
        susle([s1, s2], false);
        if (uclu) Sem.uclariCiz(ctx, [s1, s2], sem);

        // Çizgi Kotu / Uzunluk
        if (vo.showLineElevations) {
          const mid = HaritaCAD.Geometry.midpoint({x: x1, y: y1}, {x: x2, y: y2});
          const sm = vp.worldToScreen(mid.x, mid.y);
          const len = HaritaCAD.Geometry.distance({x: x1, y: y1}, {x: x2, y: y2});
          ctx.save();
          ctx.font = '10px "JetBrains Mono", sans-serif';
          ctx.fillStyle = '#a855f7';
          ctx.textAlign = 'center';
          ctx.fillText(len.toFixed(2) + 'm', sm.x, sm.y - 4);
          ctx.restore();
        }

        if (feature.selected) {
          this._drawHandle(ctx, s1.x, s1.y);
          this._drawHandle(ctx, s2.x, s2.y);
        }
        break;
      }
      case 'spline': {
        const pts=HaritaCAD.Spline.sample(g,.25/(vp.zoom*(vp.dpr||1)));
        ctx.beginPath();pts.forEach((p,i)=>{const s=vp.worldToScreen(p.x,p.y);if(i)ctx.lineTo(s.x,s.y);else ctx.moveTo(s.x,s.y);});ctx.stroke();
        break;
      }
      case 'polyline':
      case 'polygon': {
        const pts = g.points || [];
        if (pts.length < 2) break;
        // TARAMA (DWG/DXF HATCH): dolgu/desen, delikli; AutoCAD'deki gibi sınır çizilmez
        if (feature.type === 'polygon' && feature.properties && feature.properties.tarama) {
          this._taramaCiz(ctx, vp, feature, vo.hatchColored ? this._zeminRengi(s.color || layer.color, true) : color);
          break;
        }
        ctx.beginPath();
        const fp = vp.worldToScreen(pts[0].x, pts[0].y);
        ctx.moveTo(fp.x, fp.y);

        // Çizgi tipinin UÇ SEMBOLLERİ (Netcad StartCap / EndCap, ör. kanalizasyon hattında düğüm
        // dairesi + akış oku): hat bitişten "son boşluk" kadar önce biter (okun tabanı).
        const uclu = sem && sem.metrik && sem.metrik.uclar && feature.type === 'polyline' ? sem : null;
        const kirp = uclu && sem.metrik.uclar.sonBosluk > 0 && !pts.some(p => p.bulge);
        const count = kirp ? 0 : (feature.type === 'polygon' ? pts.length : pts.length - 1);
        if (kirp) {
          const k = Sem.sonuKirp(pts.map(p => vp.worldToScreen(p.x, p.y)), sem);
          for (let i = 1; i < k.length; i++) ctx.lineTo(k[i].x, k[i].y);
        }
        for (let i = 0; i < count; i++) {
          const p1 = pts[i];
          const p2 = pts[(i + 1) % pts.length];
          const bulge = p1.bulge || 0;

          if (bulge && HaritaCAD.Geometry.bulgeToArc) {
            const arc = HaritaCAD.Geometry.bulgeToArc(p1, p2, bulge);
            if (arc) {
              const sc = vp.worldToScreen(arc.cx, arc.cy);
              const sr = arc.radius * vp.zoom;
              ctx.arc(sc.x, sc.y, sr, -arc.startAngle, -arc.endAngle, arc.counterClockwise);
            } else {
              const sp = vp.worldToScreen(p2.x, p2.y);
              ctx.lineTo(sp.x, sp.y);
            }
          } else {
            const sp = vp.worldToScreen(p2.x, p2.y);
            ctx.lineTo(sp.x, sp.y);
          }
        }

        if (feature.type === 'polygon') {
          ctx.closePath();
          // Taramalar Renkli (Netcad): Tek Renk / Gri modunda da alan taraması kendi renginde kalır
          const fc = feature.selected ? this.selColor
            : this._zeminRengi(layer.taramaRengi || s.color || layer.color, !!vo.hatchColored);
          // Alan Taramaları (genel anahtar) ya da tabakada Katı Tarama
          if (vo.showAreaFills || layer.katiTarama) {
            const solid = (feature.properties && feature.properties.filled) || layer.katiTarama;
            ctx.save();
            ctx.fillStyle = fc;
            ctx.globalAlpha *= solid ? (layer.saydam ? 1 - (layer.saydamlik || 0) / 100 : 1) : 0.19;
            ctx.fill();
            ctx.restore();
          }
          // Tabaka Özellikleri ▸ Alan ▸ Tarama deseni
          if (layer.tarama && layer.tarama !== 'yok') {
            ctx.save();
            ctx.fillStyle = this._desen(ctx, layer.tarama, fc);
            if (layer.saydam) ctx.globalAlpha *= 1 - (layer.saydamlik || 0) / 100;
            ctx.fill();
            ctx.restore();
          }
          ctx.fillStyle = color;
        }

        // Alan Sınırları
        if (feature.type !== 'polygon' || (vo.showAreaBoundaries !== false && layer.alanSinirlari !== false)) {
          ctx.stroke();
          if (sem) susle(pts.map(p => vp.worldToScreen(p.x, p.y)), feature.type === 'polygon');
          if (uclu) Sem.uclariCiz(ctx, pts.map(p => vp.worldToScreen(p.x, p.y)), sem);
        }

        // Alan Adları
        // Veri tabanı tablosunda etiket sütunu seçildiyse (layer._vtEtiket) etiket her zaman yazılır (js/postgis.js)
        if ((vo.showAreaNames && layer.alanAdlari !== false) || layer._vtEtiket) {
          const name = feature.name || (feature.properties && feature.properties.name);
          if (name) {
            const cen = HaritaCAD.Geometry.centroid(pts);
            const sc = vp.worldToScreen(cen.x, cen.y);
            ctx.save();
            ctx.font = '11px "Inter", sans-serif';
            ctx.fillStyle = '#ffffff';
            ctx.textAlign = 'center';
            ctx.fillText(String(name), sc.x, sc.y);
            ctx.restore();
          }
        }

        if (feature.selected) {
          for (const p of pts) {
            const sp = vp.worldToScreen(p.x, p.y);
            this._drawHandle(ctx, sp.x, sp.y);
          }
        }
        break;
      }
      case 'circle': {
        const sc = vp.worldToScreen(g.cx, g.cy);
        const sr = g.radius * vp.zoom;
        ctx.beginPath();
        ctx.arc(sc.x, sc.y, sr, 0, Math.PI * 2);
        const fcc = feature.selected ? this.selColor : color;
        this._ipucuDolgusu(ctx, fcc);          // ekranda %7 dolgu, çıktıda içi boş
        ctx.fillStyle = fcc;
        ctx.stroke();
        if (sem) susle(cemberNoktalari(sc, sr, 0, Math.PI * 2), false);
        if (feature.selected) this._drawHandle(ctx, sc.x, sc.y);
        break;
      }
      case 'rectangle': {
        const pts = feature.getPoints();
        ctx.beginPath();
        const c0 = vp.worldToScreen(pts[0].x, pts[0].y);
        ctx.moveTo(c0.x, c0.y);
        for (let i = 1; i < 4; i++) {
          const ci = vp.worldToScreen(pts[i].x, pts[i].y);
          ctx.lineTo(ci.x, ci.y);
        }
        ctx.closePath();
        const fcr = feature.selected ? this.selColor : color;
        this._ipucuDolgusu(ctx, fcr);          // ekranda %7 dolgu, çıktıda içi boş
        ctx.fillStyle = fcr;
        ctx.stroke();
        if (sem) susle(pts.map(p => vp.worldToScreen(p.x, p.y)), true);
        if (feature.selected) {
          for (const p of pts) {
            const sp = vp.worldToScreen(p.x, p.y);
            this._drawHandle(ctx, sp.x, sp.y);
          }
        }
        break;
      }
      case 'arc': {
        const sa = vp.worldToScreen(g.cx, g.cy);
        const sra = g.radius * vp.zoom;
        ctx.beginPath();
        ctx.arc(sa.x, sa.y, sra, -g.endAngle, -g.startAngle);
        ctx.stroke();
        if (sem) {
          let a1 = -g.startAngle, a0 = -g.endAngle;
          while (a1 < a0) a1 += Math.PI * 2;
          susle(cemberNoktalari(sa, sra, a0, a1), false);
        }
        if (feature.selected) this._drawHandle(ctx, sa.x, sa.y);
        break;
      }
      case 'image': {
        // Altlık resim: dünya koordinatlarında sol-alt köşe + genişlik/yükseklik.
        // Görsel, nesne üzerinde _img olarak tutulur; proje yeniden açıldığında
        // geometry.src (data URI) üzerinden bir kez yüklenir.
        let im = feature._img;
        if (!im && g.src) {
          im = new Image();
          im.onload = () => { feature._img = im; if (this.app) this.app.requestRender(); };
          im.src = g.src;
          feature._img = null;                 // yükleme bitene kadar çizme
          break;
        }
        if (!im || !im.width) break;
        if (g.aci) {
          // DÖNDÜRÜLMÜŞ RESİM (DWG IMAGE): (x,y) sol-alt köşe, genişlik açı yönünde
          const o = vp.worldToScreen(g.x, g.y);
          const w = g.width * vp.zoom, h = g.height * vp.zoom;
          ctx.save();
          ctx.globalAlpha = (s.opacity != null ? s.opacity : 1);
          ctx.translate(o.x, o.y);
          ctx.rotate(-g.aci);
          ctx.drawImage(im, 0, -h, w, h);
          if (feature.selected) { ctx.strokeStyle = this.selColor; ctx.lineWidth = 1.5; ctx.setLineDash([5, 4]); ctx.strokeRect(0, -h, w, h); }
          ctx.restore();
          break;
        }
        const sa = vp.worldToScreen(g.x, g.y + g.height);   // sol-üst
        const sb = vp.worldToScreen(g.x + g.width, g.y);    // sağ-alt
        ctx.save();
        ctx.globalAlpha = (s.opacity != null ? s.opacity : 1);
        ctx.drawImage(im, sa.x, sa.y, sb.x - sa.x, sb.y - sa.y);
        ctx.restore();
        if (feature.selected) {
          ctx.save();
          ctx.strokeStyle = this.selColor; ctx.lineWidth = 1.5;
          ctx.setLineDash([5, 4]);
          ctx.strokeRect(sa.x, sa.y, sb.x - sa.x, sb.y - sa.y);
          ctx.restore();
        }
        break;
      }

      case 'text': {
        const txt = g.text || (feature.properties && feature.properties.text) || '';
        if (!txt) break;
        // Boyu 0 olan yazı (NCZ'de atıksu düğüm işaretçisi "NM@BC44" vb.) — Netcad çizmez
        if (s.fontSize === 0) break;

        const worldHeight = s.fontSize || 2.5;
        // Tabaka ▸ Ölçek ▸ "Yazı boyları sabit": ölçekten bağımsız piksel boyu
        const px = layer.sabitYazi > 0 ? layer.sabitYazi : worldHeight * vp.zoom;
        /* OKUNURLUK EŞİĞİ — ekranda cihaz pikseli, ÇIKTIDA kâğıt ölçüsü.
           Eskiden `px < 3` idi (ekran pikseli varsayımı) ve baskıda 2,5 m'lik bir
           kot yazısı 1/5000'de 1,89 birime düşüp ATLANIYORDU; oysa kâğıtta 0,5 mm,
           gayet basılır. Kullanıcının şikâyeti birebir buydu.
           Bkz. Renderer.ciktiEnAzPx / _esikCarpani. */
        if (px * this._esikCarpani < 3) break;   // gerçekten okunamayacak kadar küçük

        const sp = vp.worldToScreen(g.x, g.y);
        const rot = (s.rotation != null) ? s.rotation : ((g.rotation != null) ? g.rotation : (feature.properties && feature.properties.rotation));

        // Yazı biçimi: kalın / italik / sıkışma / hizalama / fon / alt çizgi
        const sik = (s.squeeze > 0) ? s.squeeze : 1;
        const hiza = s.anchor || 'bl';
        const yatay = { l: 'left', c: 'center', r: 'right' }[hiza[1]] || 'left';
        const dikey = { t: 'top', m: 'middle', b: 'alphabetic' }[hiza[0]] || 'alphabetic';

        ctx.save();
        ctx.fillStyle = feature.selected ? this.selColor : color;
        // Yazı tipi: Semboloji ▸ Yazı Tipleri (style.fontFamily), yoksa varsayılan
        const aile = (s.fontFamily && HaritaCAD.Semboloji) ? HaritaCAD.Semboloji.yaziCss(s.fontFamily) : "'Inter', sans-serif";
        ctx.font = (s.italic ? 'italic ' : '') + (s.bold ? 'bold ' : '')
                 + px.toFixed(1) + 'px ' + aile;
        ctx.textAlign = yatay;
        ctx.textBaseline = dikey;

        ctx.translate(sp.x, sp.y);
        if (rot) ctx.rotate(-rot * Math.PI / 180);
        if (sik !== 1) ctx.scale(sik, 1);

        // Satırlar (kutu içi kaydırma dahil) — seçim alanı da aynısını kullanır (yaziSecimKoseleri)
        const textLines = HaritaCAD.Renderer._yaziSatirlari(ctx, txt, s, vp, sik);
        const lineStep = px * (5 / 3) * (s.lineSpacing || 1);
        const extraHeight = (textLines.length - 1) * lineStep;
        const lineOffset = dikey === 'middle' ? -extraHeight / 2 : dikey === 'alphabetic' ? -extraHeight : 0;
        const gen = Math.max(...textLines.map(line => ctx.measureText(line).width));
        const x0 = (yatay === 'center') ? -gen / 2 : (yatay === 'right' ? -gen : 0);
        const y0 = ((dikey === 'top') ? 0 : (dikey === 'middle' ? -px * 0.5 : -px * 0.8)) + lineOffset;

        if (s.background) {                    // FON: yazının arkasını kapat
          ctx.save();
          ctx.fillStyle = this.bgColor || '#0d1117';
          ctx.fillRect(x0 - px * 0.12, y0 - px * 0.05, gen + px * 0.24, px * 1.15 + extraHeight);
          ctx.restore();
          ctx.fillStyle = feature.selected ? this.selColor : color;
        }
        textLines.forEach((line, i) => ctx.fillText(line, 0, lineOffset + i * lineStep));
        if (s.underline) {
          const ay = (dikey === 'top') ? px * 1.05 : (dikey === 'middle' ? px * 0.55 : px * 0.18);
          ctx.save();
          ctx.strokeStyle = ctx.fillStyle;
          ctx.lineWidth = Math.max(1, px * 0.06);
          ctx.beginPath(); ctx.moveTo(x0, ay); ctx.lineTo(x0 + gen, ay); ctx.stroke();
          ctx.restore();
        }
        ctx.restore();

        if (feature.selected) this._drawHandle(ctx, sp.x, sp.y);
        break;
      }
    }
    ctx.setLineDash([]);
  }

  /**
   * Yazının satırları. KUTU İÇİNDE SATIR KAYDIRMA (Netcad metin kutusu, NCZ tür 15): genişlik
   * dünya biriminde; kelimeler gerçek yazı ölçüsüyle sığdığı kadar satıra dizilir. ctx'in yazı
   * tipi önceden kurulmuş olmalı. Çizim ve seçim alanı (yaziSecimKoseleri) bunu ortak kullanır.
   */
  static _yaziSatirlari(ctx, txt, s, vp, sik) {
    let satirlar = String(txt).split(/\r?\n/);
    if (s.sarGenislik > 0) {
      const enCok = s.sarGenislik * vp.zoom / sik;
      satirlar = satirlar.flatMap((satir) => {
        const kel = satir.split(/ +/), cik = [];
        let cur = '';
        for (const k of kel) {
          const aday = cur ? cur + ' ' + k : k;
          if (cur && ctx.measureText(aday).width > enCok) { cik.push(cur); cur = k; } else cur = aday;
        }
        cik.push(cur);
        return cik;
      });
    }
    return satirlar;
  }

  /**
   * YAZININ SEÇİM ALANI — ekranda GÖRÜNEN harflerin kutusu (ekran pikseli, 4 köşe).
   *
   * 03.11.2026 (kullanıcı: "çizgiyi seçmek isteyince 3 yazısını seçiyor, yakınlaşsam bile"):
   * seçim, dünya biriminde "boy × (0,62 × harf sayısı)" kutusunu kullanıyordu. Yazı ise boy
   * EM büyüklüğünde çizilir ve rakam / büyük harf em'in ancak ~%73'ünü doldurur: kutunun üst
   * dörtte biri boştu, oradan geçen çizgiye tıklanınca yazı "mesafe 0" ile kazanıyordu. Oran
   * yakınlaştırmayla değişmediği için yaklaşmak da çözmüyordu.
   *
   * Artık çizimle AYNI yerleşim (boy ya da tabakanın sabit piksel boyu, hizalama, dönme,
   * sıkışma, satır aralığı, kutu içi kaydırma, fon) ve tarayıcının ölçtüğü mürekkep sınırları
   * (actualBoundingBox*) kullanılır. Ölçülemezse (çizim bağlamı yok — Node) null: çağıran
   * yazı boyu kutusuna (Feature.yaziKoseleri) döner.
   */
  static yaziSecimKoseleri(feature, layer, vp) {
    const g = feature.geometry || {}, s = feature.style || {};
    const txt = g.text || (feature.properties && feature.properties.text) || '';
    if (!txt || typeof document === 'undefined' || !vp) return null;
    const px = layer && layer.sabitYazi > 0 ? layer.sabitYazi : (s.fontSize || 2.5) * vp.zoom;
    if (!(px > 0) || !isFinite(px)) return null;
    let ctx = Renderer._olcumBaglami;
    if (!ctx) {
      try { ctx = Renderer._olcumBaglami = document.createElement('canvas').getContext('2d'); } catch (e) { return null; }
    }
    if (!ctx || typeof ctx.measureText !== 'function') return null;
    const sik = (s.squeeze > 0) ? s.squeeze : 1, hiza = s.anchor || 'bl';
    const yatay = { l: 'left', c: 'center', r: 'right' }[hiza[1]] || 'left';
    const dikey = { t: 'top', m: 'middle', b: 'alphabetic' }[hiza[0]] || 'alphabetic';
    const aile = (s.fontFamily && HaritaCAD.Semboloji) ? HaritaCAD.Semboloji.yaziCss(s.fontFamily) : "'Inter', sans-serif";
    ctx.font = (s.italic ? 'italic ' : '') + (s.bold ? 'bold ' : '') + px.toFixed(1) + 'px ' + aile;
    ctx.textAlign = yatay;
    ctx.textBaseline = dikey;
    const satirlar = Renderer._yaziSatirlari(ctx, txt, s, vp, sik);
    const lineStep = px * (5 / 3) * (s.lineSpacing || 1), ek = (satirlar.length - 1) * lineStep;
    const lineOffset = dikey === 'middle' ? -ek / 2 : dikey === 'alphabetic' ? -ek : 0;
    let x1 = Infinity, x2 = -Infinity, y1 = Infinity, y2 = -Infinity;
    satirlar.forEach((satir, i) => {
      if (!satir.trim()) return;
      const m = ctx.measureText(satir), yb = lineOffset + i * lineStep;
      if (!isFinite(m.actualBoundingBoxAscent) || !isFinite(m.actualBoundingBoxLeft)) return;
      x1 = Math.min(x1, -m.actualBoundingBoxLeft); x2 = Math.max(x2, m.actualBoundingBoxRight);
      y1 = Math.min(y1, yb - m.actualBoundingBoxAscent); y2 = Math.max(y2, yb + m.actualBoundingBoxDescent);
    });
    if (!isFinite(x1) || !isFinite(y1)) return null;
    if (s.background) {                         // FON çiziliyorsa görünen alan odur (bkz. çizim)
      const gen = Math.max(...satirlar.map(l => ctx.measureText(l).width));
      const x0 = (yatay === 'center') ? -gen / 2 : (yatay === 'right' ? -gen : 0);
      const y0 = ((dikey === 'top') ? 0 : (dikey === 'middle' ? -px * 0.5 : -px * 0.8)) + lineOffset;
      x1 = Math.min(x1, x0 - px * 0.12); x2 = Math.max(x2, x0 + gen + px * 0.12);
      y1 = Math.min(y1, y0 - px * 0.05); y2 = Math.max(y2, y0 - px * 0.05 + px * 1.15 + ek);
    }
    const sp = vp.worldToScreen(g.x, g.y);
    const rot = (s.rotation != null) ? s.rotation : ((g.rotation != null) ? g.rotation : (feature.properties && feature.properties.rotation));
    const a = -(Number(rot) || 0) * Math.PI / 180, c = Math.cos(a), sn = Math.sin(a);
    // Çizimdeki dönüşüm: translate(sp) · rotate(-rot) · scale(sıkışma, 1)
    return [[x1, y1], [x2, y1], [x2, y2], [x1, y2]].map(([x, y]) => {
      const X = x * sik;
      return { x: sp.x + X * c - y * sn, y: sp.y + X * sn + y * c };
    });
  }

  /**
   * TARAMA DESENİ (Tabaka Özellikleri ▸ Alan). Ekran pikselinde tekrarlanan
   * küçük karo — Netcad'in desenleri de yakınlaştırmayla büyümez.
   */
  _desen(ctx, tur, renk) {
    this._desenler = this._desenler || new Map();
    const anahtar = tur + '|' + renk;
    if (this._desenler.has(anahtar)) return this._desenler.get(anahtar);
    const n = 10;
    const c = document.createElement('canvas');
    c.width = n; c.height = n;
    const g = c.getContext('2d');
    g.strokeStyle = renk; g.lineWidth = 1;
    g.beginPath();
    const dikey = () => { g.moveTo(n / 2 + 0.5, 0); g.lineTo(n / 2 + 0.5, n); };
    const yatay = () => { g.moveTo(0, n / 2 + 0.5); g.lineTo(n, n / 2 + 0.5); };
    const ileri = () => { g.moveTo(0, n); g.lineTo(n, 0); g.moveTo(-1, 1); g.lineTo(1, -1); g.moveTo(n - 1, n + 1); g.lineTo(n + 1, n - 1); };
    const geri = () => { g.moveTo(0, 0); g.lineTo(n, n); g.moveTo(n - 1, -1); g.lineTo(n + 1, 1); g.moveTo(-1, n - 1); g.lineTo(1, n + 1); };
    if (tur === 'dikey') dikey();
    else if (tur === 'yatay') yatay();
    else if (tur === 'ileri') ileri();
    else if (tur === 'geri') geri();
    else if (tur === 'izgara') { dikey(); yatay(); }
    else if (tur === 'capraz') { ileri(); geri(); }
    else if (tur === 'nokta') { g.fillStyle = renk; g.fillRect(n / 2, n / 2, 1.5, 1.5); }
    g.stroke();
    const desen = ctx.createPattern(c, 'repeat');
    this._desenler.set(anahtar, desen);
    return desen;
  }

  /**
   * EKRAN İPUCU DOLGUSU (%7 saydam) — daire ve kutunun İÇİNE tıklanabilsin,
   * boş alandan ayırt edilsin diye konur. Nesnenin KENDİ dolgusu DEĞİLDİR:
   * hiçbir tabaka/obje ayarından gelmez, koşulsuzdur.
   *
   * ÇIKTIDA KONMAZ (01.10.2026, kullanıcı: "bu sembollerin içi taralı olmasın,
   * içi taralı olunca çıktıda güzel görünmüyor"): beyaz kâğıtta açık gri bir disk
   * oluyor, baca numarası (BC3) onun üstüne biniyor ve pafta kirli görünüyordu.
   * Netcad de bu simgeleri İÇİ BOŞ basar.
   */
  /** Ekran kalınlığını çıktıda kâğıt kalemine çevirir (ekranda değişmez). */
  _kalem(px) {
    const w = px * this._kalemCarpani;
    return this.ciktiEnAzKalemPx > 0 ? Math.max(w, this.ciktiEnAzKalemPx) : w;
  }

  /* 04.11.2026 (kullanıcı, Netcad ile yan yana: "hiç düzgün açılmıyor"): ekranda da KONMAZ.
     Netcad daireyi / kutuyu içi boş çizer; %7'lik dolgu baca numarası dairelerini gri disk
     yapıyordu. İçine tıklayınca seçim zaten geometriden (icindeMi) çalışır, dolguya gerek yok. */
  _ipucuDolgusu() {}

  /**
   * ÖLÇÜ NOKTASI — İÇİ BOŞ küçük halka.
   *
   * 02.10.2026, kullanıcı: "küçük simgelerin iç taraması çıktıda simsiyah
   * gösteriyor; bunları direkt bizim programdaki gösterimde içlerinin taramasını
   * kaldıralım, böylece çıktıda da taralı görünmez." Eskiden DOLU nokta çiziliyordu;
   * beyaz kâğıtta her köşe simsiyah bir leke oluyordu. Artık ekranda da çıktıda da
   * içi boş — tek kaynak, iki yerde tutarlı (büyük daireler 01.10'da boşaltılmıştı).
   *
   * Eskiden daire+artı çiziliyordu; yoğun ölçüde ekran işaret çorbasına dönüyor ve
   * asıl bilgi olan numara/kot okunmuyordu — artı geri getirilmedi.
   * Tabaka Özellikleri ▸ Nokta ▸ Nokta Büyüklüğü verilmişse o (piksel yarıçap).
   */
  _drawPointSymbol(ctx, sx, sy, size, selected, color, tabakaBuyuklugu) {
    const c = selected ? this.selColor : color;
    // İçi boşun görünebilmesi için en az 2 px yarıçap: 1,5'te halka kapanıyordu
    const r = tabakaBuyuklugu > 0 ? tabakaBuyuklugu : Math.max(2, Math.min(size * 0.45, 2.5));
    ctx.strokeStyle = c;
    ctx.lineWidth = this._kalem(selected ? 1.6 : 1.1);
    ctx.beginPath();
    ctx.arc(sx, sy, r, 0, Math.PI * 2);
    ctx.stroke();
    // Seçiliyken belirginleşsin diye dış halka
    if (selected) {
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(sx, sy, size + 1, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  _drawHandle(ctx, sx, sy) {
    ctx.fillStyle = this.selColor;
    ctx.strokeStyle = '#0d1117';
    ctx.lineWidth = 1;
    ctx.fillRect(sx - 4, sy - 4, 8, 8);
    ctx.strokeRect(sx - 4, sy - 4, 8, 8);
  }

  // --- Önizleme ---
  _drawPreview(ctx, vp, preview) {
    ctx.strokeStyle = this.previewColor;
    ctx.fillStyle = this.previewColor;
    ctx.lineWidth = 1;
    ctx.setLineDash([5, 5]);

    switch (preview.type) {
      case 'arc': {
        const center=vp.worldToScreen(preview.cx,preview.cy);
        ctx.beginPath();ctx.arc(center.x,center.y,preview.radius*vp.zoom,-preview.endAngle,-preview.startAngle);ctx.stroke();
        for(const p of preview.points||[]){const s=vp.worldToScreen(p.x,p.y);this._dot(ctx,s.x,s.y);}
        break;
      }
      case 'line': {
        const s1 = vp.worldToScreen(preview.x1, preview.y1);
        const s2 = vp.worldToScreen(preview.x2, preview.y2);
        ctx.beginPath(); ctx.moveTo(s1.x, s1.y); ctx.lineTo(s2.x, s2.y); ctx.stroke();
        this._dot(ctx, s1.x, s1.y);
        break;
      }
      case 'polyline':
      case 'polygon': {
        if (preview.points.length < 1) break;
        ctx.beginPath();
        const f = vp.worldToScreen(preview.points[0].x, preview.points[0].y);
        ctx.moveTo(f.x, f.y);
        for (let i = 1; i < preview.points.length; i++) {
          const sp = vp.worldToScreen(preview.points[i].x, preview.points[i].y);
          ctx.lineTo(sp.x, sp.y);
        }
        if (preview.currentPoint) {
          const cp = vp.worldToScreen(preview.currentPoint.x, preview.currentPoint.y);
          ctx.lineTo(cp.x, cp.y);
        }
        if (preview.type === 'polygon') ctx.lineTo(f.x, f.y);
        ctx.stroke();
        for (const p of preview.points) {
          const sp = vp.worldToScreen(p.x, p.y);
          this._dot(ctx, sp.x, sp.y);
        }
        break;
      }
      case 'circle': {
        const sc = vp.worldToScreen(preview.cx, preview.cy);
        const sr = preview.radius * vp.zoom;
        ctx.beginPath(); ctx.arc(sc.x, sc.y, sr, 0, Math.PI * 2); ctx.stroke();
        this._dot(ctx, sc.x, sc.y);
        break;
      }
      case 'rectangle': {
        const c = [
          vp.worldToScreen(preview.x, preview.y),
          vp.worldToScreen(preview.x + preview.width, preview.y),
          vp.worldToScreen(preview.x + preview.width, preview.y + preview.height),
          vp.worldToScreen(preview.x, preview.y + preview.height)
        ];
        ctx.beginPath();
        ctx.moveTo(c[0].x, c[0].y);
        for (let i = 1; i < 4; i++) ctx.lineTo(c[i].x, c[i].y);
        ctx.closePath(); ctx.stroke();
        break;
      }
      case 'selection-box': {
        // NetCAD düzeni: PENCERE (sağa) düz çerçeve · KESEN (sola) kesik çerçeve
        const kesen = !!preview.kesen;
        ctx.setLineDash(kesen ? [6, 4] : []);
        ctx.strokeStyle = kesen ? '#3ddc84' : this.selColor;
        ctx.fillStyle = (kesen ? '#3ddc84' : this.selColor) + '15';
        ctx.fillRect(preview.sx, preview.sy, preview.sw, preview.sh);
        ctx.strokeRect(preview.sx, preview.sy, preview.sw, preview.sh);
        break;
      }
      case 'selection-polygon': {
        // Alan ile bölge seçimi — tıklanan köşeler + imleç
        const p = preview.points || [];
        if (!p.length) break;
        ctx.setLineDash([]);
        ctx.strokeStyle = '#000000';
        ctx.fillStyle = this.selColor + '15';
        ctx.beginPath();
        const s0 = vp.worldToScreen(p[0].x, p[0].y);
        ctx.moveTo(s0.x, s0.y);
        for (let i = 1; i < p.length; i++) { const s = vp.worldToScreen(p[i].x, p[i].y); ctx.lineTo(s.x, s.y); }
        if (preview.imlec) { const s = vp.worldToScreen(preview.imlec.x, preview.imlec.y); ctx.lineTo(s.x, s.y); }
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = this.bgColor === '#ffffff' ? '#000000' : '#e6edf3';
        ctx.stroke();
        break;
      }
      case 'selection-line': {
        // Doğruyu Kesenler — iki nokta arası lastik çizgi
        ctx.setLineDash([]);
        ctx.strokeStyle = '#f85149';
        ctx.lineWidth = 1.5;
        const a = vp.worldToScreen(preview.a.x, preview.a.y);
        const b = vp.worldToScreen(preview.b.x, preview.b.y);
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
        this._dot(ctx, a.x, a.y);
        break;
      }
      case 'kagit': {
        // Çizdir: kağıt (dış) ve baskı alanı (iç, kırmızı) — dönük olabilir
        const dortgen = (koseler, renk, kalin) => {
          ctx.strokeStyle = renk; ctx.lineWidth = kalin;
          ctx.beginPath();
          koseler.forEach((k, i) => { const s = vp.worldToScreen(k.x, k.y); i ? ctx.lineTo(s.x, s.y) : ctx.moveTo(s.x, s.y); });
          ctx.closePath(); ctx.stroke();
        };
        ctx.setLineDash([]);
        for (const c of (preview.kagitlar || [])) {
          dortgen(c.kagit, this.bgColor === '#ffffff' ? '#000000' : '#e6edf3', 1);
          dortgen(c.baski, '#ff3b30', 1);
          if (c.etiket) {
            const s = vp.worldToScreen(c.baski[3].x, c.baski[3].y);
            ctx.fillStyle = '#ff3b30'; ctx.font = 'bold 11px "JetBrains Mono", monospace';
            ctx.textAlign = 'left'; ctx.fillText(c.etiket, s.x + 4, s.y + 14);
          }
        }
        break;
      }
      case 'selection-circle': {
        // Daire ile bölge seçimi (Seçim Süzgeci)
        ctx.setLineDash([3, 3]);
        ctx.strokeStyle = this.selColor;
        ctx.fillStyle = this.selColor + '15';
        ctx.beginPath();
        ctx.arc(preview.cx, preview.cy, Math.max(preview.r, 0), 0, Math.PI * 2);
        ctx.fill(); ctx.stroke();
        this._dot(ctx, preview.cx, preview.cy);
        break;
      }
      case 'move': {
        // Taşıma önizlemesi
        ctx.setLineDash([4, 4]);
        ctx.strokeStyle = this.selColor + '80';
        const s1 = vp.worldToScreen(preview.fromX, preview.fromY);
        const s2 = vp.worldToScreen(preview.toX, preview.toY);
        ctx.beginPath(); ctx.moveTo(s1.x, s1.y); ctx.lineTo(s2.x, s2.y); ctx.stroke();
        this._dot(ctx, s2.x, s2.y);
        break;
      }
      case 'yol-kirmizi': {
        // Yol kırmızı kot düzenleyicisi: proje hattı, yarma/dolgu dikmeleri,
        // sürüklenebilir kırılma noktaları (boy kesit üzerinde)
        ctx.setLineDash([]);
        ctx.lineWidth = 1;
        for (const d of (preview.dikme || [])) {
          const a = vp.worldToScreen(d.x, d.y1), b = vp.worldToScreen(d.x, d.y2);
          ctx.strokeStyle = d.dolgu ? '#3fb95066' : '#f0883e66';
          ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
        }
        // Teğetler: kırılma noktalarını birleştiren kesik çizgi — tutamaçlar BUNUN üstündedir.
        if (preview.teget && preview.teget.length > 1) {
          ctx.setLineDash([6, 4]);
          ctx.strokeStyle = 'rgba(248,81,73,0.55)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          preview.teget.forEach((p, i) => {
            const s = vp.worldToScreen(p.x, p.y);
            if (i) ctx.lineTo(s.x, s.y); else ctx.moveTo(s.x, s.y);
          });
          ctx.stroke();
          ctx.setLineDash([]);
        }
        if (preview.hat && preview.hat.length > 1) {
          ctx.strokeStyle = '#f85149';
          ctx.lineWidth = 2;
          ctx.beginPath();
          preview.hat.forEach((p, i) => {
            const s = vp.worldToScreen(p.x, p.y);
            if (i) ctx.lineTo(s.x, s.y); else ctx.moveTo(s.x, s.y);
          });
          ctx.stroke();
        }
        // Düşey kurplu hattın kırılma noktası hizasındaki gerçek kotu (halka): teğetle arası e = |A|·L/8
        for (const p of (preview.kurpNokta || [])) {
          const s = vp.worldToScreen(p.x, p.y);
          ctx.strokeStyle = '#f85149';
          ctx.lineWidth = 1.5;
          ctx.beginPath(); ctx.arc(s.x, s.y, 3.5, 0, Math.PI * 2); ctx.stroke();
        }
        for (const t of (preview.tutamac || [])) {
          const s = vp.worldToScreen(t.x, t.y);
          ctx.fillStyle = t.sec ? '#ffd400' : '#f85149';
          ctx.strokeStyle = '#0d1117';
          ctx.lineWidth = 1;
          ctx.fillRect(s.x - 4, s.y - 4, 8, 8);
          ctx.strokeRect(s.x - 4, s.y - 4, 8, 8);
        }
        break;
      }
      case 'features': {
        // Gerçek obje hayaleti (kopyala, ayna, paralel önizlemesi)
        const ghostLayer = {
          color: preview.color || this.previewColor,
          lineWidth: 1, lineStyle: 'dashed', pointSize: 4, opacity: 1
        };
        for (const f of preview.features) {
          this._drawFeature(ctx, vp, f, ghostLayer);
        }
        // Paralel Çiz: gösterilen eksen (ince gri, köşeleri noktalı)
        if (preview.eksen && preview.eksen.length) {
          ctx.setLineDash([2, 4]);
          ctx.strokeStyle = '#9aa4ae';
          ctx.fillStyle = '#9aa4ae';
          ctx.lineWidth = 1;
          const ek = preview.eksen.map(p => vp.worldToScreen(p.x, p.y));
          ctx.beginPath();
          ctx.moveTo(ek[0].x, ek[0].y);
          for (let i = 1; i < ek.length; i++) ctx.lineTo(ek[i].x, ek[i].y);
          if (preview.eksenKapali) ctx.closePath();
          ctx.stroke();
          ctx.setLineDash([]);
          for (const s of ek) this._dot(ctx, s.x, s.y);
        }
        // Kaydır: referans noktasından imlece gri lastik çizgi (Netcad)
        if (preview.cizgi) {
          ctx.setLineDash([]);
          ctx.strokeStyle = '#9aa4ae';
          ctx.lineWidth = 1;
          const a = vp.worldToScreen(preview.cizgi.a.x, preview.cizgi.a.y);
          const b = vp.worldToScreen(preview.cizgi.b.x, preview.cizgi.b.y);
          ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
        }
        // Uzunluk Yazdır / Cephe Yaz / Ara Mesafe: gösterilen hat kalın kırmızı (Netcad)
        if (preview.vurgu && preview.vurgu.length) {
          ctx.setLineDash([]);
          ctx.strokeStyle = '#ff2b2b';
          ctx.lineWidth = 4;
          ctx.lineCap = 'round';
          ctx.beginPath();
          for (const [p, q] of preview.vurgu) {
            const a = vp.worldToScreen(p.x, p.y), b = vp.worldToScreen(q.x, q.y);
            ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y);
          }
          ctx.stroke();
          ctx.lineCap = 'butt';
        }
        // Hizala: hedefin hizalanan kenarından / ortasından kesik rehber çizgi (Netcad önizlemesi gibi)
        if (preview.rehber) {
          const a = vp.worldToScreen(preview.rehber.a.x, preview.rehber.a.y);
          const b = vp.worldToScreen(preview.rehber.b.x, preview.rehber.b.y);
          ctx.setLineDash([4, 4]);
          ctx.strokeStyle = '#9aa4ae';
          ctx.lineWidth = 1;
          ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
          ctx.setLineDash([]);
        }
        // Çoklu Doğru Köşesi Sil: silinecek aday köşe (kırmızı kare)
        if (preview.kose) {
          const s = vp.worldToScreen(preview.kose.x, preview.kose.y);
          ctx.setLineDash([]);
          ctx.strokeStyle = '#ff4d4d';
          ctx.lineWidth = 2;
          ctx.strokeRect(s.x - 6, s.y - 6, 12, 12);
        }
        // Varsa yardımcı eksen çizgisi (ayna ekseni)
        if (preview.axis) {
          ctx.setLineDash([10, 6]);
          ctx.strokeStyle = this.snapColor;
          ctx.lineWidth = 1;
          const a = vp.worldToScreen(preview.axis.a.x, preview.axis.a.y);
          const b = vp.worldToScreen(preview.axis.b.x, preview.axis.b.y);
          ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
        }
        break;
      }
    }
    ctx.setLineDash([]);
  }

  _dot(ctx, sx, sy) {
    ctx.beginPath();
    ctx.arc(sx, sy, 3, 0, Math.PI * 2);
    ctx.fill();
  }

  _drawAdaylar(ctx, vp, adaylar) {
    ctx.setLineDash([]);
    ctx.strokeStyle = '#ff3b30';
    ctx.lineWidth = 1;
    const s = 3;
    ctx.beginPath();
    for (const p of adaylar) {
      const sp = vp.worldToScreen(p.x, p.y);
      ctx.moveTo(sp.x - s, sp.y); ctx.lineTo(sp.x + s + 1, sp.y);
      ctx.moveTo(sp.x, sp.y - s); ctx.lineTo(sp.x, sp.y + s + 1);
    }
    ctx.stroke();
  }

  // --- Çizim hesap kılavuzları (Netcad Çizim Hesap Araçları) ---
  _drawKilavuz(ctx, vp, k) {
    ctx.save();
    const W = vp.width, H = vp.height;
    const etiket = (metin, x, y, renk) => {
      ctx.font = '11px "Segoe UI", sans-serif';
      const w = ctx.measureText(metin).width;
      ctx.fillStyle = 'rgba(255,255,255,0.88)';
      ctx.fillRect(x - 2, y - 11, w + 4, 14);
      ctx.fillStyle = renk || '#111';
      ctx.textAlign = 'left';
      ctx.fillText(metin, x, y);
    };

    // Karelaj "+" ızgarası (dX-dY'de son noktaya göreli)
    if (k.karelaj && k.karelaj.x > 0) {
      const dx = k.karelaj.x, dy = k.karelaj.y;
      if (dx * vp.zoom >= 12 && dy * vp.zoom >= 12) {
        const a = vp.screenToWorld(0, H), b = vp.screenToWorld(W, 0);
        const kok = k.karelajKok;
        const i0 = Math.floor((a.x - kok.x) / dx), i1 = Math.ceil((b.x - kok.x) / dx);
        const j0 = Math.floor((a.y - kok.y) / dy), j1 = Math.ceil((b.y - kok.y) / dy);
        if ((i1 - i0) * (j1 - j0) < 20000) {
          ctx.strokeStyle = 'rgba(120,120,120,0.8)'; ctx.lineWidth = 1; ctx.setLineDash([]);
          ctx.beginPath();
          for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
            const s = vp.worldToScreen(kok.x + i * dx, kok.y + j * dy);
            ctx.moveTo(s.x - 3, s.y); ctx.lineTo(s.x + 4, s.y);
            ctx.moveTo(s.x, s.y - 3); ctx.lineTo(s.x, s.y + 4);
          }
          ctx.stroke();
          etiket(`Karelaj: ${+dx.toFixed(3)} x ${+dy.toFixed(3)} m`, 8, H - 8, '#444');
        }
      }
    }

    // Üzerinden geçilen objenin vurgusu (açık mavi, kalın; uç kareleri, orta eşkenar dörtgenleri)
    if (k.vurgu) {
      const f = k.vurgu, g = f.geometry;
      ctx.strokeStyle = k.vurguRengi || '#00e5ff';
      ctx.lineWidth = k.vurguKalinligi || 3;
      ctx.setLineDash([]);
      ctx.beginPath();
      if (f.type === 'circle') {
        const c = vp.worldToScreen(g.cx, g.cy);
        ctx.arc(c.x, c.y, g.radius * vp.zoom, 0, Math.PI * 2);
      } else {
        for (const sg of f.getSegments()) {
          const a = vp.worldToScreen(sg.a.x, sg.a.y), b = vp.worldToScreen(sg.b.x, sg.b.y);
          ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y);
        }
      }
      ctx.stroke();
      const sgs = f.getSegments();
      if (sgs.length && sgs.length <= 200) {
        ctx.lineWidth = 1; ctx.strokeStyle = '#000'; ctx.fillStyle = k.vurguRengi || '#00e5ff';
        for (const sg of sgs) {
          for (const p of [sg.a, sg.b]) {
            const s = vp.worldToScreen(p.x, p.y);
            ctx.fillRect(s.x - 3, s.y - 3, 7, 7); ctx.strokeRect(s.x - 3, s.y - 3, 7, 7);
          }
          const m = vp.worldToScreen((sg.a.x + sg.b.x) / 2, (sg.a.y + sg.b.y) / 2);
          ctx.beginPath();
          ctx.moveTo(m.x, m.y - 4); ctx.lineTo(m.x + 4, m.y); ctx.lineTo(m.x, m.y + 4); ctx.lineTo(m.x - 4, m.y);
          ctx.closePath(); ctx.fill(); ctx.stroke();
        }
      }
    }

    // Yardımcı eksenler: kesik çizgi (kilitliyse kırmızı, düz)
    const eksenCiz = (e, renk, kesik) => {
      const a = vp.worldToScreen(e.a.x, e.a.y);
      const L = (W + H) * 2;
      const ux = e.yon.x, uy = -e.yon.y;                  // ekran y aşağı
      ctx.strokeStyle = renk; ctx.lineWidth = 1; ctx.setLineDash(kesik ? [6, 4] : []);
      ctx.beginPath();
      ctx.moveTo(e.isin ? a.x : a.x - ux * L, e.isin ? a.y : a.y - uy * L);
      ctx.lineTo(a.x + ux * L, a.y + uy * L);
      ctx.stroke();
    };
    if (k.dikEksen) eksenCiz(k.dikEksen, '#2e7d32', true);
    if (k.eksen) for (const e of k.eksen) eksenCiz(e, k.kilitli ? '#e53935' : '#1e88e5', !k.kilitli);
    ctx.setLineDash([]);
    if (k.eksen && k.imlec) {
      const s = vp.worldToScreen(k.imlec.x, k.imlec.y);
      ctx.fillStyle = '#e53935';
      ctx.beginPath(); ctx.arc(s.x, s.y, 3.5, 0, Math.PI * 2); ctx.fill();
      etiket(k.kilitli ? 'Eksen kilitli (CTRL + SHIFT çözer)' : 'Kilitlemek için CTRL + SHIFT tuşlarına basın...', s.x + 14, s.y + 26, '#333');
    }

    // Referans ve imleç arasında açı / uzunluk / dX-dY / eğim kılavuzu
    const ref = k.ref, im = k.imlec;
    if (ref && im) {
      const r = vp.worldToScreen(ref.x, ref.y), s = vp.worldToScreen(im.x, im.y);
      const dxW = im.x - ref.x, dyW = im.y - ref.y, L = Math.hypot(dxW, dyW);
      if (L * vp.zoom > 4) {
        const semt = HaritaCAD.semtGrad ? HaritaCAD.semtGrad(ref, im) : 0;
        const eksende = !!(k.eksen && k.eksen.some(e => e.tur === 'aci'));
        const renk = eksende ? '#e53935' : '#1565c0';
        if (k.kipA === 'aci' || k.kipA === 'sapma' || k.kipA === 'egim') {
          // Kuzey çizgisi ve açı yayı (kuzeyden, saat yönünün tersine)
          const R = Math.min(60, Math.max(24, Math.hypot(s.x - r.x, s.y - r.y) / 3));
          ctx.strokeStyle = 'rgba(90,90,90,0.8)'; ctx.lineWidth = 1; ctx.setLineDash([3, 3]);
          ctx.beginPath(); ctx.moveTo(r.x, r.y); ctx.lineTo(r.x, r.y - R - 10); ctx.stroke();
          ctx.setLineDash([]);
          const aci = (400 - semt) % 400;
          const bas = -Math.PI / 2, son = bas - aci * Math.PI / 200;   // canvas: negatif = saat yönü tersi
          ctx.strokeStyle = renk; ctx.lineWidth = 1.5;
          ctx.beginPath(); ctx.arc(r.x, r.y, R, bas, son, true); ctx.stroke();
          const orta = (bas + son) / 2;
          if (k.kipA === 'aci') etiket(`${aci.toFixed(4)} grad`, r.x + Math.cos(orta) * (R + 8), r.y + Math.sin(orta) * (R + 8), renk);
          else if (k.kipA === 'egim') etiket(`${L.toFixed(2)} m`, r.x + Math.cos(orta) * (R + 8), r.y + Math.sin(orta) * (R + 8), renk);
          // Uzunluk etiketi doğrunun ortasında
          const mx = (r.x + s.x) / 2, my = (r.y + s.y) / 2;
          if (k.kipA !== 'egim') etiket(`${L.toFixed(2)} m`, mx + 8, my - 6, '#111');
          else etiket(`${L.toFixed(2)} m / ${k.egimZ != null ? 'Z0 ' + k.egimZ.toFixed(2) : ''} yüzde eğim`, mx + 8, my - 6, '#111');
          if (k.kipA === 'sapma') etiket(`Semt ${semt.toFixed(4)} grad`, mx + 8, my + 10, '#555');
          // İmleçten öteye kesik uzantı
          const ux = (s.x - r.x), uy = (s.y - r.y), n = Math.hypot(ux, uy) || 1;
          ctx.strokeStyle = 'rgba(90,90,90,0.7)'; ctx.setLineDash([5, 4]); ctx.lineWidth = 1;
          ctx.beginPath(); ctx.moveTo(s.x, s.y); ctx.lineTo(s.x + ux / n * 80, s.y + uy / n * 80); ctx.stroke();
          ctx.setLineDash([]);
        }
        if (k.kipB === 'dxdy') {
          // dY (doğu) ve dX (kuzey) bacakları
          const kose = vp.worldToScreen(im.x, ref.y);
          ctx.strokeStyle = '#6a1b9a'; ctx.lineWidth = 1; ctx.setLineDash([4, 3]);
          ctx.beginPath(); ctx.moveTo(r.x, r.y); ctx.lineTo(kose.x, kose.y); ctx.lineTo(s.x, s.y); ctx.stroke();
          ctx.setLineDash([]);
          etiket(`dY ${dxW.toFixed(2)}`, (r.x + kose.x) / 2 - 20, kose.y + 16, '#6a1b9a');
          etiket(`dX ${dyW.toFixed(2)}`, kose.x + 6, (kose.y + s.y) / 2, '#6a1b9a');
        }
      }
      // Referans işareti
      ctx.strokeStyle = k.refSeciliyor ? '#e53935' : '#1565c0'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(r.x, r.y, 5, 0, Math.PI * 2); ctx.stroke();
    }

    // Yardımcı araçta gösterilen noktalar
    if (k.yardimci && k.yardimci.length) {
      ctx.strokeStyle = '#ff6d00'; ctx.lineWidth = 1.5;
      ctx.beginPath();
      k.yardimci.forEach((p, i) => {
        const s = vp.worldToScreen(p.x, p.y);
        if (i) ctx.lineTo(s.x, s.y); else ctx.moveTo(s.x, s.y);
      });
      ctx.stroke();
      ctx.fillStyle = '#ff6d00';
      for (const p of k.yardimci) {
        const s = vp.worldToScreen(p.x, p.y);
        ctx.beginPath(); ctx.arc(s.x, s.y, 4, 0, Math.PI * 2); ctx.fill();
      }
    }
    ctx.restore();
  }

  // --- Snap göstergesi ---
  _drawSnap(ctx, vp, snap) {
    const sp = vp.worldToScreen(snap.x, snap.y);
    ctx.strokeStyle = this.snapColor;
    ctx.lineWidth = 2;
    const s = 9;
    ctx.beginPath();
    ctx.moveTo(sp.x, sp.y - s); ctx.lineTo(sp.x + s, sp.y);
    ctx.lineTo(sp.x, sp.y + s); ctx.lineTo(sp.x - s, sp.y);
    ctx.closePath(); ctx.stroke();

    if (snap.type) {
      ctx.fillStyle = this.snapColor;
      ctx.font = 'bold 10px "JetBrains Mono", monospace';
      ctx.textAlign = 'left';
      const labels = {
        'endpoint': 'UCN', 'midpoint': 'ORT', 'intersection': 'KSŞ',
        'center': 'MRK', 'nearest': 'YKN',
        nokta: 'Nokta', sonNokta: 'Son Nokta', ortaNokta: 'Orta Nokta', kesisim: 'Kesişim',
        uygNokta: 'Uyg. Noktası', enYakin: 'En Yakın', karelaj: 'Karelaj', dik: 'Dik',
        teget: 'Teğet', ceyrek: 'Çeyrek', giris: 'Girilen'
      };
      if (snap.type === 'eksen') {
        const t = snap.eksen && snap.eksen.length > 1 ? 'Eksen Kesişimi'
          : ({ aci: 'Açı Ekseni', uzat: 'Çizgi Uzat', dik: 'Dik Çık', dikTus: 'Dik (D)' })[snap.eksen && snap.eksen[0] && snap.eksen[0].tur] || 'Eksen';
        ctx.fillText(t, sp.x + 13, sp.y - 4);
      } else {
        ctx.fillText(labels[snap.type] || snap.type, sp.x + 13, sp.y - 4);
      }
    }
  }

  // --- Ölçüm ---
  _drawMeasure(ctx, vp, measure) {
    ctx.strokeStyle = this.measureColor;
    ctx.fillStyle = this.measureColor;
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 4]);

    if (measure.lines) {
      for (const line of measure.lines) {
        const s1 = vp.worldToScreen(line.a.x, line.a.y);
        const s2 = vp.worldToScreen(line.b.x, line.b.y);
        ctx.beginPath(); ctx.moveTo(s1.x, s1.y); ctx.lineTo(s2.x, s2.y); ctx.stroke();
        this._dot(ctx, s1.x, s1.y);
        this._dot(ctx, s2.x, s2.y);
      }
    }

    if (measure.label && measure.labelPos) {
      const lp = vp.worldToScreen(measure.labelPos.x, measure.labelPos.y);
      ctx.font = 'bold 12px "Inter", sans-serif';
      ctx.textAlign = 'center';
      const tm = ctx.measureText(measure.label);
      ctx.fillStyle = '#0d1117dd';
      ctx.fillRect(lp.x - tm.width / 2 - 6, lp.y - 18, tm.width + 12, 24);
      ctx.fillStyle = this.measureColor;
      ctx.fillText(measure.label, lp.x, lp.y - 2);
    }

    ctx.setLineDash([]);
  }

  // --- WMS Tile ---
  _drawWmsTiles(ctx, vp, tiles) {
    for (const tile of tiles) {
      if (!tile.image || !tile.loaded) continue;
      const tl = vp.worldToScreen(tile.bounds.minX, tile.bounds.maxY);
      const br = vp.worldToScreen(tile.bounds.maxX, tile.bounds.minY);
      const x = Math.min(tl.x, br.x);
      const y = Math.min(tl.y, br.y);
      const w = Math.abs(br.x - tl.x);
      const h = Math.abs(br.y - tl.y);
      if (w <= 0 || h <= 0 || isNaN(x) || isNaN(y)) continue;
      try {
        ctx.globalAlpha = tile.opacity !== undefined ? tile.opacity : 0.85;
        if (tile.corners && HaritaCAD.drawOrthoTile) HaritaCAD.drawOrthoTile(ctx, tile.image, tile.corners, (cx, cy) => vp.worldToScreen(cx, cy), tile.kaynak);
        else ctx.drawImage(tile.image, x, y, w, h);
        ctx.globalAlpha = 1;
      } catch (e) { /* tile yüklenemedi */ }
    }
  }
};

console.log('[HaritaCAD] canvas.js yüklendi');
