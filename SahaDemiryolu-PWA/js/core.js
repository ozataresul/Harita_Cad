/* ============================================================
   HaritaCAD - Çekirdek Veri Modelleri ve Yardımcı Fonksiyonlar
   Feature, Layer, Project, History, Geometry, Coordinates
   ============================================================ */

window.HaritaCAD = window.HaritaCAD || {};

// ============================================================
//  ID Üreteci
// ============================================================
let _idCounter = 0;
HaritaCAD.generateId = function () {
  return 'hc_' + Date.now().toString(36) + '_' + (++_idCounter).toString(36);
};

/**
 * Sıradaki nokta adı: SON rakam öbeği bir artar, sıfır dolgusu korunur (24.11.2026, kullanıcı: "1-2-3 diye sıralı gidiyor
 * ama A1-A2-A3 gibi nokta verirken her seferinde adı girmek gerekiyor"). "7"→"8", "A1"→"A2", "A09"→"A10", "P-12"→"P-13",
 * "S1A"→"S2A", "K1-5"→"K1-6". Rakam yoksa null.
 */
HaritaCAD.sonrakiAd = function (ad) {
  const m = /^(.*?)(\d+)(\D*)$/.exec(String(ad == null ? '' : ad).trim());
  if (!m) return null;
  return m[1] + (BigInt(m[2]) + BigInt(1)).toString().padStart(m[2].length, '0') + m[3];
};

// ============================================================
//  GEOMETRİ YARDIMCI FONKSİYONLARI
// ============================================================
HaritaCAD.Geometry = {
  distance(p1, p2) {
    return Math.sqrt((p2.x - p1.x) ** 2 + (p2.y - p1.y) ** 2);
  },

  midpoint(p1, p2) {
    return { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
  },

  angle(p1, p2) {
    return Math.atan2(p2.y - p1.y, p2.x - p1.x);
  },

  angleDeg(p1, p2) {
    return this.angle(p1, p2) * 180 / Math.PI;
  },

  // Nokta → doğru parçası üzerindeki en yakın nokta
  pointOnSegment(p, a, b) {
    const dx = b.x - a.x, dy = b.y - a.y;
    const len2 = dx * dx + dy * dy;
    if (len2 === 0) return { x: a.x, y: a.y };
    let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2;
    t = Math.max(0, Math.min(1, t));
    return { x: a.x + t * dx, y: a.y + t * dy };
  },

  distanceToSegment(p, a, b) {
    return this.distance(p, this.pointOnSegment(p, a, b));
  },

  angleOnArc(angle, arc) {
    const tau = 2*Math.PI, norm = a => ((a%tau)+tau)%tau;
    if (Math.abs(arc.endAngle-arc.startAngle) >= tau-1e-12) return true;
    const sign = arc.counterClockwise === false ? -1 : 1;
    return norm(sign*(angle-arc.startAngle)) <= norm(sign*(arc.endAngle-arc.startAngle))+1e-12;
  },

  arcBounds(arc) {
    const angles = [arc.startAngle,arc.endAngle];
    for (const a of [0,Math.PI/2,Math.PI,3*Math.PI/2]) if (this.angleOnArc(a,arc)) angles.push(a);
    return this.boundingBox(angles.map(a=>({x:arc.cx+arc.radius*Math.cos(a),y:arc.cy+arc.radius*Math.sin(a)})));
  },

  distanceToArc(p, arc) {
    const angle = Math.atan2(p.y-arc.cy,p.x-arc.cx);
    if (this.angleOnArc(angle,arc)) return Math.abs(Math.hypot(p.x-arc.cx,p.y-arc.cy)-arc.radius);
    return Math.min(...[arc.startAngle,arc.endAngle].map(a=>this.distance(p,{x:arc.cx+arc.radius*Math.cos(a),y:arc.cy+arc.radius*Math.sin(a)})));
  },

  distanceToBulgedSegment(p, a, b, bulge) {
    const arc = this.bulgeToArc(a,b,bulge);
    return arc ? this.distanceToArc(p,arc) : this.distanceToSegment(p,a,b);
  },

  polylineBounds(points, closed=false) {
    const bounds = this.boundingBox(points);
    const count = closed ? points.length : points.length-1;
    for(let i=0;i<count;i++) {
      const arc=this.bulgeToArc(points[i],points[(i+1)%points.length],points[i].bulge);
      if(!arc) continue;
      const b=this.arcBounds(arc);
      bounds.minX=Math.min(bounds.minX,b.minX);bounds.minY=Math.min(bounds.minY,b.minY);
      bounds.maxX=Math.max(bounds.maxX,b.maxX);bounds.maxY=Math.max(bounds.maxY,b.maxY);
    }
    return bounds;
  },

  // Kiriş çokgeni + işaretli dairesel dilimler. Yerel orijin büyük koordinatlarda kaybı azaltır.
  polygonArea(points) {
    if (points.length < 2) return 0;
    let area = 0;
    const n = points.length;
    const origin = points[0];
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const a = points[i], b = points[j];
      area += ((a.x-origin.x)*(b.y-origin.y)-(b.x-origin.x)*(a.y-origin.y))/2;
      const bulge = Number(a.bulge) || 0;
      if (bulge) {
        const chord2 = (b.x-a.x)**2 + (b.y-a.y)**2;
        if (Math.abs(bulge) < 1e-3) area += chord2 * bulge / 3 * (1 + bulge*bulge/5);
        else {
          const theta = 4*Math.atan(bulge);
          const radius2 = chord2*(1+bulge*bulge)**2/(16*bulge*bulge);
          area += radius2*(theta-Math.sin(theta))/2;
        }
      }
    }
    return Math.abs(area);
  },

  polylineLength(points, closed = false) {
    let len = 0;
    if (points.length < 2) return len;
    const end = closed ? points.length : points.length - 1;
    for (let i = 0; i < end; i++) {
      const chord = this.distance(points[i], points[(i+1)%points.length]);
      const b = Math.abs(Number(points[i].bulge) || 0);
      len += b ? chord*(1+b*b)*Math.atan(b)/b : chord;
    }
    return len;
  },

  reversePolyline(points, closed=false) {
    const n=points.length;
    return points.map((_,i)=>{
      const j=n-1-i, p={...points[j]};
      const unused=!closed && i===n-1;
      const source=points[unused?n-1:(j-1+n)%n];
      if(source.bulge===undefined) delete p.bulge;
      else p.bulge=unused ? source.bulge : (source.bulge ? -source.bulge : 0);
      return p;
    });
  },

  // Ray-casting içerme testi
  pointInPolygon(point, polygon) {
    let inside = false;
    const n = polygon.length;
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const xi = polygon[i].x, yi = polygon[i].y;
      const xj = polygon[j].x, yj = polygon[j].y;
      if ((yi > point.y) !== (yj > point.y) &&
        point.x < (xj - xi) * (point.y - yi) / (yj - yi) + xi) {
        inside = !inside;
      }
    }
    return inside;
  },

  // İki doğru parçasının kesişimi
  segmentIntersection(a1, a2, b1, b2) {
    const d1x = a2.x - a1.x, d1y = a2.y - a1.y;
    const d2x = b2.x - b1.x, d2y = b2.y - b1.y;
    const denom = d1x * d2y - d1y * d2x;
    if (Math.abs(denom) < 1e-10) return null;
    const t = ((b1.x - a1.x) * d2y - (b1.y - a1.y) * d2x) / denom;
    const u = ((b1.x - a1.x) * d1y - (b1.y - a1.y) * d1x) / denom;
    if (t >= 0 && t <= 1 && u >= 0 && u <= 1) {
      return { x: a1.x + t * d1x, y: a1.y + t * d1y };
    }
    return null;
  },

  /**
   * Kes / Uzat için TOLERANSLI kesişim (21.11.2026, kullanıcı: "kes modunda çizgi geçerse kesiyor ama tam üzerinde olan
   * sınır objesini seçince kesmiyor, köşe oluşturamıyorum"). Ucu öbür çizginin TAM ÜZERİNDE biten sınır (T birleşim; ilk
   * kesimden sonra köşede hep böyle olur) proje koordinatlarında (480000, 4550000) kayan nokta hatasıyla u = 1.0000000002
   * çıkıp "değmiyor" sayılıyordu — 10 000 rastgele T birleşimin 4 964'ü. Yerel koordinatta hesaplanır; uçlarda `tol` metre
   * pay bırakılır. Çakışan (aynı doğru üzerinde üst üste) parçalar için null döner — bkz. cakisanUclar.
   * Dönen: { x, y, t (a1→a2 boyunca 0..1), u (b1→b2 boyunca) } ya da null.
   */
  segmentIntersectionTol(a1, a2, b1, b2, tol = 1e-3) {
    const ox = a1.x, oy = a1.y;
    const ax = a2.x - ox, ay = a2.y - oy;
    const bx = b1.x - ox, by = b1.y - oy;
    const d2x = b2.x - b1.x, d2y = b2.y - b1.y;
    const La = Math.hypot(ax, ay), Lb = Math.hypot(d2x, d2y);
    if (La < 1e-12 || Lb < 1e-12) return null;
    const denom = ax * d2y - ay * d2x;
    if (Math.abs(denom) < 1e-12 * La * Lb) return null;          // paralel
    const t = (bx * d2y - by * d2x) / denom;
    const u = (bx * ay - by * ax) / denom;
    const et = tol / La, eu = tol / Lb;
    if (t < -et || t > 1 + et || u < -eu || u > 1 + eu) return null;
    const tc = Math.min(1, Math.max(0, t));
    return { x: ox + ax * tc, y: oy + ay * tc, t: tc, u: Math.min(1, Math.max(0, u)) };
  },

  /**
   * a1→a2 ile AYNI DOĞRU ÜZERİNDE (tol içinde) çakışan b1→b2'nin uçları: a1→a2 boyunca t değerleri (yalnız 0..1 içindekiler).
   * Kesilecek çizginin üzerine oturan sınır, kendi uçlarından keser.
   */
  cakisanUclar(a1, a2, b1, b2, tol = 1e-3) {
    const ax = a2.x - a1.x, ay = a2.y - a1.y, L = Math.hypot(ax, ay);
    if (L < 1e-12) return [];
    const sapma = (p) => Math.abs((p.x - a1.x) * ay - (p.y - a1.y) * ax) / L;
    if (sapma(b1) > tol || sapma(b2) > tol) return [];
    const out = [];
    for (const p of [b1, b2]) {
      const t = ((p.x - a1.x) * ax + (p.y - a1.y) * ay) / (L * L);
      if (t >= -tol / L && t <= 1 + tol / L) out.push(Math.min(1, Math.max(0, t)));
    }
    return out;
  },

  boundingBox(points) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const p of points) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
    return { minX, minY, maxX, maxY };
  },

  // Üç noktadan açı
  angleThreePoints(p1, vertex, p2) {
    const a1 = Math.atan2(p1.y - vertex.y, p1.x - vertex.x);
    const a2 = Math.atan2(p2.y - vertex.y, p2.x - vertex.x);
    let angle = Math.abs(a1 - a2);
    if (angle > Math.PI) angle = 2 * Math.PI - angle;
    return angle;
  },

  // Nokta döndürme
  rotatePoint(point, center, angleDeg) {
    const rad = angleDeg * Math.PI / 180;
    const cos = Math.cos(rad), sin = Math.sin(rad);
    const dx = point.x - center.x, dy = point.y - center.y;
    return {
      x: center.x + dx * cos - dy * sin,
      y: center.y + dx * sin + dy * cos
    };
  },

  // Nokta ölçekleme
  scalePoint(point, center, factor) {
    return {
      x: center.x + (point.x - center.x) * factor,
      y: center.y + (point.y - center.y) * factor
    };
  },

  // Centroid
  centroid(points) {
    let cx = 0, cy = 0;
    for (const p of points) { cx += p.x; cy += p.y; }
    const n = points.length;
    return { x: cx / n, y: cy / n };
  },

  // Bir noktayı a-b doğrusuna göre yansıtır (ayna)
  mirrorPoint(point, a, b) {
    const dx = b.x - a.x, dy = b.y - a.y;
    const len2 = dx * dx + dy * dy;
    if (len2 < 1e-12) return { x: point.x, y: point.y };
    const t = ((point.x - a.x) * dx + (point.y - a.y) * dy) / len2;
    const px = a.x + t * dx, py = a.y + t * dy;
    return { x: 2 * px - point.x, y: 2 * py - point.y };
  },

  // Bir noktanın a-b doğrusunun hangi tarafında kaldığı (+1 sol, -1 sağ)
  sideOfLine(point, a, b) {
    const cross = (b.x - a.x) * (point.y - a.y) - (b.y - a.y) * (point.x - a.x);
    return cross >= 0 ? 1 : -1;
  },

  // Sonsuz doğru kesişimi. t: a1→a2, u: b1→b2 parametreleri (sınırlanmaz)
  intersectionParams(a1, a2, b1, b2) {
    const d1x = a2.x - a1.x, d1y = a2.y - a1.y;
    const d2x = b2.x - b1.x, d2y = b2.y - b1.y;
    const denom = d1x * d2y - d1y * d2x;
    if (Math.abs(denom) < 1e-12) return null;
    const t = ((b1.x - a1.x) * d2y - (b1.y - a1.y) * d2x) / denom;
    const u = ((b1.x - a1.x) * d1y - (b1.y - a1.y) * d1x) / denom;
    return { t, u, point: { x: a1.x + t * d1x, y: a1.y + t * d1y } };
  },

  /**
   * Nokta dizisinin paralelini (offset) üretir.
   * @param {Array} points - kaynak köşeler
   * @param {number} dist  - işaretli mesafe (+ sol taraf, - sağ taraf)
   * @param {boolean} closed - kapalı (poligon) mu
   * @returns {Array|null} offset köşeler
   */
  offsetPoints(points, dist, closed) {
    const n = points.length;
    if (n < 2) return null;

    // 1. Her segmenti normali yönünde kaydır
    const lines = [];
    const segCount = closed ? n : n - 1;
    for (let i = 0; i < segCount; i++) {
      const a = points[i], b = points[(i + 1) % n];
      const dx = b.x - a.x, dy = b.y - a.y;
      const len = Math.hypot(dx, dy);
      if (len < 1e-9) continue;              // sıfır uzunluklu segmenti atla
      const nx = -dy / len * dist, ny = dx / len * dist;
      lines.push({ a: { x: a.x + nx, y: a.y + ny }, b: { x: b.x + nx, y: b.y + ny } });
    }
    if (lines.length === 0) return null;

    // 2. Komşu kaydırılmış doğruları kesiştirerek köşeleri bul
    const result = [];
    if (!closed) result.push({ x: lines[0].a.x, y: lines[0].a.y });
    for (let i = 0; i < lines.length; i++) {
      const cur = lines[i];
      if (!closed && i === lines.length - 1) {
        result.push({ x: cur.b.x, y: cur.b.y });
        break;
      }
      const next = lines[(i + 1) % lines.length];
      const ip = this.intersectionParams(cur.a, cur.b, next.a, next.b);
      // Paralel segmentlerde (ip yok) köşeyi olduğu gibi al
      result.push(ip ? ip.point : { x: cur.b.x, y: cur.b.y });
    }
    return result;
  },

  /** Art arda yinelenen köşeleri atar (kapalıda son = ilk köşe de atılır). */
  tekillestir(points, closed) {
    const r = [];
    for (const p of points || []) {
      const s = r[r.length - 1];
      if (s && Math.hypot(p.x - s.x, p.y - s.y) < 1e-9) continue;
      r.push(p);
    }
    if (closed && r.length > 1 && Math.hypot(r[0].x - r[r.length - 1].x, r[0].y - r[r.length - 1].y) < 1e-9) r.pop();
    return r;
  },

  /**
   * PARALEL ÇİZ için offset: köşeler kaynak köşelerle SIRA SIRA eşleşir (offsetPoints kapalıda 2. köşeden başlar,
   * burada döndürülür) ve kotlar kaynak köşelerden taşınır. dist + sol, - sağ (çizim yönüne göre); 0 → eksenin kendisi.
   * @returns {Array|null} [{x,y,z}]
   */
  paralelNoktalar(points, dist, closed) {
    const t = this.tekillestir(points, closed);
    if (t.length < (closed ? 3 : 2)) return null;
    if (!dist) return t.map(p => ({ x: p.x, y: p.y, z: p.z || 0 }));
    const o = this.offsetPoints(t, dist, closed);
    if (!o || o.length !== t.length) return null;
    const r = closed ? [o[o.length - 1], ...o.slice(0, -1)] : o;
    return r.map((p, i) => ({ x: p.x, y: p.y, z: t[i].z || 0 }));
  },
  // Bulge (kavis) → Yay parametreleri (cx, cy, radius, startAngle, endAngle, counterClockwise)
  bulgeToArc(p1, p2, bulge) {
    if (!bulge || Math.abs(bulge) < 1e-6) return null;
    const dx = p2.x - p1.x, dy = p2.y - p1.y;
    const d = Math.hypot(dx, dy);
    if (d < 1e-9) return null;
    const b = Number(bulge);
    const radius = (d * (1 + b * b)) / (4 * Math.abs(b));
    const h = (d * (1 - b * b)) / (4 * b);
    const mx = (p1.x + p2.x) / 2, my = (p1.y + p2.y) / 2;
    const nx = -dy / d, ny = dx / d;
    const cx = mx + nx * h, cy = my + ny * h;
    const startAngle = Math.atan2(p1.y - cy, p1.x - cx);
    const endAngle = Math.atan2(p2.y - cy, p2.x - cx);
    return { cx, cy, radius, startAngle, endAngle, counterClockwise: b > 0 };
  },
};

