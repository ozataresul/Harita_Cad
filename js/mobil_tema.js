/* HaritaCAD Saha — Koyu / Açık tema (20.11.2026). Sahada gün ışığında açık tema okunur.
   <head>'de, ilk boyamadan önce çalışır: <html data-tema> ve tarayıcı üst çubuk rengi. Seçim telefonda kalır.
   Renkler masaüstü HaritaCAD'le aynı (mobil.html :root / :root[data-tema="acik"]). Çizim alanı açık temada beyaz;
   beyaz kalemler motor tarafından siyah çizilir (js/canvas.js). */
(function (root) {
  'use strict';
  const ANAHTAR = 'hc.saha.tema', ZEMIN = { koyu: '#0a0e14', acik: '#ffffff' }, UST = { koyu: '#172229', acik: '#ffffff' };
  const kok = document.documentElement;
  const oku = () => { try { const v = localStorage.getItem(ANAHTAR); return v === 'acik' || v === 'koyu' ? v : 'koyu'; } catch (_) { return 'koyu'; } };
  let kip = oku();
  function uygula(yeni, kaydet) {
    kip = yeni === 'acik' ? 'acik' : 'koyu';
    kok.dataset.tema = kip;
    if (kaydet) { try { localStorage.setItem(ANAHTAR, kip); } catch (_) { /* özel kip: yalnız bu oturum */ } }
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', UST[kip]);
    const d = document.getElementById('d-tema');
    if (d) { d.setAttribute('aria-pressed', String(kip === 'acik')); d.title = kip === 'acik' ? 'Açık tema — dokun: koyu temaya geç' : 'Koyu tema — dokun: açık temaya geç (güneş altında okunur)'; }
    const M = root.HCMobil;
    if (M && M.renderer) { M.renderer.bgColor = ZEMIN[kip]; if (typeof M.ciz === 'function') M.ciz(); }
    return kip;
  }
  root.HCTema = {
    kip: () => kip,
    zemin: () => ZEMIN[kip],
    /** Çizimin üstüne elle çizilen işaretler için: koyu temada / açık temada renk */
    renk: (koyu, acik) => kip === 'acik' ? acik : koyu,
    uygula: (k) => uygula(k, true),
    degistir: () => uygula(kip === 'acik' ? 'koyu' : 'acik', true),
  };
  uygula(kip, false);
  document.addEventListener('DOMContentLoaded', () => {
    uygula(kip, false);
    const d = document.getElementById('d-tema');
    if (d) d.addEventListener('click', () => root.HCTema.degistir());
  });
})(window);
