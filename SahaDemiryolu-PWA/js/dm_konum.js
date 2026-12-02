/* SAHA DEMİRYOLU — YALNIZ TELEFON KONUMU ve HASSASİYET SÜZGECİ (28.11.2026)
   · Sahte / paylaşılan (mock) konum kabul edilmez.
   · Uydu (GPS) konumu önceliklidir; uydu yokken ağ konumu "yaklaşık" olarak gösterilir, ortalamaya katılmaz.
   · Telefon dururken son 30 saniyenin ölçüleri 1/doğruluk² ağırlığıyla ortalanır; hareket algılanınca ortalama sıfırlanır.
   · Ani, doğruluğu çok kötü sıçramalar atlanır.
   Gösterilen doğruluk telefonun bildirdiği değerdir; ortalama alındı diye küçültülmez. */
(function (root) {
  'use strict';
  const SURE = 30000, HIZ = 0.5;
  const metre = (a, b) => {
    const r = Math.PI / 180, x = (b.lon - a.lon) * r * Math.cos((a.lat + b.lat) / 2 * r), y = (b.lat - a.lat) * r;
    return Math.hypot(x, y) * 6371008.8;
  };
  const uyduMu = p => p.provider === 'gps' || p.provider === 'web' || !p.provider;
  class Suzgec {
    constructor() { this.ortalama = true; this.sifirla(); }
    sifirla() { this.pencere = []; this.atlanan = 0; this.son = null; }
    /** position: Geolocation biçimi. Dönüş { position, adet } | { red: 'neden' } | { atla: true } */
    isle(p) {
      if (p.shared === true) return { red: 'Sahte / paylaşılan konum kabul edilmiyor. Konum yalnız telefonun kendi alıcısından alınır.' };
      const c = p.coords, t = Number.isFinite(p.timestamp) ? p.timestamp : Date.now();
      const o = { lat: c.latitude, lon: c.longitude, alt: Number.isFinite(c.altitude) ? c.altitude : null,
        acc: Number.isFinite(c.accuracy) && c.accuracy > 0 ? c.accuracy : null, t, uydu: uyduMu(p) };
      if (!Number.isFinite(o.lat) || !Number.isFinite(o.lon)) return { red: 'Geçersiz konum' };
      let s = this.son;
      // taze uydu konumu varken daha kötü bir ağ konumu onun yerine geçmez
      if (s && s.uydu && !o.uydu && t - s.t < 10000 && !(o.acc && s.acc && o.acc < s.acc)) return { atla: true };
      if (s && s.uydu !== o.uydu) { this.pencere = []; s = null; }
      if (s && o.acc && s.acc && o.acc > Math.max(15, s.acc * 3) && t - s.t < 5000 && this.atlanan < 3) { this.atlanan++; return { atla: true }; }
      this.atlanan = 0; this.son = o;
      if (!this.ortalama || !o.acc || !o.uydu) { this.pencere = []; return { position: p, adet: 1 }; }
      const m = this.ozet();
      const esik = Math.max(1.2, Math.min(o.acc, 8) * 0.6);
      if ((Number.isFinite(c.speed) && c.speed > HIZ) || (m && (metre(m, o) > esik || t < m.t))) this.pencere = [];
      this.pencere = this.pencere.filter(q => t - q.t <= SURE && q.t !== t);
      this.pencere.push(o);
      const a = this.ozet(), n = this.pencere.length;
      if (n === 1) return { position: p, adet: 1 };
      return {
        adet: n,
        position: {
          coords: { latitude: a.lat, longitude: a.lon, accuracy: a.acc, altitude: o.alt == null ? null : a.alt,
            altitudeAccuracy: c.altitudeAccuracy, mslAltitude: c.mslAltitude, mslAccuracy: c.mslAccuracy, speed: c.speed, heading: c.heading },
          timestamp: p.timestamp, provider: p.provider, shared: p.shared, fixId: p.fixId, heading: p.heading
        }
      };
    }
    ozet() {
      const P = this.pencere; if (!P.length) return null;
      let w = 0, lat = 0, lon = 0, acc = 0, wz = 0, alt = 0;
      const r = P[0];
      for (const q of P) {
        const k = 1 / (q.acc * q.acc); w += k; lat += (q.lat - r.lat) * k; lon += (q.lon - r.lon) * k; acc += q.acc * k;
        if (q.alt != null) { wz += k; alt += q.alt * k; }
      }
      return { lat: r.lat + lat / w, lon: r.lon + lon / w, acc: acc / w, alt: wz ? alt / wz : null, t: P[P.length - 1].t };
    }
  }
  root.DMKonum = { Suzgec, metre };
})(typeof window === 'undefined' ? globalThis : window);