// ============================================================
//  FEATURE (Çizim Objesi)
// ============================================================
HaritaCAD.Feature = class Feature {
  /**
   * @param {string} type - 'point'|'line'|'polyline'|'polygon'|'circle'|'arc'|'rectangle'|'text'
   * @param {object} geometry - Tipe göre geometri verisi
   * @param {object} properties - Kullanıcı öznitelikleri
   */
  constructor(type, geometry, properties = {}) {
    this.id = HaritaCAD.generateId();
    this.type = type;
    this.geometry = geometry;
    this.properties = properties;
    this.style = null;          // null → katman stili kullan
    this.selected = false;
    this.visible = true;
  }

  clone() {
    const f = new HaritaCAD.Feature(
      this.type,
      JSON.parse(JSON.stringify(this.geometry)),
      HaritaCAD.Feature.nczKimlikSiz(this.properties)
    );
    if (this.style) f.style = { ...this.style };
    f.visible=this.visible!==false;
    return f;
  }

  /**
   * Kopya, NCZ kaynak kaydına BAĞLI DEĞİLDİR: nczBas/nczBoy taşınırsa kopya ile
   * aslı aynı kaydı paylaşır ve Netcad NCZ yazılırken kopya sessizce düşer.
   * nczTur kalır (eğri/üçgen gibi anlam taşır).
   */
  static nczKimlikSiz(properties) {
    const p = { ...(properties || {}) };
    delete p.nczBas; delete p.nczBoy; delete p.nczDosya;
    if (p.source === 'Netcad NCZ') delete p.source;
    return p;
  }

  getBounds() {
    const g = this.geometry;
    if(this.type==='spline') return HaritaCAD.Geometry.boundingBox(g.controlPoints);
    switch (this.type) {
      case 'point':
        return { minX: g.x, minY: g.y, maxX: g.x, maxY: g.y };
      case 'line':
        return {
          minX: Math.min(g.x1, g.x2), minY: Math.min(g.y1, g.y2),
          maxX: Math.max(g.x1, g.x2), maxY: Math.max(g.y1, g.y2)
        };
      case 'polyline':
      case 'polygon':
        return HaritaCAD.Geometry.polylineBounds(g.points, this.type === 'polygon');
      case 'circle':
        return {
          minX: g.cx - g.radius, minY: g.cy - g.radius,
          maxX: g.cx + g.radius, maxY: g.cy + g.radius
        };
      case 'rectangle':
        return {
          minX: Math.min(g.x, g.x + g.width),
          minY: Math.min(g.y, g.y + g.height),
          maxX: Math.max(g.x, g.x + g.width),
          maxY: Math.max(g.y, g.y + g.height)
        };
      case 'arc':
        return HaritaCAD.Geometry.arcBounds(g);
      case 'text': {
        const corners = this.yaziKoseleri();
        return { minX: Math.min(...corners.map(p => p.x)), minY: Math.min(...corners.map(p => p.y)),
          maxX: Math.max(...corners.map(p => p.x)), maxY: Math.max(...corners.map(p => p.y)) };
      }
      case 'image': {
        // Altlık resim: sol-alt köşe + genişlik/yükseklik (döndürülmüşse g.aci radyan)
        if (!g.aci) return { minX: g.x, minY: g.y, maxX: g.x + (g.width || 0), maxY: g.y + (g.height || 0) };
        const c = Math.cos(g.aci), s = Math.sin(g.aci), w = g.width || 0, h = g.height || 0;
        const k = [[0, 0], [w, 0], [w, h], [0, h]].map(([u, v]) => ({ x: g.x + u * c - v * s, y: g.y + u * s + v * c }));
        return { minX: Math.min(...k.map(p => p.x)), minY: Math.min(...k.map(p => p.y)),
                 maxX: Math.max(...k.map(p => p.x)), maxY: Math.max(...k.map(p => p.y)) };
      }
      default:
        return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
    }
  }

  /**
   * Yazının DÜNYA koordinatındaki 4 köşesi (hizalama + dönme + sıkışma dahil).
   * Hem sınır kutusu hem de SEÇİM bunu kullanır: seçim eskiden dayanak
   * noktasından sağa-yukarı giden sabit 30×20 PİKSELLİK bir kutu kullanıyordu,
   * bu yüzden büyük yazılarda harflerin üstüne tıklamak işe yaramıyor, yalnız
   * dayanak noktasının dibi seçiyordu.
   */
  yaziKoseleri() {
    const g = this.geometry || {};
    const style = this.style || {};
    const h = style.fontSize || 2.5;
    const lines = String(g.text || (this.properties && this.properties.text) || '').split(/\r?\n/);
    const w = h * 0.62 * Math.max(1, ...lines.map(line => line.length)) * (style.squeeze || 1);
    const totalH = h + (lines.length - 1) * h * (5 / 3) * (style.lineSpacing || 1);
    const anchor = style.anchor || 'bl';
    const left = anchor[1] === 'c' ? -w / 2 : anchor[1] === 'r' ? -w : 0;
    const bottom = anchor[0] === 't' ? -totalH : anchor[0] === 'm' ? -totalH / 2 : 0;
    const angle = (style.rotation != null ? style.rotation : g.rotation || 0) * Math.PI / 180;
    const cos = Math.cos(angle), sin = Math.sin(angle);
    return [[left, bottom], [left + w, bottom], [left + w, bottom + totalH], [left, bottom + totalH]]
      .map(([x, y]) => ({ x: g.x + x * cos - y * sin, y: g.y + x * sin + y * cos }));
  }

  getPoints() {
    const g = this.geometry;
    if(this.type==='spline') return HaritaCAD.Spline.sample(g);
    switch (this.type) {
      case 'point': return [{ x: g.x, y: g.y, z: g.z || 0 }];
      case 'text': return [{ x: g.x, y: g.y, z: g.z || 0 }];
      case 'image': return [{ x: g.x, y: g.y, z: 0 },
                            { x: g.x + (g.width || 0), y: g.y + (g.height || 0), z: 0 }];
      case 'line': return [{ x: g.x1, y: g.y1, z: g.z1 || 0 }, { x: g.x2, y: g.y2, z: g.z2 || 0 }];
      case 'polyline':
      case 'polygon': return (g.points || []).map(p => ({ x: p.x, y: p.y, z: p.z || 0, bulge: p.bulge || 0 }));
      case 'circle': return [{ x: g.cx, y: g.cy, z: g.cz || 0 }];
      case 'rectangle': return [
        { x: g.x, y: g.y, z: g.z || 0 },
        { x: g.x + g.width, y: g.y, z: g.z || 0 },
        { x: g.x + g.width, y: g.y + g.height, z: g.z || 0 },
        { x: g.x, y: g.y + g.height, z: g.z || 0 }
      ];
      case 'arc': return [{ x: g.cx, y: g.cy, z: g.cz || 0 }];
      default: return [];
    }
  }

  getSegments() {
    const g = this.geometry;
    if(this.type==='spline') {const p=this.getPoints();return p.slice(1).map((b,i)=>({a:p[i],b}));}
    const segs = [];
    switch (this.type) {
      case 'line':
        segs.push({ a: { x: g.x1, y: g.y1 }, b: { x: g.x2, y: g.y2 } });
        break;
      case 'polyline':
        for (let i = 1; i < g.points.length; i++)
          segs.push({ a: g.points[i - 1], b: g.points[i] });
        break;
      case 'polygon':
        for (let i = 0; i < g.points.length; i++) {
          const j = (i + 1) % g.points.length;
          segs.push({ a: g.points[i], b: g.points[j] });
        }
        break;
      case 'rectangle': {
        const pts = this.getPoints();
        for (let i = 0; i < 4; i++)
          segs.push({ a: pts[i], b: pts[(i + 1) % 4] });
        break;
      }
    }
    return segs;
  }

  translate(dx, dy) {
    const g = this.geometry;
    if(this.type==='spline') {HaritaCAD.transformFeature(this,p=>({x:p.x+dx,y:p.y+dy,z:p.z||0}),false,1,1,0);return;}
    switch (this.type) {
      case 'point': g.x += dx; g.y += dy; break;
      case 'text': g.x += dx; g.y += dy; break;
      case 'line': g.x1 += dx; g.y1 += dy; g.x2 += dx; g.y2 += dy; break;
      case 'polyline':
      case 'polygon':
        for (const p of g.points) { p.x += dx; p.y += dy; }
        break;
      case 'circle':
      case 'arc':
        g.cx += dx; g.cy += dy; break;
      case 'rectangle':
        g.x += dx; g.y += dy; break;
      case 'image':
        // RESİM (20.11.2026, kullanıcı: "resimde kaydır yapmıyor, resmi kaydıramıyorum"): bu tür hiç yoktu — Kaydır,
        // Kopyala Kaydır, Hızlı Kaydır, sürükleme ve Hizala resmi yerinde bırakıyordu. Varsa NCZ köşeleri de kayar.
        g.x += dx; g.y += dy;
        if (Array.isArray(g.corners)) for (const p of g.corners) { p.x += dx; p.y += dy; }
        break;
    }
  }

  rotate(center, angleDeg) {
    const Geo = HaritaCAD.Geometry;
    const g = this.geometry;
    if(this.type==='spline') {HaritaCAD.transformFeature(this,p=>({...Geo.rotatePoint(p,center,angleDeg),z:p.z||0}),false,1,1,angleDeg*Math.PI/180);return;}
    switch (this.type) {
      case 'point':
      case 'text': {
        const r = Geo.rotatePoint({ x: g.x, y: g.y }, center, angleDeg);
        g.x = r.x; g.y = r.y;
        // Yazının kendisi de döner (Netcad); açı derece, saat yönünün tersine
        if (this.type === 'text') {
          if (this.style && this.style.rotation != null) this.style.rotation += angleDeg;
          else g.rotation = (g.rotation || 0) + angleDeg;
        }
        break;
      }
      case 'line': {
        const r1 = Geo.rotatePoint({ x: g.x1, y: g.y1 }, center, angleDeg);
        const r2 = Geo.rotatePoint({ x: g.x2, y: g.y2 }, center, angleDeg);
        g.x1 = r1.x; g.y1 = r1.y; g.x2 = r2.x; g.y2 = r2.y;
        break;
      }
      case 'image': {
        // RESİM (20.11.2026, kullanıcı: "resim ekle dediğimde ekliyor, ölçekliyor ama döndürme yapamıyorum"): eskiden
        // bu tür hiç dönmüyordu. (x,y) sol-alt köşe; dönüklük g.aci (radyan, saat yönünün tersi) — çizici kullanıyor.
        const r = Geo.rotatePoint({ x: g.x, y: g.y }, center, angleDeg);
        g.x = r.x; g.y = r.y;
        const a = (g.aci || 0) + angleDeg * Math.PI / 180, iki = Math.PI * 2;
        g.aci = Math.abs(((a % iki) + iki) % iki) < 1e-12 || Math.abs(((a % iki) + iki) % iki - iki) < 1e-12 ? 0 : ((a % iki) + iki) % iki;
        break;
      }
      case 'polyline':
      case 'polygon':
        for (const p of g.points) {
          const r = Geo.rotatePoint(p, center, angleDeg);
          p.x = r.x; p.y = r.y;
        }
        break;
      case 'circle':
      case 'arc': {
        const r = Geo.rotatePoint({ x: g.cx, y: g.cy }, center, angleDeg);
        g.cx = r.x; g.cy = r.y;
        if (this.type === 'arc') {
          g.startAngle += angleDeg * Math.PI / 180;
          g.endAngle += angleDeg * Math.PI / 180;
        }
        break;
      }
      case 'rectangle': {
        // Eğik döndürülen dikdörtgen artık eksen hizalı değildir → poligona dönüştür
        const pts = this.getPoints().map(p => Geo.rotatePoint(p, center, angleDeg));
        this.type = 'polygon';
        this.geometry = { points: pts };
        break;
      }
    }
  }

  /**
   * Düzenleme tutamaçları (grip). Seçili objede gösterilir ve sürüklenerek
   * geometri değiştirilir.
   *   kind 'vertex'  → köşe / uç nokta (taşı)
   *   kind 'edge'    → kenar ortası (sürüklenince yeni köşe eklenir)
   *   kind 'center'  → tüm objeyi taşır
   *   kind 'radius'  → yarıçapı değiştirir
   *   kind 'angle'   → yay başlangıç/bitiş açısı
   *   kind 'corner'  → dikdörtgen köşesi (karşı köşe sabit kalır)
   * @returns {Array<{x:number,y:number,kind:string,index:number}>}
   */
  getGrips() {
    const g = this.geometry;
    const grips = [];
    const add = (x, y, kind, index) => grips.push({ x, y, kind, index: index == null ? 0 : index });
    if(this.type==='spline') {
      if(g.flags&2)return grips;
      g.controlPoints.forEach((p,i)=>add(p.x,p.y,'control',i));return grips;
    }

    switch (this.type) {
      case 'point':
      case 'text':
        add(g.x, g.y, 'center', 0);
        break;

      case 'line': {
        add(g.x1, g.y1, 'vertex', 0);
        add(g.x2, g.y2, 'vertex', 1);
        add((g.x1 + g.x2) / 2, (g.y1 + g.y2) / 2, 'center', 0);
        break;
      }

      case 'polyline':
      case 'polygon': {
        const pts = g.points;
        for (let i = 0; i < pts.length; i++) add(pts[i].x, pts[i].y, 'vertex', i);
        // Kenar ortaları: sürüklenirse o kenara yeni köşe eklenir
        const segCount = this.type === 'polygon' ? pts.length : pts.length - 1;
        for (let i = 0; i < segCount; i++) {
          const a = pts[i], b = pts[(i + 1) % pts.length];
          add((a.x + b.x) / 2, (a.y + b.y) / 2, 'edge', i);
        }
        break;
      }

      case 'rectangle': {
        const pts = this.getPoints();
        for (let i = 0; i < pts.length; i++) add(pts[i].x, pts[i].y, 'corner', i);
        add(g.x + g.width / 2, g.y + g.height / 2, 'center', 0);
        break;
      }

      case 'circle':
        add(g.cx, g.cy, 'center', 0);
        add(g.cx + g.radius, g.cy, 'radius', 0);
        add(g.cx, g.cy + g.radius, 'radius', 1);
        add(g.cx - g.radius, g.cy, 'radius', 2);
        add(g.cx, g.cy - g.radius, 'radius', 3);
        break;

      case 'arc':
        add(g.cx, g.cy, 'center', 0);
        add(g.cx + Math.cos(g.startAngle) * g.radius, g.cy + Math.sin(g.startAngle) * g.radius, 'angle', 0);
        add(g.cx + Math.cos(g.endAngle) * g.radius, g.cy + Math.sin(g.endAngle) * g.radius, 'angle', 1);
        break;
    }
    return grips;
  }

  /**
   * Bir tutamacı yeni konuma taşır ve geometriyi günceller.
   * @param {{kind:string,index:number}} grip
   * @param {{x:number,y:number}} pos - yeni dünya konumu
   * @param {{x:number,y:number}} origin - tutamacın sürükleme başlangıcındaki konumu
   */
  moveGrip(grip, pos, origin) {
    const g = this.geometry;

    switch (grip.kind) {
      case 'control': {
        if(this.type!=='spline'||(g.flags&2)||!Number.isFinite(pos.x)||!Number.isFinite(pos.y))return false;
        const points=g.controlPoints,p=points[grip.index];if(!p)return false;
        const last=points.length-1,other=points[grip.index===0?last:0];
        // Kapalı eğrinin çakışan uç kontrol noktalarını birlikte tut.
        if((g.flags&1)&&(grip.index===0||grip.index===last)&&other.x===p.x&&other.y===p.y&&other.z===p.z){other.x=pos.x;other.y=pos.y;}
        p.x=pos.x;p.y=pos.y;
        // Kontrol noktası düzenlemesinden sonra eski fit/teğet verisi artık aynı eğriyi tanımlamaz.
        g.fitPoints=[];delete g.startTangent;delete g.endTangent;delete g.normal;g.flags=(g.flags||0)&~24;
        return true;
      }
      case 'center': {
        // Tüm objeyi tutamacın kaydığı kadar ötele
        const from = origin || { x: pos.x, y: pos.y };
        this.translate(pos.x - from.x, pos.y - from.y);
        return true;
      }

      case 'vertex': {
        if (this.type === 'line') {
          if (grip.index === 0) { g.x1 = pos.x; g.y1 = pos.y; }
          else { g.x2 = pos.x; g.y2 = pos.y; }
          return true;
        }
        const p = g.points && g.points[grip.index];
        if (!p) return false;
        p.x = pos.x; p.y = pos.y;
        return true;
      }

      case 'corner': {
        // Dikdörtgende karşı köşe sabit kalır, tutulan köşe imleci izler
        const pts = this.getPoints();
        const opposite = pts[(grip.index + 2) % 4];
        const x = Math.min(opposite.x, pos.x);
        const y = Math.min(opposite.y, pos.y);
        const w = Math.abs(pos.x - opposite.x);
        const h = Math.abs(pos.y - opposite.y);
        if (w < 1e-9 || h < 1e-9) return false;
        g.x = x; g.y = y; g.width = w; g.height = h;
        return true;
      }

      case 'radius': {
        const r = HaritaCAD.Geometry.distance({ x: g.cx, y: g.cy }, pos);
        if (r < 1e-9) return false;
        g.radius = r;
        return true;
      }

      case 'angle': {
        const ang = Math.atan2(pos.y - g.cy, pos.x - g.cx);
        if (grip.index === 0) g.startAngle = ang;
        else g.endAngle = ang;
        return true;
      }

      default:
        return false;
    }
  }

  /**
   * Kenar ortası tutamacı sürüklendiğinde o kenara yeni köşe ekler.
   * @returns {number|null} eklenen köşenin dizini
   */
  insertVertexAt(edgeIndex, pos) {
    if (this.type !== 'polyline' && this.type !== 'polygon') return null;
    const pts = this.geometry.points;
    if (edgeIndex < 0 || edgeIndex >= pts.length) return null;
    const at = edgeIndex + 1;
    pts.splice(at, 0, { x: pos.x, y: pos.y });
    return at;
  }

  /**
   * Bir köşeyi siler. Polyline en az 2, poligon en az 3 köşe korumalıdır.
   * @returns {boolean} silindi mi
   */
  removeVertexAt(index) {
    if (this.type !== 'polyline' && this.type !== 'polygon') return false;
    const pts = this.geometry.points;
    const min = this.type === 'polygon' ? 3 : 2;
    if (pts.length <= min || index < 0 || index >= pts.length) return false;
    pts.splice(index, 1);
    return true;
  }

  splitAtPoint(pos) {
    if (this.type === 'line') {
      const p1 = { x: this.geometry.x1, y: this.geometry.y1 };
      const p2 = { x: this.geometry.x2, y: this.geometry.y2 };
      const proj = HaritaCAD.Geometry.pointOnSegment(pos, p1, p2);
      const f1 = this.clone();
      f1.geometry = { x1: p1.x, y1: p1.y, x2: proj.x, y2: proj.y };
      const f2 = this.clone();
      f2.geometry = { x1: proj.x, y1: proj.y, x2: p2.x, y2: p2.y };
      return [f1, f2];
    }
    if (this.type === 'polyline') {
      const pts = this.geometry.points;
      if (pts.length < 2) return null;
      const Geo = HaritaCAD.Geometry;
      let bestSeg = 0, bestDist = Infinity, bestProj = pos;
      for (let i = 0; i < pts.length - 1; i++) {
        const proj = Geo.pointOnSegment(pos, pts[i], pts[i + 1]);
        const d = Geo.distance(pos, proj);
        if (d < bestDist) { bestDist = d; bestSeg = i; bestProj = proj; }
      }
      const pts1 = pts.slice(0, bestSeg + 1);
      pts1.push(bestProj);
      const pts2 = [bestProj, ...pts.slice(bestSeg + 1)];

      const f1 = this.clone();
      f1.geometry = { points: pts1 };
      const f2 = this.clone();
      f2.geometry = { points: pts2 };
      return [f1, f2];
    }
    return null;
  }

  // a-b doğrusuna göre yansıtma (ayna)
  mirror(a, b) {
    const Geo = HaritaCAD.Geometry;
    const g = this.geometry;
    const M = (p) => Geo.mirrorPoint(p, a, b);
    if(this.type==='spline') {HaritaCAD.transformFeature(this,p=>({...M(p),z:p.z||0}),false,-1,1,0);return;}

    switch (this.type) {
      case 'point':
      case 'text': {
        const r = M({ x: g.x, y: g.y });
        g.x = r.x; g.y = r.y;
        break;
      }
      case 'line': {
        const r1 = M({ x: g.x1, y: g.y1 });
        const r2 = M({ x: g.x2, y: g.y2 });
        g.x1 = r1.x; g.y1 = r1.y; g.x2 = r2.x; g.y2 = r2.y;
        break;
      }
      case 'polyline':
      case 'polygon':
        for (const p of g.points) {
          const r = M(p);
          p.x = r.x; p.y = r.y;
        }
        break;
      case 'circle': {
        const r = M({ x: g.cx, y: g.cy });
        g.cx = r.x; g.cy = r.y;
        break;
      }
      case 'arc': {
        const r = M({ x: g.cx, y: g.cy });
        const axis = Geo.angle(a, b);
        // Yansımada dönüş yönü tersine döner → başlangıç/bitiş açıları yer değiştirir
        const s = 2 * axis - g.startAngle;
        const e = 2 * axis - g.endAngle;
        g.cx = r.x; g.cy = r.y;
        g.startAngle = e; g.endAngle = s;
        break;
      }
      case 'rectangle': {
        const pts = this.getPoints().map(M);
        this.type = 'polygon';
        this.geometry = { points: pts };
        break;
      }
    }
  }

  /**
   * Bu objenin paralelini (offset) üretir. Kaynağı değiştirmez.
   * @param {number} dist - işaretli mesafe (+ sol taraf, - sağ taraf)
   * @returns {HaritaCAD.Feature|null} desteklenmeyen tiplerde null
   */
  offsetClone(dist) {
    const Geo = HaritaCAD.Geometry;
    const g = this.geometry;

    switch (this.type) {
      case 'line': {
        const pts = Geo.offsetPoints([{ x: g.x1, y: g.y1 }, { x: g.x2, y: g.y2 }], dist, false);
        if (!pts) return null;
        const f = this.clone();
        f.geometry = { x1: pts[0].x, y1: pts[0].y, x2: pts[1].x, y2: pts[1].y };
        return f;
      }
      case 'polyline': {
        const pts = Geo.offsetPoints(g.points, dist, false);
        if (!pts) return null;
        const f = this.clone();
        f.geometry = { points: pts };
        return f;
      }
      case 'polygon': {
        const pts = Geo.offsetPoints(g.points, dist, true);
        if (!pts) return null;
        const f = this.clone();
        f.geometry = { points: pts };
        return f;
      }
      case 'rectangle': {
        const pts = Geo.offsetPoints(this.getPoints(), dist, true);
        if (!pts) return null;
        const f = this.clone();
        f.type = 'polygon';
        f.geometry = { points: pts };
        return f;
      }
      case 'circle':
      case 'arc': {
        const radius = g.radius + dist;
        if (radius <= 1e-9) return null;
        const f = this.clone();
        f.geometry.radius = radius;
        return f;
      }
      default:
        return null;   // nokta ve yazı için paralel tanımsız
    }
  }

  scale(center, factor) {
    const Geo = HaritaCAD.Geometry;
    const g = this.geometry;
    if(this.type==='spline') {HaritaCAD.transformFeature(this,p=>({...Geo.scalePoint(p,center,factor),z:p.z||0}),false,factor,factor,0);return;}
    switch (this.type) {
      case 'point':
      case 'text': {
        const r = Geo.scalePoint({ x: g.x, y: g.y }, center, factor);
        g.x = r.x; g.y = r.y;
        break;
      }
      case 'line': {
        const r1 = Geo.scalePoint({ x: g.x1, y: g.y1 }, center, factor);
        const r2 = Geo.scalePoint({ x: g.x2, y: g.y2 }, center, factor);
        g.x1 = r1.x; g.y1 = r1.y; g.x2 = r2.x; g.y2 = r2.y;
        break;
      }
      case 'polyline':
      case 'polygon':
        for (const p of g.points) {
          const r = Geo.scalePoint(p, center, factor);
          p.x = r.x; p.y = r.y;
        }
        break;
      case 'circle':
      case 'arc': {
        const r = Geo.scalePoint({ x: g.cx, y: g.cy }, center, factor);
        g.cx = r.x; g.cy = r.y;
        g.radius *= Math.abs(factor);
        break;
      }
      case 'rectangle':
      case 'image': {                          // resim: sol-alt köşe ölçeklenir, dönüklüğü (g.aci) korunur
        const r = Geo.scalePoint({ x: g.x, y: g.y }, center, factor);
        g.x = r.x; g.y = r.y;
        g.width *= Math.abs(factor);
        g.height *= Math.abs(factor);
        break;
      }
    }
  }

  // Feature'a mesafe (ekran piksel cinsinden)
  /**
   * Ekran noktası bu nesnenin ALANININ içinde mi?
   * Yalnız kapalı nesneler için anlamlıdır. Seçimde, kenara yakın hiçbir
   * nesne bulunamadığında son çare olarak kullanılır.
   */
  icindeMi(screenPoint, vp) {
    const Geo = HaritaCAD.Geometry;
    const g = this.geometry;
    if (this.type === 'polygon' || this.type === 'rectangle') {
      const pts = (this.type === 'rectangle') ? this.getPoints() : (g.points || []);
      if (pts.length < 3) return false;
      return Geo.pointInPolygon(screenPoint, pts.map(p => vp.worldToScreen(p.x, p.y)));
    }
    if (this.type === 'circle') {
      const sc = vp.worldToScreen(g.cx, g.cy);
      return Geo.distance(screenPoint, sc) <= g.radius * vp.zoom;
    }
    if (this.type === 'image') {
      const a = vp.worldToScreen(g.x, g.y + g.height), b = vp.worldToScreen(g.x + g.width, g.y);
      return screenPoint.x >= Math.min(a.x, b.x) && screenPoint.x <= Math.max(a.x, b.x)
          && screenPoint.y >= Math.min(a.y, b.y) && screenPoint.y <= Math.max(a.y, b.y);
    }
    return false;
  }

  /** Ekrandaki kapladığı alan (piksel²) — küçük nesne seçimde öncelikli olsun diye. */
  ekranAlani(vp) {
    const b = this.getBounds();
    if (!b || !isFinite(b.minX)) return Infinity;
    const a = vp.worldToScreen(b.minX, b.minY), c = vp.worldToScreen(b.maxX, b.maxY);
    return Math.abs((c.x - a.x) * (c.y - a.y)) || 1;
  }

  distanceToScreenPoint(screenPoint, viewport, layer) {
    const Geo = HaritaCAD.Geometry;
    const g = this.geometry;
    const vp = viewport;
    if(this.type==='spline') {
      const pts=HaritaCAD.Spline.sample(g,.25/vp.zoom).map(p=>vp.worldToScreen(p.x,p.y));
      let min=Infinity;for(let i=1;i<pts.length;i++)min=Math.min(min,Geo.distanceToSegment(screenPoint,pts[i-1],pts[i]));return min;
    }

    switch (this.type) {
      case 'point': {
        const sp = vp.worldToScreen(g.x, g.y);
        return Geo.distance(screenPoint, sp);
      }
      case 'line': {
        const s1 = vp.worldToScreen(g.x1, g.y1);
        const s2 = vp.worldToScreen(g.x2, g.y2);
        return Geo.distanceToSegment(screenPoint, s1, s2);
      }
      case 'polyline': {
        let minDist = Infinity;
        for (let i = 1; i < g.points.length; i++) {
          const s1 = vp.worldToScreen(g.points[i - 1].x, g.points[i - 1].y);
          const s2 = vp.worldToScreen(g.points[i].x, g.points[i].y);
          minDist = Math.min(minDist, Geo.distanceToBulgedSegment(screenPoint, s1, s2, -(g.points[i-1].bulge || 0)));
        }
        return minDist;
      }
      case 'polygon': {
        let minDist = Infinity;
        for (let i = 0; i < g.points.length; i++) {
          const j = (i + 1) % g.points.length;
          const s1 = vp.worldToScreen(g.points[i].x, g.points[i].y);
          const s2 = vp.worldToScreen(g.points[j].x, g.points[j].y);
          minDist = Math.min(minDist, Geo.distanceToBulgedSegment(screenPoint, s1, s2, -(g.points[i].bulge || 0)));
        }
        // NOT: Alanın İÇİNDE olmak artık 0 döndürmez. Eskiden döndürüyordu ve
        // bu yüzden büyük bir çokgenin (üçgen model, parsel, tarama) içine
        // yapılan her tık o çokgeni seçiyordu; altındaki çizgiyi ya da noktayı
        // seçmek imkânsızdı. Alan seçimi artık ayrı bir yedek yoldur
        // (bkz. icindeMi + pickFeature).
        return minDist;
      }
      case 'circle': {
        const sc = vp.worldToScreen(g.cx, g.cy);
        const sr = g.radius * vp.zoom;
        const dist = Geo.distance(screenPoint, sc);
        return Math.abs(dist - sr);
      }
      case 'rectangle': {
        const pts = this.getPoints();
        let minDist = Infinity;
        for (let i = 0; i < 4; i++) {
          const j = (i + 1) % 4;
          const s1 = vp.worldToScreen(pts[i].x, pts[i].y);
          const s2 = vp.worldToScreen(pts[j].x, pts[j].y);
          minDist = Math.min(minDist, Geo.distanceToSegment(screenPoint, s1, s2));
        }
        return minDist;
      }
      case 'arc': {
        const sc = vp.worldToScreen(g.cx, g.cy);
        const sr = g.radius * vp.zoom;
        return Geo.distanceToArc(screenPoint,{cx:sc.x,cy:sc.y,radius:sr,startAngle:-g.startAngle,endAngle:-g.endAngle,counterClockwise:false});
      }
      case 'text': {
        // Yazının GÖRÜNEN harflerinin kutusu (Renderer.yaziSecimKoseleri: çizimle aynı
        // yerleşim, ölçülen harf sınırları; tabakanın sabit piksel boyu için `layer`).
        // Harflerin üstüne yapılan tık yazıyı seçer; dayanak noktasına nişan almak
        // gerekmez. Ölçülemiyorsa (Node) yazı boyu kutusu.
        if (this.style && this.style.fontSize === 0) return Infinity;   // boyu 0: çizilmez, tıklanmaz
        const R = HaritaCAD.Renderer;
        const kose = (R && typeof R.yaziSecimKoseleri === 'function' && R.yaziSecimKoseleri(this, layer, vp))
          || this.yaziKoseleri().map(p => vp.worldToScreen(p.x, p.y));
        if (Geo.pointInPolygon(screenPoint, kose)) return 0;
        let en = Infinity;
        for (let i = 0; i < 4; i++)
          en = Math.min(en, Geo.distanceToSegment(screenPoint, kose[i], kose[(i + 1) % 4]));
        // Çok küçük görünen yazıda dayanak noktası da hedef sayılsın
        return Math.min(en, Geo.distance(screenPoint, vp.worldToScreen(g.x, g.y)));
      }
      default: return Infinity;
    }
  }
};

