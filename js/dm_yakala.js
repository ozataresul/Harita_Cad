/* SAHA DEMİRYOLU — NOKTA YAKALAMA (28.11.2026)
   köşe · kesişim · merkez · orta nokta · dik inme · en yakın.
   topla(): görünür objeleri basit parçalara (nokta, doğru parçası, yay) ayırır; bul(): imlece en uygun noktayı verir. */
(function (root) {
  'use strict';
  const TAU = 2 * Math.PI, hyp = Math.hypot;
  const norm = (a) => ((a % TAU) + TAU) % TAU;
  const TURLER = [
    ['kose', 'Köşe'], ['orta', 'Orta'], ['kesisim', 'Kesişim'], ['dik', 'Dik'], ['merkez', 'Merkez'], ['yakin', 'En yakın']
  ];
  const ONCELIK = { kose: 0, kesisim: 1, merkez: 2, orta: 3, dik: 3, yakin: 9 };

  // yay: { cx, cy, r, a0, sw }  (sw: işaretli süpürme; |sw| = 2π tam daire)
  const yayda = (y, a) => Math.abs(y.sw) >= TAU - 1e-9 || norm((y.sw >= 0 ? 1 : -1) * (a - y.a0)) <= Math.abs(y.sw) + 1e-9;
  const yayNokta = (y, a) => ({ x: y.cx + y.r * Math.cos(a), y: y.cy + y.r * Math.sin(a) });

  function yayCevir(g) {          // HaritaCAD yay geometrisi → { cx, cy, r, a0, sw }
    const yon = g.counterClockwise === false ? -1 : 1;
    let s = norm(yon * (g.endAngle - g.startAngle));
    if (Math.abs(g.endAngle - g.startAngle) >= TAU - 1e-9) s = TAU;
    return { cx: g.cx, cy: g.cy, r: g.radius, a0: g.startAngle, sw: yon * s };
  }

  function yayEkle(P, y) {
    P.yay.push(y);
    P.merkez.push({ x: y.cx, y: y.cy });
    if (Math.abs(y.sw) < TAU - 1e-9) {
      P.kose.push(yayNokta(y, y.a0), yayNokta(y, y.a0 + y.sw));
      P.orta.push(yayNokta(y, y.a0 + y.sw / 2));
    }
  }
  function segEkle(P, a, b, kose) {
    P.seg.push({ a, b });
    if (kose !== false) P.kose.push(a, b);
    P.orta.push({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  }

  function parcala(P, f) {
    const g = f.geometry || {}, def = f.properties && f.properties.dmEksen;
    if (def && root.DMEksen) {               // güzergah: sık köşeler değil gerçek eleman uçları yakalanır
      for (const e of def.el) {
        const b = root.DMEksen.elemanNokta(e, 0), s = root.DMEksen.elemanNokta(e, e.L);
        P.kose.push({ x: b.x, y: b.y }, { x: s.x, y: s.y });
        if (e.t === 'L') segEkle(P, b, s, false);
        else if (e.t === 'C') { const y = { cx: e.cx, cy: e.cy, r: e.r, a0: e.a0, sw: e.sweep }; P.yay.push(y); P.merkez.push({ x: e.cx, y: e.cy }); P.orta.push(yayNokta(y, y.a0 + y.sw / 2)); }
        else {
          const o = root.DMEksen.ornekle(e);
          for (let i = 1; i < o.length; i++) P.seg.push({ a: o[i - 1], b: o[i], egri: true });
          P.orta.push(root.DMEksen.elemanNokta(e, e.L / 2));
        }
      }
      return;
    }
    const G = root.HaritaCAD && root.HaritaCAD.Geometry;
    switch (f.type) {
      case 'point': P.kose.push({ x: g.x, y: g.y }); break;
      case 'line': segEkle(P, { x: g.x1, y: g.y1 }, { x: g.x2, y: g.y2 }); break;
      case 'polyline': case 'polygon': {
        const p = g.points || [], n = f.type === 'polygon' ? p.length : p.length - 1;
        if (p.length === 1) P.kose.push(p[0]);
        for (let i = 0; i < n; i++) {
          const a = p[i], b = p[(i + 1) % p.length], yay = G && a.bulge ? G.bulgeToArc(a, b, a.bulge) : null;
          if (yay) yayEkle(P, yayCevir(yay)); else segEkle(P, a, b);
        }
        break;
      }
      case 'rectangle': {
        const k = [{ x: g.x, y: g.y }, { x: g.x + g.width, y: g.y }, { x: g.x + g.width, y: g.y + g.height }, { x: g.x, y: g.y + g.height }];
        for (let i = 0; i < 4; i++) segEkle(P, k[i], k[(i + 1) % 4]);
        break;
      }
      case 'circle':
        yayEkle(P, { cx: g.cx, cy: g.cy, r: g.radius, a0: 0, sw: TAU });
        for (let i = 0; i < 4; i++) P.kose.push({ x: g.cx + g.radius * Math.cos(i * Math.PI / 2), y: g.cy + g.radius * Math.sin(i * Math.PI / 2) });
        break;
      case 'arc': yayEkle(P, yayCevir(g)); break;
      case 'text': P.kose.push({ x: g.x, y: g.y }); break;
    }
  }

  const sinirlar = new WeakMap();
  function topla(project, pencere, ek) {
    const P = { kose: [], orta: [], merkez: [], seg: [], yay: [] };
    for (const l of project.layers) {
      if (l.visible === false) continue;
      for (const f of l.features) {
        if (f.visible === false) continue;
        if (pencere) {
          let b = sinirlar.get(f.geometry);
          if (b === undefined) { try { b = f.getBounds(); } catch (_) { b = null; } sinirlar.set(f.geometry, b); }
          if (b && (b.maxX < pencere.minX || b.minX > pencere.maxX || b.maxY < pencere.minY || b.minY > pencere.maxY)) continue;
        }
        try { parcala(P, f); } catch (_) { /* tanınmayan geometri yakalanmaz */ }
      }
    }
    for (const p of ek || []) P.kose.push(p);
    return P;
  }

  const segYakin = (s, q) => {
    const dx = s.b.x - s.a.x, dy = s.b.y - s.a.y, L2 = dx * dx + dy * dy;
    const t = L2 > 0 ? Math.max(0, Math.min(1, ((q.x - s.a.x) * dx + (q.y - s.a.y) * dy) / L2)) : 0;
    return { x: s.a.x + dx * t, y: s.a.y + dy * t };
  };
  function yayYakin(y, q) {
    const a = Math.atan2(q.y - y.cy, q.x - y.cx);
    if (yayda(y, a)) return yayNokta(y, a);
    const u = yayNokta(y, y.a0), v = yayNokta(y, y.a0 + y.sw);
    return hyp(q.x - u.x, q.y - u.y) < hyp(q.x - v.x, q.y - v.y) ? u : v;
  }

  function kesisimSS(s, t) {
    const rx = s.b.x - s.a.x, ry = s.b.y - s.a.y, ux = t.b.x - t.a.x, uy = t.b.y - t.a.y, d = rx * uy - ry * ux;
    if (Math.abs(d) < 1e-12) return [];
    const wx = t.a.x - s.a.x, wy = t.a.y - s.a.y, p = (wx * uy - wy * ux) / d, r = (wx * ry - wy * rx) / d;
    return p >= -1e-7 && p <= 1 + 1e-7 && r >= -1e-7 && r <= 1 + 1e-7 ? [{ x: s.a.x + rx * p, y: s.a.y + ry * p }] : [];
  }
  function kesisimSY(s, y) {
    const dx = s.b.x - s.a.x, dy = s.b.y - s.a.y, fx = s.a.x - y.cx, fy = s.a.y - y.cy;
    const A = dx * dx + dy * dy, B = 2 * (fx * dx + fy * dy), C = fx * fx + fy * fy - y.r * y.r, D = B * B - 4 * A * C;
    if (!(A > 0) || D < 0) return [];
    return [(-B - Math.sqrt(D)) / (2 * A), (-B + Math.sqrt(D)) / (2 * A)].filter(t => t >= -1e-7 && t <= 1 + 1e-7)
      .map(t => ({ x: s.a.x + dx * t, y: s.a.y + dy * t })).filter(p => yayda(y, Math.atan2(p.y - y.cy, p.x - y.cx)));
  }
  function kesisimYY(a, b) {
    const dx = b.cx - a.cx, dy = b.cy - a.cy, d = hyp(dx, dy);
    if (!(d > 1e-9) || d > a.r + b.r || d < Math.abs(a.r - b.r)) return [];
    const u = (a.r * a.r - b.r * b.r + d * d) / (2 * d), h = Math.sqrt(Math.max(0, a.r * a.r - u * u));
    const mx = a.cx + dx * u / d, my = a.cy + dy * u / d;
    return [{ x: mx - dy * h / d, y: my + dx * h / d }, { x: mx + dy * h / d, y: my - dx * h / d }]
      .filter(p => yayda(a, Math.atan2(p.y - a.cy, p.x - a.cx)) && yayda(b, Math.atan2(p.y - b.cy, p.x - b.cx)));
  }

  /**
   * q: imleç (dünya); tol: yakalama yarıçapı (dünya); acik: { kose:true, ... }; ref: dik inmenin çıkış noktası.
   * Dönüş { x, y, tur } ya da null.
   */
  function bul(P, q, tol, acik, ref) {
    let en = null;
    const dene = (p, tur) => {
      const d = hyp(p.x - q.x, p.y - q.y);
      if (d > tol) return;
      const puan = d + ONCELIK[tur] * tol * 0.2;
      if (!en || puan < en.puan) en = { x: p.x, y: p.y, tur, puan };
    };
    for (const tur of ['kose', 'orta', 'merkez']) if (acik[tur]) for (const p of P[tur]) dene(p, tur);
    // Merkez, daireye / yaya dokunarak da yakalanır
    if (acik.merkez) for (const y of P.yay) {
      const n = yayYakin(y, q), d = hyp(n.x - q.x, n.y - q.y);
      if (d <= tol) { const puan = d + tol * 1.2; if (!en || puan < en.puan) en = { x: y.cx, y: y.cy, tur: 'merkez', puan }; }
    }
    const seg = [], yay = [];
    for (const s of P.seg) {
      if (Math.min(s.a.x, s.b.x) > q.x + tol || Math.max(s.a.x, s.b.x) < q.x - tol || Math.min(s.a.y, s.b.y) > q.y + tol || Math.max(s.a.y, s.b.y) < q.y - tol) continue;
      const n = segYakin(s, q); if (hyp(n.x - q.x, n.y - q.y) <= tol) seg.push(s);
    }
    for (const y of P.yay) { const n = yayYakin(y, q); if (hyp(n.x - q.x, n.y - q.y) <= tol) yay.push(y); }
    if (acik.kesisim) {
      const a = seg.slice(0, 40), b = yay.slice(0, 20);
      for (let i = 0; i < a.length; i++) {
        for (let j = i + 1; j < a.length; j++) if (!(a[i].egri && a[j].egri)) for (const p of kesisimSS(a[i], a[j])) dene(p, 'kesisim');
        for (const y of b) for (const p of kesisimSY(a[i], y)) dene(p, 'kesisim');
      }
      for (let i = 0; i < b.length; i++) for (let j = i + 1; j < b.length; j++) {
        // aynı hattın ardışık yayları teğet değer; kesişim sayılmaz
        if (Math.abs(hyp(b[i].cx - b[j].cx, b[i].cy - b[j].cy) - Math.abs(b[i].r - b[j].r)) < 1e-3) continue;
        for (const p of kesisimYY(b[i], b[j])) dene(p, 'kesisim');
      }
    }
    if (acik.dik && ref) {
      for (const s of seg) {
        const dx = s.b.x - s.a.x, dy = s.b.y - s.a.y, L2 = dx * dx + dy * dy; if (!(L2 > 0)) continue;
        const t = ((ref.x - s.a.x) * dx + (ref.y - s.a.y) * dy) / L2;
        if (t >= -1e-7 && t <= 1 + 1e-7) dene({ x: s.a.x + dx * t, y: s.a.y + dy * t }, 'dik');
      }
      for (const y of yay) {
        const a = Math.atan2(ref.y - y.cy, ref.x - y.cx);
        for (const c of [a, a + Math.PI]) if (yayda(y, c)) dene(yayNokta(y, c), 'dik');
      }
    }
    if (acik.yakin && !en) {
      for (const s of seg) dene(segYakin(s, q), 'yakin');
      for (const y of yay) dene(yayYakin(y, q), 'yakin');
    }
    return en ? { x: en.x, y: en.y, tur: en.tur } : null;
  }

  /** Yakalama işareti (ekran koordinatında) */
  function isaret(ctx, x, y, tur, r) {
    r = r || 9; ctx.beginPath();
    if (tur === 'kose') ctx.rect(x - r, y - r, 2 * r, 2 * r);
    else if (tur === 'orta') { ctx.moveTo(x, y - r); ctx.lineTo(x + r, y + r); ctx.lineTo(x - r, y + r); ctx.closePath(); }
    else if (tur === 'kesisim') { ctx.moveTo(x - r, y - r); ctx.lineTo(x + r, y + r); ctx.moveTo(x + r, y - r); ctx.lineTo(x - r, y + r); }
    else if (tur === 'dik') { ctx.moveTo(x - r, y - r); ctx.lineTo(x - r, y + r); ctx.lineTo(x + r, y + r); ctx.moveTo(x - r, y); ctx.lineTo(x, y); ctx.lineTo(x, y + r); }
    else if (tur === 'merkez') { ctx.arc(x, y, r, 0, TAU); ctx.moveTo(x - 3, y); ctx.lineTo(x + 3, y); ctx.moveTo(x, y - 3); ctx.lineTo(x, y + 3); }
    else { ctx.moveTo(x - r, y - r); ctx.lineTo(x + r, y - r); ctx.lineTo(x - r, y + r); ctx.lineTo(x + r, y + r); ctx.closePath(); }
    ctx.stroke();
  }

  root.DMYakala = { TURLER, topla, bul, isaret, parcala, yayCevir, yayda, segYakin, yayYakin };
})(typeof window === 'undefined' ? globalThis : window);
