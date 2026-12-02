/* ============================================================
   TÜRKİYE PROJEKSİYON TANIMLARI (proj4)

   24.09.2026'da js/gis.js'in başından buraya alındı: mobil sürüm
   (mobil.html) altlık harita motorunun tamamını yüklemeden aynı
   tanımlara ihtiyaç duyuyor — GPS konumunu (WGS84) çizimin koordinat
   sistemine çevirmek için. Tek kaynak burasıdır; gis.js de bunu kullanır.
   ============================================================ */
(function () {
  if (typeof proj4 === 'undefined') return;

  // ITRF96 3 derece dilimleri (Türkiye kadastro / Netcad standardı)
  proj4.defs('EPSG:5254', '+proj=tmerc +lat_0=0 +lon_0=30 +k=1 +x_0=500000 +y_0=0 +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=m +no_defs'); // Dilim 30 (İstanbul, Bursa)
  proj4.defs('EPSG:5255', '+proj=tmerc +lat_0=0 +lon_0=33 +k=1 +x_0=500000 +y_0=0 +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=m +no_defs'); // Dilim 33 (Karabük, Zonguldak, Bolu, Ankara)
  proj4.defs('EPSG:5256', '+proj=tmerc +lat_0=0 +lon_0=36 +k=1 +x_0=500000 +y_0=0 +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=m +no_defs'); // Dilim 36 (Samsun, Kayseri, Sivas)
  proj4.defs('EPSG:5257', '+proj=tmerc +lat_0=0 +lon_0=39 +k=1 +x_0=500000 +y_0=0 +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=m +no_defs'); // Dilim 39 (Trabzon, Erzurum)
  proj4.defs('EPSG:5258', '+proj=tmerc +lat_0=0 +lon_0=42 +k=1 +x_0=500000 +y_0=0 +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=m +no_defs'); // Dilim 42 (Kars, Van)

  // ED50 UTM 6 derece (Orman, Karayolları, eski Netcad/AutoCAD projeleri)
  proj4.defs('EPSG:23035', '+proj=utm +zone=35 +ellps=intl +towgs84=-87,-98,-121,0,0,0,0 +units=m +no_defs');
  proj4.defs('EPSG:23036', '+proj=utm +zone=36 +ellps=intl +towgs84=-87,-98,-121,0,0,0,0 +units=m +no_defs'); // Karabük Orman vb.

  // Web Mercator ve WGS84
  proj4.defs('EPSG:3857', '+proj=merc +a=6378137 +b=6378137 +lat_ts=0 +lon_0=0 +x_0=0 +y_0=0 +k=1 +units=m +nadgrids=@null +wktext +no_defs');
  proj4.defs('EPSG:4326', '+proj=longlat +datum=WGS84 +no_defs');
})();