/**
 * TABAKA ADI BÜYÜK HARF (20.11.2026, kullanıcı: "tabaka adlarında sadece büyük harf olsun; Caps Lock kapalı olsa da
 * tabaka adı büyük yazılsın" — Netcad gibi). Türkçe kurallı: i → İ, ı → I.
 */
HaritaCAD.tabakaAdi = (s) => String(s == null ? '' : s).toLocaleUpperCase('tr-TR');

/** Yazarken anında büyütür (imleç yerinde kalır; yapıştırma dahil). */
HaritaCAD.tabakaAdiKutusu = (el) => {
  if (!el || el._tabakaAdi) return el;
  el._tabakaAdi = true;
  el.addEventListener('input', () => {
    const u = HaritaCAD.tabakaAdi(el.value);
    if (u === el.value) return;
    const a = el.selectionStart, b = el.selectionEnd;
    el.value = u;
    try { el.setSelectionRange(a, b); } catch (e) { /* imleç yok */ }
  });
  return el;
};

// ============================================================
//  LAYER (Katman)
// ============================================================
HaritaCAD.Layer = class Layer {
  constructor(name, options = {}) {
    this.id = HaritaCAD.generateId();
    this.name = name;
    this.features = [];
    this.visible = true;
    this.locked = false;
    this.color = options.color || '#00ff88';
    this.lineWidth = options.lineWidth ?? 0;
    this.lineStyle = options.lineStyle || 'solid';
    this.opacity = options.opacity || 1;
    this.pointSize = options.pointSize || 5;
    // Netcad "Tabaka Özellikleri" ayarları (katmana çift tık)
    Object.assign(this, Layer.NETCAD_VARSAYILAN);
  }

  /**
   * Standart: gösterim izinleri (Görünüm sekmesindeki genel anahtar da açık
   * olmalı), yazdırılabilirlik. Ölçek: ölçeğe bağlı görünürlük, ölçekten
   * bağımsız sabit piksel kalınlık/yazı. Nokta: nokta büyüklüğü. Çizgi:
   * kalınlıklar tabakadan. Alan: tarama deseni, tarama rengi, saydamlık.
   */
  static get NETCAD_VARSAYILAN() {
    return {
      alanSinirlari: true, noktaAdlari: true, noktaKodlari: true, noktaKotlari: true,
      yazdirilabilir: true, katiTarama: false, alanAdlari: true,
      olcekAraligi: false, olcekMin: 0, olcekMax: 100000000,
      sabitKalinlik: 0, sabitYazi: 0,
      noktaBuyuklugu: 0,
      kalinlikTabakadan: false,
      tarama: 'yok', taramaRengi: null, saydam: false, saydamlik: 50,
      // Netcad'de olan, HaritaCAD çiziminde henüz etkisi olmayan (saklanan) ayarlar
      balastrolar: false,
      // NCZ dosyasındaki Balastrolar biti (20.11.2026, kullanıcı: "balastrolar katmanlarda ve referanslarda otomatik
      // açık geliyor, öyle gelmesin; lazım olursa katman özelliklerinden açarım"). Netcad dosyalarında bit tabakaların
      // çoğunda dolu (PLT_İMAR: 62 tabakanın 61'i); açılışta balastrolar KAPALI gelir, bit yalnız NCZ'ye geri yazılmak
      // için saklanır. Kullanıcı Tabaka Özellikleri'nde balastroyu değiştirirse onun seçimi geçer (bu alan düşer).
      balastroDosyada: false,
      alanMerkezSembol: false, kalemNo: 1,
      hizliEgri: true, hizliEgriAralik: 5, yonOku: false,
      ucAlanRenk: null, ucDolu: true, ucDisCizgi: true, ucCizgiRenk: '#808080', ucCizgiGenislik: 0,
      ucRakim: 'zemin', ucYanlar: false
    };
  }

  /** Netcad'de "0" sistem katmanıdır: adı değiştirilemez, silinemez. */
  get sistemMi() { return this.name === '0'; }

  ayarlariAl() {
    const o = { color: this.color, lineWidth: this.lineWidth, lineStyle: this.lineStyle,
                pointSize: this.pointSize, locked: this.locked, name: this.name };
    for (const k of Object.keys(Layer.NETCAD_VARSAYILAN)) o[k] = this[k];
    return o;
  }

  ayarlariYukle(o) {
    if (!o) return;
    for (const k of Object.keys(Layer.NETCAD_VARSAYILAN)) if (o[k] !== undefined) this[k] = o[k];
  }

  addFeature(feature) {
    this.features.push(feature);
  }

  removeFeature(featureId) {
    this.features = this.features.filter(f => f.id !== featureId);
  }

  getFeature(featureId) {
    return this.features.find(f => f.id === featureId);
  }
};

// ============================================================
//  HISTORY (Geri Al / Yinele)
// ============================================================
HaritaCAD.History = class History {
  constructor(maxSize = 200) {
    this.undoStack = [];
    this.redoStack = [];
    this.maxSize = maxSize;
  }

  /* Geçmişe giren her işlem, geri alma ve yineleme projeyi DEĞİŞTİ sayar (12.11.2026). Eskiden yalnız Project
     yöntemleri `modified`ı koyuyordu; geçmişe doğrudan yazan araçlar (20 yer) koymayınca kapatırken
     "kaydedilsin mi?" sorulmuyordu. `proje` Project kurucusunda bağlanır. */
  _degisti() { if (this.proje) this.proje.modified = true; }

  push(action) {
    this.undoStack.push(action);
    if (this.undoStack.length > this.maxSize) this.undoStack.shift();
    this.redoStack = [];
    this._degisti();
    History._bildir();
  }

  undo() {
    const action = this.undoStack.pop();
    if (action) { action.undo(); this.redoStack.push(action); this._degisti(); }
    History._bildir();
    return action || null;
  }

  redo() {
    const action = this.redoStack.pop();
    if (action) { action.redo(); this.undoStack.push(action); this._degisti(); }
    History._bildir();
    return action || null;
  }

  canUndo() { return this.undoStack.length > 0; }
  canRedo() { return this.redoStack.length > 0; }
  clear() { this.undoStack = []; this.redoStack = []; History._bildir(); }

  /** Onay bekleyen bir işlemden önceki durum: İptal edilirse geriSar ile işlem hiç yapılmamış olur. */
  anlik() {
    return { undo: this.undoStack.slice(), redo: this.redoStack.slice(), modified: !!(this.proje && this.proje.modified) };
  }

  /** Yığınları ve "değişti" işaretini anlik() durumuna döndürür (undo gibi yineleme adımı bırakmaz). */
  geriSar(a) {
    this.undoStack = a.undo.slice();
    this.redoStack = a.redo.slice();
    if (this.proje) this.proje.modified = a.modified;
    History._bildir();
  }

  /** Geçmiş değişince (Geri Al / Yinele düğmeleri hemen güncellensin) */
  static _bildir() { if (typeof History.dinleyici === 'function') { try { History.dinleyici(); } catch (e) { /* arayüz yoksa */ } } }
};

// ============================================================
//  PROJECT (Proje)
// ============================================================
HaritaCAD.Project = class Project {
  constructor() {
    this.name = 'Yeni Proje';
    this.filePath = null;
    this.layers = [];
    this.activeLayerId = null;
    this.coordinateSystem = 'ITRF96';
    this.modified = false;
    this.history = new HaritaCAD.History();
    this.history.proje = this;                 // geçmişe giren her işlem projeyi "değişti" sayar

    // Netcad gibi yeni projede TEK katman: "0" (sistem katmanı).
    // (Eskiden Varsayılan/Arazi/Bina/Yol/Parsel boş katmanları geliyordu.)
    this.layers.push(new HaritaCAD.Layer('0', { color: '#58a6ff' }));
    this.activeLayerId = this.layers[0].id;
  }

  getActiveLayer() {
    return this.layers.find(l => l.id === this.activeLayerId) || this.layers[0];
  }

  setActiveLayer(layerId) {
    this.activeLayerId = layerId;
  }

  addLayer(name, options = {}) {
    const layer = new HaritaCAD.Layer(name, options);
    this.layers.push(layer);
    return layer;
  }

  removeLayer(layerId) {
    this.layers = this.layers.filter(l => l.id !== layerId);
    if (this.layers.length === 0) {
      const def = new HaritaCAD.Layer('0', { color: '#58a6ff' });
      this.layers.push(def);
    }
    if (this.activeLayerId === layerId) {
      this.activeLayerId = this.layers[0].id;
    }
    return true;
  }

  deleteLayer(layerId) {
    return this.removeLayer(layerId);
  }

  getAllFeatures() {
    const result = [];
    for (const layer of this.layers) {
      for (const feature of layer.features) {
        result.push({ feature, layer });
      }
    }
    return result;
  }

  findFeatureById(featureId) {
    for (const layer of this.layers) {
      const feature = layer.features.find(f => f.id === featureId);
      if (feature) return { feature, layer };
    }
    return null;
  }

  addFeature(feature, targetLayer = null) {
    const layer = targetLayer || this.getActiveLayer();
    if (!layer || layer.locked) return false;
    layer.addFeature(feature);
    this.modified = true;

    this.history.push({
      type: 'add-feature',
      undo: () => { layer.removeFeature(feature.id); },
      redo: () => { layer.addFeature(feature); }
    });
    return true;
  }

  /** Tabaka değişince renk tabakadan alınır; yazı biçimi ve geometri korunur. */
  moveFeaturesToLayer(featureIds, targetLayer, onChange) {
    if (!this.layers.includes(targetLayer)) throw Error('Hedef tabaka bulunamadı.');
    const hits = [...new Set(featureIds)].map(id => this.findFeatureById(id));
    if (hits.some(x => !x)) throw Error('Seçilen nesne artık projede yok.');
    if (targetLayer.locked || hits.some(x => x.layer.locked)) throw Error('Kilitli tabakaya veya kilitli tabakadan taşıma yapılamaz.');
    const rows = hits.filter(x => x.layer !== targetLayer || x.feature.style?.color != null);
    if (!rows.length) return 0;
    const layers = [...new Set([targetLayer, ...rows.map(x => x.layer)])];
    const snapshot = () => ({
      layers: layers.map(layer => ({layer, features: layer.features.slice()})),
      objects: rows.map(({feature}) => ({feature, style: feature.style ? {...feature.style} : feature.style,
        properties: feature.properties ? {...feature.properties} : feature.properties}))
    });
    const before = snapshot();
    for (const {feature, layer} of rows) {
      if (layer !== targetLayer) { layer.removeFeature(feature.id); targetLayer.addFeature(feature); }
      feature.properties = {...feature.properties, layer: targetLayer.name};
      if (feature.style) { feature.style = {...feature.style}; delete feature.style.color; }
    }
    const after = snapshot();
    const restore = state => {
      for (const row of state.layers) row.layer.features = row.features.slice();
      for (const row of state.objects) {
        row.feature.style = row.style ? {...row.style} : row.style;
        row.feature.properties = row.properties ? {...row.properties} : row.properties;
      }
      this.modified = true;
      if (onChange) onChange();
    };
    this.modified = true;
    this.history.push({type:'change-layer', undo:()=>restore(before), redo:()=>restore(after)});
    if (onChange) onChange();
    return rows.length;
  }

  /**
   * ÜST ÜSTE KOPYA anahtarı (13.11.2026): aynı tabakada türü, geometrisi (1e-6'ya yuvarlanmış; anahtar sırası
   * önemsiz), adı ve kodu aynı objeler birbirinin kopyasıdır. Kullanıcının NCZ'sinde bir alan 12 kez üst üste
   * duruyordu: Sil en üsttekini siliyor, alttaki aynısı görünmeye devam ettiği için "silinmiyor" sanılıyordu.
   */
  static kopyaAnahtari(f, layerId) {
    const kanon = (v) => Array.isArray(v) ? '[' + v.map(kanon).join(',') + ']'
      : (v && typeof v === 'object') ? '{' + Object.keys(v).filter(k => v[k] !== undefined).sort().map(k => k + ':' + kanon(v[k])).join(',') + '}'
      : typeof v === 'number' ? String(Math.round(v * 1e6) / 1e6) : JSON.stringify(v);
    const p = f.properties || {};
    // Nokta ve yazıda ad / kod objenin kendisidir (aynı yerde iki ayrı nokta olabilir). Çizgi, alan, daire ve yayda ad
    // çoğu zaman otomatik numaradır (Alan Özellikleri: 1, 2, 3…): aynı geometri farklı numarayla kopya sayılır
    // (24.11.2026 — üst üste alanlar Çift Objeleri Sil'de görünmüyordu, köşelerinden silinirken noktalar gidiyordu).
    const adli = f.type === 'point' || f.type === 'text';
    return [f.type, layerId, kanon(f.geometry || {}), adli ? (p.name ?? '') : '', adli ? (p.code ?? p.kod ?? '') : ''].join('|');
  }

  /**
   * Üst üste kopya grupları: [{layer, features: [f1, f2, …]}] — her grupta en az 2 obje, ilki tabakada ilk duran
   * (bırakılacak olan). kapsam (Set<Feature>) verilirse yalnız onlardan birini içeren gruplar.
   */
  ustUsteKopyalar(kapsam = null) {
    const gruplar = [];
    for (const l of this.layers) {
      const m = new Map();
      for (const f of l.features) {
        const k = HaritaCAD.Project.kopyaAnahtari(f, l.id), g = m.get(k);
        if (g) g.push(f); else m.set(k, [f]);
      }
      for (const g of m.values()) if (g.length > 1 && (!kapsam || g.some(f => kapsam.has(f)))) gruplar.push({ layer: l, features: g });
    }
    return gruplar;
  }

  /** deleteFeatures() sonucundaki objelerin aynı tabakada AYNI YERDE kalan kopya sayısı (Sil iletisi için). */
  kalanKopyaSayisi(silinenler) {
    // Ön süzgeç (tür + köşe sayısı + ilk koordinat): büyük tabakada her objenin tam anahtarı hesaplanmasın
    const hizli = (f) => {
      const g = f.geometry || {}, p = (g.points && g.points[0]) || g;
      return f.type + '|' + (g.points ? g.points.length : 0) + '|' + Math.round(Number(p.x ?? g.x1 ?? g.cx ?? 0) * 1e3);
    };
    const aranan = new Map();                     // layerId → {hizli: Set, tam: Set}
    for (const { feature, layerId } of silinenler || []) {
      if (!aranan.has(layerId)) aranan.set(layerId, { hizli: new Set(), tam: new Set() });
      const a = aranan.get(layerId);
      a.hizli.add(hizli(feature)); a.tam.add(HaritaCAD.Project.kopyaAnahtari(feature, layerId));
    }
    let n = 0;
    for (const [layerId, a] of aranan) {
      const l = this.layers.find(x => x.id === layerId);
      if (l) for (const f of l.features) if (a.hizli.has(hizli(f)) && a.tam.has(HaritaCAD.Project.kopyaAnahtari(f, layerId))) n++;
    }
    return n;
  }

  deleteFeatures(featureIds) {
    const deleted = [];
    for (const id of featureIds) {
      const result = this.findFeatureById(id);
      if (result) {
        result.layer.removeFeature(id);
        deleted.push({ feature: result.feature, layerId: result.layer.id });
      }
    }
    if (deleted.length > 0) {
      this.modified = true;
      const self = this;
      this.history.push({
        type: 'delete-features',
        undo: () => {
          for (const d of deleted) {
            const layer = self.layers.find(l => l.id === d.layerId);
            if (layer) layer.addFeature(d.feature);
          }
        },
        redo: () => {
          for (const d of deleted) {
            const layer = self.layers.find(l => l.id === d.layerId);
            if (layer) layer.removeFeature(d.feature.id);
          }
        }
      });
    }
    return deleted;
  }

  moveFeatures(featureIds, dx, dy) {
    const features = [];
    for (const id of featureIds) {
      const r = this.findFeatureById(id);
      if (r) { r.feature.translate(dx, dy); features.push(r.feature); }
    }
    if (features.length > 0) {
      this.modified = true;
      this.history.push({
        type: 'move-features',
        undo: () => { for (const f of features) f.translate(-dx, -dy); },
        redo: () => { for (const f of features) f.translate(dx, dy); }
      });
    }
  }

  rotateFeatures(featureIds, center, angleDeg) {
    const features = [];
    for (const id of featureIds) {
      const r = this.findFeatureById(id);
      if (r) { r.feature.rotate(center, angleDeg); features.push(r.feature); }
    }
    if (features.length > 0) {
      this.modified = true;
      this.history.push({
        type: 'rotate-features',
        undo: () => { for (const f of features) f.rotate(center, -angleDeg); },
        redo: () => { for (const f of features) f.rotate(center, angleDeg); }
      });
    }
  }

  scaleFeatures(featureIds, center, factor) {
    const features = [];
    for (const id of featureIds) {
      const r = this.findFeatureById(id);
      if (r) { r.feature.scale(center, factor); features.push(r.feature); }
    }
    if (features.length > 0) {
      this.modified = true;
      this.history.push({
        type: 'scale-features',
        undo: () => { for (const f of features) f.scale(center, 1 / factor); },
        redo: () => { for (const f of features) f.scale(center, factor); }
      });
    }
  }

  // ----------------------------------------------------------
  //  DÜZENLEME İŞLEMLERİ (kopyala / ayna / paralel / kırp / uzat)
  // ----------------------------------------------------------

  // Geometri anlık görüntüsü — tip değiştiren işlemlerde de doğru geri alır
  _snapshot(features) {
    return features.map(f => ({
      f,
      type: f.type,
      visible:f.visible!==false,
      geometry: JSON.parse(JSON.stringify(f.geometry)),
      style: f.style ? JSON.parse(JSON.stringify(f.style)) : null
    }));
  }

  _restoreSnapshot(snapshot) {
    for (const s of snapshot) {
      s.f.type = s.type;
      if(Object.prototype.hasOwnProperty.call(s,'visible'))s.f.visible=s.visible;
      s.f.geometry = JSON.parse(JSON.stringify(s.geometry));
      if(Object.prototype.hasOwnProperty.call(s,'style')) s.f.style=s.style?JSON.parse(JSON.stringify(s.style)):null;
    }
  }

  // Birden çok objeyi tek geri alma adımıyla ekler
  addFeatures(features, targetLayer = null) {
    const layer = targetLayer || this.getActiveLayer();
    if (!layer || layer.locked || features.length === 0) return false;
    for (const f of features) layer.addFeature(f);
    this.modified = true;
    this.history.push({
      type: 'add-features',
      undo: () => { for (const f of features) layer.removeFeature(f.id); },
      redo: () => { for (const f of features) layer.addFeature(f); }
    });
    return true;
  }

  // Katman ve nesne sırasını koruyarak birden çok dönüşümü tek geçmiş adımında uygular.
  replaceFeatureGroups(groups, actionType='replace-feature-groups') {
    const byLayer=new Map();
    for(const group of groups) {
      const {feature,layer,features}=group;
      if(!layer||layer.locked||!layer.features.includes(feature)||!Array.isArray(features)) continue;
      if(!byLayer.has(layer)) byLayer.set(layer,new Map());
      byLayer.get(layer).set(feature,features);
    }
    const changes=[];
    for(const [layer,replacements] of byLayer) {
      const before=layer.features.slice();
      const after=before.flatMap(f=>replacements.has(f)?replacements.get(f):[f]);
      changes.push({layer,before,after});
    }
    if(!changes.length) return false;
    for(const c of changes) c.layer.features=c.after.slice();
    this.modified=true;
    this.history.push({type:actionType,
      undo:()=>{for(const c of changes)c.layer.features=c.before.slice();},
      redo:()=>{for(const c of changes)c.layer.features=c.after.slice();}});
    return true;
  }

  // Eski objeleri kaldırıp yenilerini tek adımda koyar (kırp/uzat/böl için)
  replaceFeatures(oldIds, newFeatures) {
    const removed = [];
    for (const id of oldIds) {
      const r = this.findFeatureById(id);
      if (r) {
        r.layer.removeFeature(id);
        removed.push({ feature: r.feature, layer: r.layer });
      }
    }
    const layer = (removed[0] && removed[0].layer) || this.getActiveLayer();
    for (const f of newFeatures) layer.addFeature(f);
    this.modified = true;
    this.history.push({
      type: 'replace-features',
      undo: () => {
        for (const f of newFeatures) layer.removeFeature(f.id);
        for (const r of removed) r.layer.addFeature(r.feature);
      },
      redo: () => {
        for (const r of removed) r.layer.removeFeature(r.feature.id);
        for (const f of newFeatures) layer.addFeature(f);
      }
    });
    return newFeatures;
  }

  // Seçili objeleri dx,dy kadar ötelenmiş kopyalarıyla çoğaltır
  copyFeatures(featureIds, dx, dy) {
    const clones = [];
    for (const id of featureIds) {
      const r = this.findFeatureById(id);
      if (!r || r.layer.locked) continue;
      const c = r.feature.clone();
      c.translate(dx, dy);
      c.selected = false;
      r.layer.addFeature(c);
      clones.push({ feature: c, layer: r.layer });
    }
    if (clones.length > 0) {
      this.modified = true;
      this.history.push({
        type: 'copy-features',
        undo: () => { for (const c of clones) c.layer.removeFeature(c.feature.id); },
        redo: () => { for (const c of clones) c.layer.addFeature(c.feature); }
      });
    }
    return clones.map(c => c.feature);
  }

  /**
   * Objeleri a-b ekseninde yansıtır.
   * @param {boolean} keepOriginal - true ise orijinal kalır, yansıması kopya olarak eklenir
   */
  mirrorFeatures(featureIds, a, b, keepOriginal = false) {
    if (keepOriginal) {
      const clones = [];
      for (const id of featureIds) {
        const r = this.findFeatureById(id);
        if (!r || r.layer.locked) continue;
        const c = r.feature.clone();
        c.mirror(a, b);
        c.selected = false;
        r.layer.addFeature(c);
        clones.push({ feature: c, layer: r.layer });
      }
      if (clones.length > 0) {
        this.modified = true;
        this.history.push({
          type: 'mirror-copy',
          undo: () => { for (const c of clones) c.layer.removeFeature(c.feature.id); },
          redo: () => { for (const c of clones) c.layer.addFeature(c.feature); }
        });
      }
      return clones.map(c => c.feature);
    }

    const features = [];
    for (const id of featureIds) {
      const r = this.findFeatureById(id);
      if (r && !r.layer.locked) features.push(r.feature);
    }
    if (features.length === 0) return [];

    const before = this._snapshot(features);
    for (const f of features) f.mirror(a, b);
    const after = this._snapshot(features);

    this.modified = true;
    this.history.push({
      type: 'mirror-features',
      undo: () => this._restoreSnapshot(before),
      redo: () => this._restoreSnapshot(after)
    });
    return features;
  }

  /**
   * Objelerin paralelini üretip aynı katmana ekler.
   * @param {number} dist - işaretli mesafe (+ sol, - sağ)
   */
  offsetFeatures(featureIds, dist) {
    const created = [];
    for (const id of featureIds) {
      const r = this.findFeatureById(id);
      if (!r || r.layer.locked) continue;
      const off = r.feature.offsetClone(dist);
      if (!off) continue;
      off.selected = false;
      r.layer.addFeature(off);
      created.push({ feature: off, layer: r.layer });
    }
    if (created.length > 0) {
      this.modified = true;
      this.history.push({
        type: 'offset-features',
        undo: () => { for (const c of created) c.layer.removeFeature(c.feature.id); },
        redo: () => { for (const c of created) c.layer.addFeature(c.feature); }
      });
    }
    return created.map(c => c.feature);
  }

  /**
   * Canlı sürükleme için: değişiklik öncesi anlık görüntü alınır,
   * geometri doğrudan değiştirilir, sürükleme bitince buradan
   * tek bir geri alma adımı kaydedilir.
   */
  snapshotFeatures(features) {
    return this._snapshot(features);
  }

  commitGeometryChange(features, before, actionType = 'edit-geometry') {
    if (!features.length || !before.length) return false;
    // Hiçbir şey değişmediyse geçmişi kirletme
    const after = this._snapshot(features);
    const changed = after.some((s, i) =>
      s.type !== before[i].type ||
      (s.visible!==false)!==(before[i].visible!==false) ||
      JSON.stringify(s.geometry) !== JSON.stringify(before[i].geometry) ||
      JSON.stringify(s.style) !== JSON.stringify(before[i].style ?? null));
    if (!changed) return false;

    this.modified = true;
    this.history.push({
      type: actionType,
      undo: () => this._restoreSnapshot(before),
      redo: () => this._restoreSnapshot(after)
    });
    return true;
  }

  // Tek bir objenin geometrisini geri alınabilir biçimde değiştirir (uzat için)
  applyGeometryChange(featureId, mutator, actionType = 'edit-geometry') {
    const r = this.findFeatureById(featureId);
    if (!r || r.layer.locked) return false;

    const before = this._snapshot([r.feature]);
    const ok = mutator(r.feature);
    if (ok === false) return false;
    const after = this._snapshot([r.feature]);

    this.modified = true;
    this.history.push({
      type: actionType,
      undo: () => this._restoreSnapshot(before),
      redo: () => this._restoreSnapshot(after)
    });
    return true;
  }

  deselectAll() {
    for (const layer of this.layers) {
      for (const feature of layer.features) {
        feature.selected = false;
      }
    }
  }

  getSelectedFeatures() {
    const selected = [];
    for (const layer of this.layers) {
      for (const feature of layer.features) {
        if (feature.selected) selected.push({ feature, layer });
      }
    }
    return selected;
  }

  getBounds() {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    let hasFeatures = false;
    for (const layer of this.layers) {
      if (!layer.visible) continue;
      for (const feature of layer.features) {
        if (!feature.visible) continue;
        // Sonsuz yardımcı çizgi (DWG XLINE/RAY): AutoCAD'deki gibi çizim sınırına katılmaz
        if (feature.properties && feature.properties.sonsuz) continue;
        hasFeatures = true;
        const b = feature.getBounds();
        if (b.minX < minX) minX = b.minX;
        if (b.minY < minY) minY = b.minY;
        if (b.maxX > maxX) maxX = b.maxX;
        if (b.maxY > maxY) maxY = b.maxY;
      }
    }
    return hasFeatures ? { minX, minY, maxX, maxY } : null;
  }

  // Serileştirme
  /**
   * Görünüm şeridindeki, çizimin içeriğine ait seçeneklerin varsayılanı. Netcad'deki gibi her proje (sekme) kendi
   * değerlerini tutar (project.gorunum, yalnız değiştirilenler); program davranışına ait olanlar (hızlı eğri,
   * blastrolar, obje ipuçları, saydamlık) App._programGorunum'dadır.
   */
  static get GORUNUM_VARSAYILAN() {
    return { showPointNames: true, showPointElevations: true, showPointCodes: false, showAreaNames: false, showAreaBoundaries: true,
      showAreaFills: false, showLineElevations: false, showNotes: false, thickObjects: true, usePens: false, colorMode: 'colored', hatchColored: false };
  }

  toJSON() {
    return {
      name: this.name,
      version: '1.1',
      gorunum: this.gorunum && Object.keys(this.gorunum).length ? this.gorunum : undefined,   // sekmenin görünüm seçenekleri
      coordinateSystem: this.coordinateSystem,
      projectionCrs: this.projectionCrs,
      layers: this.layers.map(l => ({
        id: l.id, name: l.name, visible: l.visible, locked: l.locked,
        color: l.color, lineWidth: l.lineWidth, lineStyle: l.lineStyle,
        opacity: l.opacity, pointSize: l.pointSize,
        netcad: l.ayarlariAl ? l.ayarlariAl() : undefined,
        features: l.features.map(f => ({
          id: f.id, name:f.name, type: f.type, geometry: f.geometry,
          properties: f.properties, style: f.style, visible: f.visible
        }))
      })),
      activeLayerId: this.activeLayerId,
      nczArsiv:this.nczArsiv||undefined,
      acilisUyarisi:this.acilisUyarisi||undefined,
      arazi: this.arazi || undefined,
      yol: this.yol || undefined,
      icmesuyu: this.icmesuyu || undefined,         // tasarım esasları, su ihtiyacı, hesap özetleri
      atiksu: this.atiksu || undefined,             // kanalizasyon ağı, esaslar ve hesap sonuçları
      cbsLocal: this.cbsLocal || undefined,         // çevrimdışı envanter kartları, fotoğraflar ve alanlar
      cbs: this.cbs || undefined,                   // CBS'ten indirilen katmanlar (eşitleme için kayıt kimlikleri)
      referanslar: this._referanslarJSON()         // raster paftalar ve çizim referansları: dosya yolu + ayarlar (içerik gömülmez)
    };
  }

  _referanslarJSON() {
    const R = this.referanslar, out = {};
    if (R && R.rasterlar && R.rasterlar.length)
      out.rasterlar = R.rasterlar.map(r => ({ id: r.id, ad: r.ad, yol: r.yol, gorunur: r.gorunur !== false,
        opaklik: r.opaklik ?? 1, saydam: !!r.saydam, crs: r.crs || null, kayit: r.kayit || null }));
    // Referans çizimleri (Referanslar ▸ Ekle ▸ Çizim): objeleri projeye YAZILMAZ, açılışta dosyadan okunur
    if (R && R.cizimler && R.cizimler.length)
      out.cizimler = R.cizimler.map(m => Object.assign({ id: m.id, ad: m.ad, yol: m.yol || '', gorunur: m.gorunur !== false,
        saydamlik: Number(m.saydamlik) || 0, renkModu: m.renkModu || 'renkli', yazdir: m.yazdir !== false,
        yakalanabilir: !!m.yakalanabilir, kapali: Array.isArray(m.kapali) ? m.kapali.slice() : [] },
        // Veri tabanı (PostGIS) referansı: bağlantı bilgisi ŞİFRESİZ + tablo + görünüm ayarları; kayıtlar yazılmaz
        m.tur === 'postgis' ? { tur: 'postgis', baglanti: { host: m.baglanti.host, port: m.baglanti.port, veritabani: m.baglanti.veritabani,
          kullanici: m.baglanti.kullanici, ssl: m.baglanti.ssl || 'kapali' }, sema: m.sema, tablo: m.tablo, geom: m.geom, geomTur: m.geomTur,
          tabloSrid: m.tabloSrid, hedefSrid: m.hedefSrid, renk: m.renk, etiket: m.etiket || null, filtre: m.filtre || '', limit: m.limit || 20000 }
        // Canlı CBS katmanı: yalnız katman adı ve görünüm ayarları (kayıtlar CBS'te kalır, oturum jetonu yazılmaz)
        : m.tur === 'cbs' ? { tur: 'cbs', tablo: m.tablo, katmanId: m.katmanId == null ? null : m.katmanId, modul: m.modul || '', geom: m.geom || '',
          renk: m.renk || null, etiket: m.etiket || null, otoTazele: Number(m.otoTazele) || 0 } : {}));
    return Object.keys(out).length ? out : undefined;
  }

  static fromJSON(json) {
    if(!json||!Array.isArray(json.layers))throw new Error('Geçerli bir HaritaCAD proje dosyası değil.');
    if(json.arazi?.sym?.veri)HaritaCAD.Project.symDogrula(json.arazi.sym.veri);
    const project = new HaritaCAD.Project();
    project.name = json.name || 'Proje';
    // Görünüm seçenekleri (nokta adı / kotu, alan adı …): yalnız bilinen anahtarlar ve türleri
    if (json.gorunum && typeof json.gorunum === 'object') {
      const V = HaritaCAD.Project.GORUNUM_VARSAYILAN, g = {};
      for (const k of Object.keys(V)) if (k in json.gorunum && typeof json.gorunum[k] === typeof V[k]) g[k] = json.gorunum[k];
      if (Object.keys(g).length) project.gorunum = g;
    }
    project.coordinateSystem = json.coordinateSystem || 'ITRF96';
    project.projectionCrs = json.projectionCrs;
    project.layers = [];

    for (const lj of json.layers) {
      if(!lj||typeof lj.name!=="string"||!Array.isArray(lj.features))throw Error("HCAD tabaka veya nesne listesi geçersiz.");
      const layer = new HaritaCAD.Layer(lj.name, {
        color: lj.color, lineWidth: lj.lineWidth, lineStyle: lj.lineStyle,
        opacity: lj.opacity, pointSize: lj.pointSize
      });
      layer.id = lj.id || layer.id;
      layer.visible = lj.visible !== false;
      layer.locked = lj.locked === true;
      layer.ayarlariYukle(lj.netcad);

      for (const fj of lj.features) {
        if(!fj||typeof fj.type!=="string"||!fj.geometry||typeof fj.geometry!=="object")throw Error("HCAD nesne geometrisi eksik.");
        const g=fj.geometry,keys={point:['x','y'],text:['x','y'],line:['x1','y1','x2','y2'],circle:['cx','cy','radius'],arc:['cx','cy','radius','startAngle','endAngle'],rectangle:['x','y','width','height']}[fj.type]||[];
        if(keys.some(k=>!Number.isFinite(g[k])))throw Error('HCAD nesnesinde geçersiz koordinat veya ölçü: '+fj.type);
        if(['polyline','polygon'].includes(fj.type)&&(!Array.isArray(g.points)||g.points.some(p=>!p||!Number.isFinite(p.x)||!Number.isFinite(p.y))))throw Error('HCAD köşe koordinatları geçersiz.');
        const feature = new HaritaCAD.Feature(fj.type, fj.geometry, fj.properties || {});
        feature.id = fj.id || feature.id;
        if(fj.name!=null)feature.name=fj.name;
        feature.style = fj.style || null;
        feature.visible = fj.visible !== false;
        layer.features.push(feature);
      }
      project.layers.push(layer);
    }

    if(!project.layers.length)project.addLayer('0');
    project.activeLayerId=project.layers.some(l=>l.id===json.activeLayerId)?json.activeLayerId:project.layers[0].id;
    if(json.nczArsiv){
      if(typeof json.nczArsiv.base64!=='string'||!json.nczArsiv.base64.length||!/^[A-Za-z0-9+/]*={0,2}$/.test(json.nczArsiv.base64))throw Error('HCAD içindeki NCZ kaynak verisi geçersiz.');
      project.nczArsiv=json.nczArsiv;project.nczKaynakKimlik=json.nczArsiv.kimlik;project.nczNetcadDosyasi=true;
    }
    if(json.acilisUyarisi)project.acilisUyarisi=json.acilisUyarisi;
    if (json.icmesuyu) project.icmesuyu = json.icmesuyu;
    if (json.atiksu) project.atiksu = json.atiksu;
    if (json.cbsLocal) project.cbsLocal = json.cbsLocal;
    if (json.cbs) project.cbs = json.cbs;
    if (json.referanslar && Array.isArray(json.referanslar.rasterlar)) {
      project.referanslar = { rasterlar: json.referanslar.rasterlar
        .filter(r => r && typeof r.yol === 'string' && r.yol && typeof r.id === 'string')
        .map(r => ({ id: r.id, ad: String(r.ad || r.yol.split(/[\\/]/).pop()), yol: r.yol, gorunur: r.gorunur !== false,
          opaklik: Number.isFinite(r.opaklik) ? Math.max(0.05, Math.min(1, r.opaklik)) : 1, saydam: !!r.saydam,
          crs: typeof r.crs === 'string' ? r.crs : null,
          kayit: r.kayit && Array.isArray(r.kayit.noktalar) && r.kayit.noktalar.every(n => ['c', 'r', 'x', 'y'].every(k => Number.isFinite(n[k]))) ? r.kayit : null })) };
    }
    if (json.referanslar && Array.isArray(json.referanslar.cizimler)) {
      project.referanslar = project.referanslar || {};
      const vt = (m) => m.tur === 'postgis' && m.baglanti && typeof m.baglanti.host === 'string' && typeof m.tablo === 'string' && typeof m.geom === 'string';
      const cbs = (m) => m.tur === 'cbs' && typeof m.tablo === 'string' && /^[A-Za-z0-9_-]+$/.test(m.tablo);
      project.referanslar.cizimler = json.referanslar.cizimler
        .filter(m => m && typeof m.id === 'string' && (vt(m) || cbs(m) || (typeof m.yol === 'string' && m.yol)))
        .map(m => Object.assign({ id: m.id, ad: String(m.ad || (m.yol || m.tablo).split(/[\\/]/).pop()), yol: m.yol || '', gorunur: m.gorunur !== false,
          saydamlik: Math.max(0, Math.min(100, Number(m.saydamlik) || 0)),
          renkModu: ['renkli', 'siyah', 'gri'].includes(m.renkModu) ? m.renkModu : 'renkli',
          yazdir: m.yazdir !== false, yakalanabilir: !!m.yakalanabilir,
          kapali: Array.isArray(m.kapali) ? m.kapali.filter(x => typeof x === 'string') : [] },
          vt(m) ? { tur: 'postgis', baglanti: { host: m.baglanti.host, port: Number(m.baglanti.port) || 5432, veritabani: String(m.baglanti.veritabani || ''),
            kullanici: String(m.baglanti.kullanici || ''), ssl: ['kapali', 'sifreli', 'zorunlu'].includes(m.baglanti.ssl) ? m.baglanti.ssl : 'kapali' },
            sema: String(m.sema || 'public'), tablo: m.tablo, geom: m.geom, geomTur: String(m.geomTur || 'GEOMETRY'),
            tabloSrid: Number(m.tabloSrid) || 0, hedefSrid: Number(m.hedefSrid) || 0, renk: typeof m.renk === 'string' ? m.renk : null,
            etiket: typeof m.etiket === 'string' ? m.etiket : null, filtre: typeof m.filtre === 'string' ? m.filtre : '',
            limit: Math.max(100, Math.min(200000, Number(m.limit) || 20000)) }
          : cbs(m) ? { tur: 'cbs', tablo: m.tablo, katmanId: (typeof m.katmanId === 'number' || typeof m.katmanId === 'string') ? m.katmanId : null,
            modul: typeof m.modul === 'string' ? m.modul : '', geom: typeof m.geom === 'string' ? m.geom : '', renk: typeof m.renk === 'string' ? m.renk : null,
            etiket: typeof m.etiket === 'string' ? m.etiket : null, otoTazele: [0, 1, 5, 15, 30].includes(Number(m.otoTazele)) ? Number(m.otoTazele) : 0 } : {}));
    }
    if (json.arazi) project.arazi = json.arazi;
    if (json.yol) project.yol = json.yol;
    project.history.clear();
    return project;
  }

  static symDogrula(v) {
    if(!v||!Number.isInteger(v.nx)||!Number.isInteger(v.ny)||v.nx<2||v.ny<2||v.nx*v.ny>2000000
      ||!Number.isFinite(v.aralik)||v.aralik<=0||!Number.isFinite(v.minX)||!Number.isFinite(v.maxY)
      ||!Array.isArray(v.z)||v.z.length!==v.nx*v.ny||v.z.some(z=>z!==null&&!Number.isFinite(z)))
      throw new Error('SYM ızgara boyutu, koordinatları veya kot dizisi geçersiz.');
    return v;
  }
};

// ============================================================
//  KOORDİNAT SİSTEMİ YARDIMCILARI
// ============================================================
HaritaCAD.Coordinates = {
  systems: {
    'ITRF96': { name: 'ITRF96 / TM', epsg: 'EPSG:5254' },
    'WGS84': { name: 'WGS 84', epsg: 'EPSG:4326' },
    'ED50': { name: 'ED50', epsg: 'EPSG:4230' }
  },

  formatCoord(value, decimals = 2) {
    return value.toFixed(decimals);
  },

  formatArea(areaSqM) {
    if (areaSqM < 10000) return areaSqM.toFixed(2) + ' m²';
    const donum = areaSqM / 1000;
    if (donum < 100) return donum.toFixed(4) + ' dönüm';
    return (areaSqM / 10000).toFixed(4) + ' hektar';
  },

  formatDistance(distM) {
    if (distM < 1000) return distM.toFixed(3) + ' m';
    return (distM / 1000).toFixed(3) + ' km';
  },

  formatAngle(angleRad, unit = 'degree') {
    if (unit === 'degree') {
      const deg = angleRad * 180 / Math.PI;
      const d = Math.floor(deg);
      const mf = (deg - d) * 60;
      const m = Math.floor(mf);
      const s = ((mf - m) * 60).toFixed(2);
      return `${d}° ${m}' ${s}"`;
    }
    if (unit === 'grad') return (angleRad * 200 / Math.PI).toFixed(4) + ' grad';
    return angleRad.toFixed(6) + ' rad';
  },

  formatAngleSimple(angleRad) {
    return (angleRad * 180 / Math.PI).toFixed(4) + '°';
  }
};

/* ============================================================
   NCZ HAM NESNESİ → Feature

   24.09.2026'da app.js `_nczFeatureToFeature`'dan buraya alındı:
   NCZ ayrıştırıcısı DÜZ NESNE döndürüyor (Feature örneği değil).
   Düz nesne ÇİZİLİYOR ama sınıf metotları olmadığı için seçilemiyor,
   sorgulanamıyor (distanceToScreenPoint, getBounds yok). Mobil sürüm
   (js/mobil.js) app.js'i yüklemediği için aynı çevirime burada erişir.
   ============================================================ */
HaritaCAD.Feature.nczden = function (rf) {
  if (rf instanceof HaritaCAD.Feature) return rf;
  const lName = rf.layer || (rf.properties && rf.properties.layer) || 'HAT';
  const g = rf.geometry || {};
  const props = Object.assign({ layer: lName }, rf.properties || {});
  let geometry = null;

  switch (rf.type) {
    case 'image':
      geometry = { ...g };
      if (g.corners) geometry.corners = g.corners.map(p => ({ ...p }));
      break;
    case 'spline':
      HaritaCAD.Spline.validate(g); geometry = JSON.parse(JSON.stringify(g)); break;
    case 'point':
      // KOT: NCZ ayrıştırıcısı nokta kotunu properties.z'ye koyuyor, geometry'ye değil.
      geometry = { x: g.x != null ? g.x : rf.x, y: g.y != null ? g.y : rf.y,
                   z: g.z != null ? g.z : (rf.z != null ? rf.z : (props.z || 0)) };
      break;
    case 'text':
      geometry = {
        x: g.x != null ? g.x : rf.x,
        y: g.y != null ? g.y : rf.y,
        z: g.z != null ? g.z : (rf.z || 0),
        text: g.text || rf.text || props.text || '',
        rotation: g.rotation != null ? g.rotation : (rf.rotation || 0)
      };
      break;
    case 'line':
      geometry = (g.x1 != null)
        ? { x1: g.x1, y1: g.y1, z1: g.z1 || 0, x2: g.x2, y2: g.y2, z2: g.z2 || 0 }
        : (rf.points && rf.points.length >= 2
          ? { x1: rf.points[0].x, y1: rf.points[0].y, z1: rf.points[0].z || 0,
              x2: rf.points[1].x, y2: rf.points[1].y, z2: rf.points[1].z || 0 }
          : null);
      break;
    case 'polyline':
    case 'polygon': {
      const rawPts = g.points || rf.points;
      const pts = rawPts ? rawPts.map(p => ({ x: p.x, y: p.y, z: p.z || 0, bulge: p.bulge || 0 })) : null;
      geometry = pts && pts.length >= 2 ? { points: pts } : null;
      break;
    }
    case 'rectangle':
      geometry = { x: g.x, y: g.y, z: g.z || 0, width: g.width, height: g.height };
      break;
    case 'circle':
      geometry = { cx: g.cx, cy: g.cy, cz: g.cz || 0, radius: g.radius };
      break;
    case 'arc':
      geometry = { cx: g.cx, cy: g.cy, cz: g.cz || 0, radius: g.radius,
                   startAngle: g.startAngle, endAngle: g.endAngle };
      break;
    default:
      return null;
  }

  if (!geometry) return null;
  const f = new HaritaCAD.Feature(rf.type, geometry, props);
  if (rf.style) f.style = rf.style;
  if (rf.visible === false) f.visible = false;
  return f;
};

/** Herhangi bir ham nesneyi Feature'a sarar (tür bilinmiyorsa olduğu gibi kurar). */
HaritaCAD.Feature.sarmala = function (rf) {
  if (!rf) return null;
  if (rf instanceof HaritaCAD.Feature) return rf;
  const f = new HaritaCAD.Feature(rf.type, rf.geometry || {}, rf.properties || {});
  if (rf.style) f.style = rf.style;
  if (rf.name) f.name = rf.name;
  if (rf.visible === false) f.visible = false;
  return f;
};

console.log('[HaritaCAD] core.js yüklendi');
