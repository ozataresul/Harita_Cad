function _featureDonustur(f, don, birim, sx, sy, aci) {
  if (birim) return f;
  const g = f.geometry || {};
  const olcek = (Math.abs(sx) + Math.abs(sy)) / 2;
  switch (f.type) {
    case 'spline': {
      const ellipse=CadSpline.isOriginalEllipse(g)?CadSpline.transformEllipse(g.cadEllipse,don):null;
      const polyline=CadSpline.isOriginalPolyline(g)?CadSpline.transformPolyline(g.cadPolyline,don):null;
      g.controlPoints=g.controlPoints.map(don);
      g.fitPoints=(g.fitPoints||[]).map(don);
      const origin=don({x:0,y:0,z:0});
      for(const key of ['startTangent','endTangent']) if(g[key]) {
        const p=don(g[key]);g[key]={x:p.x-origin.x,y:p.y-origin.y,z:p.z-origin.z};
      }
      if(g.normal) {
        const columns=[{x:1,y:0,z:0},{x:0,y:1,z:0},{x:0,y:0,z:1}].map(v=>{const p=don(v);return [p.x-origin.x,p.y-origin.y,p.z-origin.z];});
        const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
        const cof=[cross(columns[1],columns[2]),cross(columns[2],columns[0]),cross(columns[0],columns[1])];
        const det=columns[0].reduce((s,v,i)=>s+v*cof[0][i],0),n=g.normal;
        const v=[0,1,2].map(i=>cof[0][i]*n.x+cof[1][i]*n.y+cof[2][i]*n.z),len=Math.hypot(...v);
        if(det&&len) {const factor=Math.sign(det)/len;g.normal={x:v[0]*factor,y:v[1]*factor,z:v[2]*factor};}
        else {delete g.normal;g.flags=(g.flags||0)&~24;}
      }
      if(ellipse)Object.assign(g,CadSpline.fromEllipse(ellipse));
      else if(polyline)Object.assign(g,CadSpline.fromOcsPolyline(polyline));
      break;
    }
    case 'point': case 'text': {
      const p = don({ x: g.x, y: g.y, z: g.z });
      g.x = p.x; g.y = p.y; g.z = p.z;
      if (f.type === 'text') {
        const d = aci * 180 / Math.PI;
        g.rotation = (g.rotation || 0) + d;
        if (f.style) { f.style.rotation = (f.style.rotation || 0) + d;
                       if (f.style.fontSize) f.style.fontSize *= olcek; }
      }
      break;
    }
    case 'line': {
      const a = don({ x: g.x1, y: g.y1, z: g.z1 }), b = don({ x: g.x2, y: g.y2, z: g.z2 });
      g.x1 = a.x; g.y1 = a.y; g.z1 = a.z; g.x2 = b.x; g.y2 = b.y; g.z2 = b.z;
      break;
    }
    case 'circle': case 'arc': {
      const center=don({x:g.cx,y:g.cy,z:g.cz||0});
      const xp=don({x:g.cx+g.radius,y:g.cy,z:g.cz||0}),yp=don({x:g.cx,y:g.cy+g.radius,z:g.cz||0});
      const ux=xp.x-center.x,uy=xp.y-center.y,vx=yp.x-center.x,vy=yp.y-center.y;
      const uz=xp.z-center.z,vz=yp.z-center.z;
      if(Math.max(Math.abs(uz),Math.abs(vz))>1e-12*Math.max(Math.hypot(ux,uy,uz),Math.hypot(vx,vy,vz))) {
        f.geometry=CadSpline.fromOcsCircle(g,{x:0,y:0,z:1},f.type==='circle');f.type='spline';
        return _featureDonustur(f,don,false,sx,sy,aci);
      }
      const uu=ux*ux+uy*uy,vv=vx*vx+vy*vy,dot=ux*vx+uy*vy,tol=1e-10*Math.max(uu,vv);
      if(Math.abs(uu-vv)>tol||Math.abs(dot)>tol) {
        f.geometry=CadSpline.fromArc(g,f.type==='circle');f.type='spline';
        return _featureDonustur(f,don,false,sx,sy,aci);
      }
      g.cx = center.x; g.cy = center.y; g.cz = center.z;
      g.radius = Math.sqrt(uu);
      if (f.type === 'arc') {
        // Yay açıları modelde radyan; yansımada CCW yönü için uçlar yer değiştirir.
        const angle = a => {
          const value=Math.atan2(uy*Math.cos(a)+vy*Math.sin(a),ux*Math.cos(a)+vx*Math.sin(a));
          return value<0?value+2*Math.PI:value;
        };
        const start = angle(g.startAngle), end = angle(g.endAngle);
        g.startAngle = ux*vy-uy*vx < 0 ? end : start;
        g.endAngle = ux*vy-uy*vx < 0 ? start : end;
      }
      break;
    }
    case 'polyline': case 'polygon': {
      const source=g.points||f.points||[],anchor=source[0]||{x:0,y:0,z:0},o=don(anchor),x=don({...anchor,x:anchor.x+1}),y=don({...anchor,y:anchor.y+1});
      const ux=x.x-o.x,uy=x.y-o.y,vx=y.x-o.x,vy=y.y-o.y,uu=ux*ux+uy*uy,vv=vx*vx+vy*vy,tol=1e-10*Math.max(uu,vv),sign=ux*vy-uy*vx<0?-1:1;
      const count=f.type==='polygon'?source.length:source.length-1;
      const tilted=Math.max(Math.abs(x.z-o.z),Math.abs(y.z-o.z))>1e-12*Math.max(Math.hypot(ux,uy,x.z-o.z),Math.hypot(vx,vy,y.z-o.z));
      if(source.slice(0,count).some(p=>p.bulge)&&(tilted||Math.abs(uu-vv)>tol||Math.abs(ux*vx+uy*vy)>tol)) {
        const geometry=tilted&&source.every(p=>(p.z||0)===(source[0].z||0))
          ?CadSpline.fromOcsPolyline({kind:'LWPOLYLINE',points:source,closed:f.type==='polygon',normal:{x:0,y:0,z:1}})
          :CadSpline.fromPolyline(source,f.type==='polygon');f.type='spline';f.geometry=geometry;delete f.points;
        return _featureDonustur(f,don,false,sx,sy,aci);
      }
      const pts = (g.points || f.points || []).map(p => ({ ...p, ...don(p),
        ...(p.bulge !== undefined ? { bulge: p.bulge ? p.bulge * sign : 0 } : {}) }));
      g.points = pts; f.points = pts;
      // TARAMA DELİKLERİ (DWG/DXF HATCH iç sınırları): dış halkayla birlikte dönüşür
      if (Array.isArray(g.halkalar)) g.halkalar = g.halkalar.map(h => h.map(p => ({ ...p, ...don(p) })));
      // Taramanın desen açısı/ölçeği: nesneyle birlikte döner/ölçeklenir
      if (f.properties && f.properties.tarama && (aci || olcek !== 1)) {
        const t = f.properties.tarama;
        f.properties.tarama = Object.assign({}, t, {
          donme: (t.donme || 0) + (aci || 0),                     // radyan
          carpan: (t.carpan || 1) * (olcek || 1)                   // desen aralıkları ölçeklenir
        });
      }
      break;
    }
    case 'image': {
      // Eşit ölçekli, aynalamasız dönüşüm (Ölçekle, Döndür, blok yerleştirme): sol-alt köşe taşınır, boy ölçeklenir,
      // dönüklük (g.aci, radyan) eklenir — döndürülmüş resim ölçeklenince açısını kaybetmesin (20.11.2026).
      if (sx > 0 && sy > 0 && Math.abs(sx - sy) < 1e-9 * Math.max(1, sx)) {
        const o = don({ x: g.x, y: g.y, z: 0 });
        g.x = o.x; g.y = o.y; g.width *= sx; g.height *= sy;
        const iki = Math.PI * 2, a = (((g.aci || 0) + (aci || 0)) % iki + iki) % iki;
        g.aci = (a < 1e-12 || iki - a < 1e-12) ? 0 : a;
        break;
      }
      // Aynalı / eşit olmayan ölçek: iki köşe dönüştürülüp kapsayan dikdörtgen alınır
      const a = don({ x: g.x, y: g.y, z: 0 }), b = don({ x: g.x + g.width, y: g.y + g.height, z: 0 });
      g.x = Math.min(a.x, b.x); g.y = Math.min(a.y, b.y);
      g.width = Math.abs(b.x - a.x); g.height = Math.abs(b.y - a.y);
      break;
    }
    default: break;
  }
  return f;
}
function* insertArrayOffsets(columns,rows,columnSpacing,rowSpacing,angle) {
  columns=Number(columns)||1;rows=Number(rows)||1;
  if(!Number.isInteger(columns)||!Number.isInteger(rows)||columns<1||rows<1) throw new Error('Geçersiz blok dizi boyutu');
  const cos=Math.cos(angle||0),sin=Math.sin(angle||0);
  for(let row=0;row<rows;row++) for(let column=0;column<columns;column++) {
    const x=column*(columnSpacing||0),y=row*(rowSpacing||0);
    yield {x:x*cos-y*sin,y:x*sin+y*cos};
  }
}
// Rasyonel de Boor değerlendirmesi. Modelde örnekler değil özgün NURBS verisi tutulur.
const CadSpline = {
  // AutoCAD arbitrary axis algorithm: OCS is defined by its extrusion normal.
  ocsFrame(normal={x:0,y:0,z:1}) {
    const n={x:normal.x,y:normal.y,z:normal.z},length=Math.hypot(n.x,n.y,n.z);
    if(![n.x,n.y,n.z].every(Number.isFinite)||!length)throw new Error('Geçersiz CAD düzlem normali');
    n.x/=length;n.y/=length;n.z/=length;
    const x=Math.abs(n.x)<1/64&&Math.abs(n.y)<1/64?{x:n.z,y:0,z:-n.x}:{x:-n.y,y:n.x,z:0};
    const xl=Math.hypot(x.x,x.y,x.z);x.x/=xl;x.y/=xl;x.z/=xl;
    const y={x:n.y*x.z-n.z*x.y,y:n.z*x.x-n.x*x.z,z:n.x*x.y-n.y*x.x};
    return {x,y,z:n};
  },
  fromOcsCircle(g,normal,closed=false) {
    if(!(g.radius>0))throw new Error('Geçersiz CAD daire yarıçapı');
    const b=this.ocsFrame(normal),z=g.cz??0;
    const center={x:g.cx*b.x.x+g.cy*b.y.x+z*b.z.x,y:g.cx*b.x.y+g.cy*b.y.y+z*b.z.y,z:g.cx*b.x.z+g.cy*b.y.z+z*b.z.z};
    const major={x:g.radius*b.x.x,y:g.radius*b.x.y,z:g.radius*b.x.z};
    return this.fromEllipse({center,major,normal:b.z,ratio:1,start:closed?0:g.startAngle,end:closed?2*Math.PI:g.endAngle,circularType:closed?'CIRCLE':'ARC'});
  },
  circularDxf(e) {
    if(!['CIRCLE','ARC'].includes(e.circularType)||Math.abs(e.ratio-1)>1e-12)return null;
    const frame=this.ocsFrame(e.normal),dot=(a,b)=>a.x*b.x+a.y*b.y+(a.z||0)*b.z;
    const phase=Math.atan2(dot(e.major,frame.y),dot(e.major,frame.x));
    return {type:e.circularType,center:{x:dot(e.center,frame.x),y:dot(e.center,frame.y),z:dot(e.center,frame.z)},
      radius:Math.hypot(e.major.x,e.major.y,e.major.z||0),normal:frame.z,start:(e.start??0)+phase,end:(e.end??2*Math.PI)+phase};
  },
  ocsPoint(p,frame) {
    return {x:p.x*frame.x.x+p.y*frame.y.x+(p.z||0)*frame.z.x,
      y:p.x*frame.x.y+p.y*frame.y.y+(p.z||0)*frame.z.y,z:p.x*frame.x.z+p.y*frame.y.z+(p.z||0)*frame.z.z};
  },
  fromOcsPolyline(e) {
    if(!Array.isArray(e.points)||e.points.length<2||e.points.some(p=>![p.x,p.y,p.z??0,p.bulge??0].every(Number.isFinite)))throw new Error('Geçersiz CAD çoklu doğru köşesi');
    if(e.points.some(p=>(p.z??0)!==(e.points[0].z??0)))throw new Error('OCS çoklu doğru köşeleri aynı düzlemde değil');
    const frame=this.ocsFrame(e.normal),g=this.fromPolyline(e.points,!!e.closed);
    g.controlPoints=g.controlPoints.map(p=>this.ocsPoint(p,frame));g.flags|=8;g.normal=frame.z;
    g.cadPolyline=JSON.parse(JSON.stringify(e));return g;
  },
  isOriginalPolyline(g) {
    if(!g.cadPolyline)return false;
    const signature=v=>JSON.stringify([v.degree,v.flags,v.knots,v.weights,v.controlPoints,v.normal]);
    return signature(g)===signature(this.fromOcsPolyline(g.cadPolyline));
  },
  transformPolyline(e,don) {
    const frame=this.ocsFrame(e.normal),world=p=>this.ocsPoint(p,frame),anchor=world(e.points[0]),origin=don(anchor);
    // Unit offsets lose precision at survey coordinates or after a large translation.
    const span=Math.max(1,Math.abs(anchor.x),Math.abs(anchor.y),Math.abs(anchor.z),Math.abs(origin.x),Math.abs(origin.y),Math.abs(origin.z));
    const vector=v=>{const p=don({x:anchor.x+v.x*span,y:anchor.y+v.y*span,z:anchor.z+v.z*span});return {x:(p.x-origin.x)/span,y:(p.y-origin.y)/span,z:(p.z-origin.z)/span};};
    const u=vector(frame.x),v=vector(frame.y),dot=(a,b)=>a.x*b.x+a.y*b.y+a.z*b.z,uu=dot(u,u),vv=dot(v,v),uv=dot(u,v);
    const cross={x:u.y*v.z-u.z*v.y,y:u.z*v.x-u.x*v.z,z:u.x*v.y-u.y*v.x},len=Math.hypot(cross.x,cross.y,cross.z);
    if(!len)return null;
    const curved=e.points.slice(0,e.closed?e.points.length:e.points.length-1).some(p=>p.bulge);
    if(curved&&(Math.abs(uu-vv)>1e-10*Math.max(uu,vv)||Math.abs(uv)>1e-10*Math.max(uu,vv)))return null;
    const normal={x:cross.x/len,y:cross.y/len,z:cross.z/len},next=this.ocsFrame(normal),elevation=dot(origin,next.z);
    const points=e.points.map(p=>{const w=don(world(p));return {...p,x:dot(w,next.x),y:dot(w,next.y),z:elevation};});
    return {...e,normal,points};
  },
  fromPolyline(points,closed=false) {
    const controlPoints=[],weights=[],knots=[0,0,0];let pieces=0;
    const xyz=p=>({x:p.x,y:p.y,z:p.z||0});
    const append=(a,c,b,w)=>{if(!pieces){controlPoints.push(xyz(a));weights.push(1);}else knots.push(pieces,pieces);controlPoints.push(xyz(c),xyz(b));weights.push(w,1);pieces++;};
    const segment=(a,b,bulge)=>{
      const dx=b.x-a.x,dy=b.y-a.y;
      if(!Number.isFinite(bulge))throw new Error('Geçersiz çoklu doğru kavisi');
      if(bulge && (a.z||0)!==(b.z||0))throw new Error('Farklı kotlu kavisli kenarın eliptik dönüşümü desteklenmiyor');
      if(Math.abs(bulge)>Math.SQRT2-1+1e-12){const mid={x:a.x+dx/2+dy*bulge/2,y:a.y+dy/2-dx*bulge/2,z:a.z||0},half=bulge/(Math.hypot(1,bulge)+1);segment(a,mid,half);segment(mid,b,half);return;}
      const factor=bulge/(1-bulge*bulge),w=(1-bulge*bulge)/(1+bulge*bulge);
      append(a,{x:a.x+dx/2+dy*factor,y:a.y+dy/2-dx*factor,z:((a.z||0)+(b.z||0))/2},b,w);
    };
    for(let i=0;i<(closed?points.length:points.length-1);i++)segment(points[i],points[(i+1)%points.length],Number(points[i].bulge)||0);
    if(!pieces)throw new Error('Çoklu doğru için en az iki nokta gerekli');knots.push(pieces,pieces,pieces);
    return {degree:2,flags:4|(closed?1:0),controlPoints,weights,knots};
  },
  /**
   * UYUM NOKTALI SPLINE (fit points).
   *
   * AutoCAD'de bir eğri iki türlü tanımlanabilir: kontrol noktalarıyla ya da
   * EĞRİNİN GEÇTİĞİ uyum noktalarıyla. İkincisinde dosyada kontrol noktası ve
   * düğüm vektörü YOKTUR (73=0, 72=0); okuyucu bunları uyum noktalarından
   * hesaplamak zorundadır. Hesaplamayan okuyucu, mimari projelerde birkaç
   * eğri yüzünden DOSYANIN TAMAMINI reddediyordu.
   *
   * Yöntem (NURBS Book A9.1): kiriş uzunluğu parametrelemesi → ortalama düğüm
   * vektörü → N·P = Q doğrusal sisteminin çözümü. Eğri her uyum noktasından
   * tam olarak geçer.
   *
   * Sınırlar: kapalı eğride ilk nokta sona eklenir (dikişte C0, periyodik
   * değil); uç teğet kodları (12/13) kullanılmaz; çok fazla uyum noktasında
   * (küp mertebeli çözüm pahalı) 1. dereceye düşülür — eğri yine noktalardan
   * geçer, yalnız köşeler yuvarlanmaz.
   */
  fromFitPoints(fitPoints, degree = 3, closed = false) {
    const uzak = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
    let Q = (fitPoints || []).map(p => ({ x: p.x, y: p.y, z: p.z || 0 }));
    if (Q.some(p => ![p.x, p.y, p.z].every(Number.isFinite))) throw new Error('Geçersiz SPLINE uyum noktası');
    Q = Q.filter((p, i) => !i || uzak(p, Q[i - 1]) > 0);   // yinelenen nokta parametrelemeyi bozar
    if (closed && Q.length > 2 && uzak(Q[0], Q[Q.length - 1]) > 0) Q.push({ ...Q[0] });
    if (Q.length < 2) throw new Error('SPLINE için en az iki uyum noktası gerekli');

    const n = Q.length - 1;
    const istenen = Number.isInteger(degree) && degree > 0 ? degree : 3;
    const p = n > 800 ? 1 : Math.max(1, Math.min(istenen, n));

    // Kiriş uzunluğu parametrelemesi
    const ub = [0];
    let toplam = 0;
    const d = [];
    for (let i = 1; i <= n; i++) { d.push(uzak(Q[i], Q[i - 1])); toplam += d[i - 1]; }
    if (!(toplam > 0)) throw new Error('SPLINE uyum noktaları çakışık');
    for (let i = 1, acc = 0; i < n; i++) { acc += d[i - 1]; ub.push(acc / toplam); }
    ub.push(1);

    // Ortalama düğüm vektörü: uzunluk (n+1)+p+1
    const U = new Array(p + 1).fill(0);
    for (let j = 1; j <= n - p; j++) {
      let s = 0;
      for (let i = j; i <= j + p - 1; i++) s += ub[i];
      U.push(s / p);
    }
    for (let k = 0; k <= p; k++) U.push(1);

    const A = ub.map((u) => {
      const satir = new Array(n + 1).fill(0), s = this._span(u, p, U, n), N = this._basis(s, u, p, U);
      for (let i = 0; i <= p; i++) satir[s - p + i] = N[i];
      return satir;
    });
    return { degree: p, flags: closed ? 1 : 0, controlPoints: this._solve(A, Q), knots: U, weights: [] };
  },

  /** Düğüm aralığı indisi (u'nun düştüğü aralık). */
  _span(u, p, U, n) {
    if (u >= U[n + 1]) return n;
    let lo = p, hi = n + 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (u < U[m]) hi = m; else lo = m; }
    return lo;
  },

  /** Sıfırdan farklı p+1 baz fonksiyonu (NURBS Book A2.2). */
  _basis(span, u, p, U) {
    const N = [1], left = [], right = [];
    for (let j = 1; j <= p; j++) {
      left[j] = u - U[span + 1 - j]; right[j] = U[span + j] - u;
      let saved = 0;
      for (let r = 0; r < j; r++) {
        const pay = N[r] / (right[r + 1] + left[j - r]);
        N[r] = saved + right[r + 1] * pay;
        saved = left[j - r] * pay;
      }
      N[j] = saved;
    }
    return N;
  },

  /** A·X = Q (X ve Q nokta dizisi); kısmi pivotlu Gauss eliminasyonu. */
  _solve(A, Q) {
    const n = A.length, M = A.map((satir, i) => [...satir, Q[i].x, Q[i].y, Q[i].z]);
    for (let c = 0; c < n; c++) {
      let piv = c;
      for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;
      if (!(Math.abs(M[piv][c]) > 1e-12)) throw new Error('SPLINE uyum noktaları çözülemedi');
      if (piv !== c) { const t = M[piv]; M[piv] = M[c]; M[c] = t; }
      for (let r = c + 1; r < n; r++) {
        const f = M[r][c] / M[c][c];
        if (!f) continue;
        for (let k = c; k < n + 3; k++) M[r][k] -= f * M[c][k];
      }
    }
    const X = new Array(n);
    for (let r = n - 1; r >= 0; r--) {
      const v = [M[r][n], M[r][n + 1], M[r][n + 2]];
      for (let c = r + 1; c < n; c++) { const a = M[r][c]; if (a) for (let k = 0; k < 3; k++) v[k] -= a * X[c][k]; }
      X[r] = v.map(t => t / M[r][r]);
    }
    return X.map(v => ({ x: v[0], y: v[1], z: v[2] }));
  },

  /**
   * DXF/DWG'den okunan ham SPLINE verisini kullanılabilir hâle getirir:
   * kontrol noktası/düğüm yoksa uyum noktalarından hesaplar, sonra doğrular.
   */
  fromCadSpline(g) {
    const kn = Array.isArray(g.controlPoints) ? g.controlPoints : [];
    const du = Array.isArray(g.knots) ? g.knots : [];
    const tam = Number.isInteger(g.degree) && g.degree >= 1 && kn.length > g.degree && du.length === kn.length + g.degree + 1;
    if (!tam && (g.fitPoints || []).length >= 2) {
      const c = this.fromFitPoints(g.fitPoints, g.degree, !!(g.flags & 1));
      // Rasyonel (4) ve düzlemsel (8) bayrakları hesaplanan eğriye taşınmaz:
      // ağırlık üretmiyoruz, düzlem bilgisi kontrol noktalarında zaten var.
      g = { ...g, degree: c.degree, controlPoints: c.controlPoints, knots: c.knots,
        weights: [], flags: (g.flags & ~4) | c.flags, cadUyumNoktali: true };
    }
    this.validate(g);
    return g;
  },

  isOriginalEllipse(g) {
    if(!g.cadEllipse)return false;
    const signature=v=>JSON.stringify([v.degree,v.flags,v.knots,v.weights,v.controlPoints,v.normal]);
    return signature(g)===signature(this.fromEllipse(g.cadEllipse));
  },
  transformEllipse(e,don) {
    const c=e.center,a=e.major,n=this.fromEllipse(e).normal;
    const b={x:(n.y*(a.z||0)-n.z*a.y)*e.ratio,y:(n.z*a.x-n.x*(a.z||0))*e.ratio,z:(n.x*a.y-n.y*a.x)*e.ratio};
    const center=don({x:c.x,y:c.y,z:c.z||0}),vector=v=>{const p=don({x:c.x+v.x,y:c.y+v.y,z:(c.z||0)+(v.z||0)});return {x:p.x-center.x,y:p.y-center.y,z:p.z-center.z};};
    const u=vector(a),v=vector(b),ul=Math.hypot(u.x,u.y,u.z),vl=Math.hypot(v.x,v.y,v.z);
    if(!ul||!vl)return null;
    const cross={x:u.y*v.z-u.z*v.y,y:u.z*v.x-u.x*v.z,z:u.x*v.y-u.y*v.x},len=Math.hypot(cross.x,cross.y,cross.z);
    if(!len)return null;
    // İki dönüştürülmüş eksenin Gram matrisini döndürerek elipsin asal eksenlerini bul.
    const dot=u.x*v.x+u.y*v.y+u.z*v.z,angle=.5*Math.atan2(2*dot,ul*ul-vl*vl),cos=Math.cos(angle),sin=Math.sin(angle);
    const major={x:u.x*cos+v.x*sin,y:u.y*cos+v.y*sin,z:u.z*cos+v.z*sin},majorLength=Math.hypot(major.x,major.y,major.z);
    const normal={x:cross.x/len,y:cross.y/len,z:cross.z/len};
    const tau=2*Math.PI,closed=Math.abs((e.end??tau)-(e.start??0))>=tau-1e-12,wrap=t=>(t%tau+tau)%tau;
    return {center,major,normal,ratio:Math.min(1,len/(majorLength*majorLength)),start:closed?0:wrap((e.start??0)-angle),end:closed?tau:wrap((e.end??tau)-angle),...(e.circularType?{circularType:e.circularType}:{})};
  },
  fromEllipse(e) {
    const c=e.center,a=e.major,n=e.normal||{x:0,y:0,z:1},ratio=e.ratio,start=e.start??0,end=e.end??2*Math.PI;
    const r=Math.hypot(a.x,a.y,a.z||0),nl=Math.hypot(n.x,n.y,n.z);
    if(![c.x,c.y,c.z??0,a.x,a.y,a.z??0,n.x,n.y,n.z,ratio,start,end].every(Number.isFinite)||!(r>0)||!(nl>0)||!(ratio>0))throw new Error('Geçersiz ELLIPSE ekseni veya oranı');
    const normal={x:n.x/nl,y:n.y/nl,z:n.z/nl};
    const cross={x:normal.y*(a.z||0)-normal.z*a.y,y:normal.z*a.x-normal.x*(a.z||0),z:normal.x*a.y-normal.y*a.x},cl=Math.hypot(cross.x,cross.y,cross.z);
    if(cl<r*1e-12||Math.abs(a.x*normal.x+a.y*normal.y+(a.z||0)*normal.z)>r*1e-8)throw new Error('ELLIPSE ana ekseni düzlem normaline dik değil');
    const b={x:cross.x*r*ratio/cl,y:cross.y*r*ratio/cl,z:cross.z*r*ratio/cl};
    const closed=Math.abs(end-start)>=2*Math.PI-1e-12;
    const g=this.fromArc({cx:0,cy:0,cz:0,radius:1,startAngle:start,endAngle:end},closed);
    g.controlPoints=g.controlPoints.map(p=>({x:c.x+a.x*p.x+b.x*p.y,y:c.y+a.y*p.x+b.y*p.y,z:(c.z||0)+(a.z||0)*p.x+b.z*p.y}));g.normal=normal;
    g.cadEllipse=JSON.parse(JSON.stringify(e));return g;
  },
  fromArc(g,closed=false) {
    const start=closed?0:g.startAngle,tau=2*Math.PI;
    let sweep=closed?tau:(g.endAngle-start)%tau;if(sweep<=0)sweep+=tau;
    const count=Math.max(1,Math.ceil(sweep/(Math.PI/2))),step=sweep/count,controlPoints=[],weights=[],knots=[0,0,0];
    const point=(angle,scale=1)=>({x:g.cx+g.radius*scale*Math.cos(angle),y:g.cy+g.radius*scale*Math.sin(angle),z:g.cz||0});
    controlPoints.push(point(start));weights.push(1);
    for(let i=0;i<count;i++) {const a=start+i*step,w=Math.cos(step/2);controlPoints.push(point(a+step/2,1/w),point(a+step));weights.push(w,1);if(i<count-1)knots.push(i+1,i+1);}
    knots.push(count,count,count);if(closed)controlPoints[controlPoints.length-1]={...controlPoints[0]};
    return {degree:2,flags:12|(closed?1:0),normal:{x:0,y:0,z:1},controlPoints,weights,knots};
  },
  reverse(g) {
    this.validate(g);
    const sum=g.knots[0]+g.knots[g.knots.length-1];
    g.controlPoints.reverse();g.knots=g.knots.slice().reverse().map(u=>sum-u);
    if(g.weights)g.weights.reverse();if(g.fitPoints)g.fitPoints.reverse();
    const start=g.startTangent,end=g.endTangent,neg=v=>({x:-v.x,y:-v.y,z:-(v.z||0)});
    if(end)g.startTangent=neg(end);else delete g.startTangent;
    if(start)g.endTangent=neg(start);else delete g.endTangent;
  },
  validate(g) {
    const p=g.degree,pts=g.controlPoints,u=g.knots,w=g.weights||[];
    if(!Number.isInteger(p)||p<1||!Array.isArray(pts)||pts.length<=p||!Array.isArray(u)||u.length!==pts.length+p+1)
      throw new Error('SPLINE derece/kontrol noktası/düğüm verisi desteklenmiyor');
    if(pts.some(v=>![v.x,v.y,v.z??0].every(Number.isFinite))||u.some((v,i)=>!Number.isFinite(v)||(i&&v<u[i-1]))||!(u[p]<u[pts.length])||
       (w.length && (w.length!==pts.length||w.some(v=>!Number.isFinite(v)||v<=0))))
      throw new Error('Geçersiz SPLINE koordinat, düğüm veya ağırlık');
  },
  point(g,t) {
    const p=g.degree,u=g.knots,pts=g.controlPoints,n=pts.length-1;
    let k=n;
    if(t<u[n+1]) {let lo=p,hi=n+1;while(hi-lo>1){const m=(lo+hi)>>1;if(t<u[m])hi=m;else lo=m;}k=lo;}
    const d=Array.from({length:p+1},(_,j)=>{const i=k-p+j,v=pts[i],w=g.weights?.[i]??1;return [v.x*w,v.y*w,(v.z||0)*w,w];});
    for(let r=1;r<=p;r++) for(let j=p;j>=r;j--){const i=k-p+j,den=u[i+p-r+1]-u[i],a=den?(t-u[i])/den:0;for(let c=0;c<4;c++)d[j][c]=(1-a)*d[j-1][c]+a*d[j][c];}
    return {x:d[p][0]/d[p][3],y:d[p][1]/d[p][3],z:d[p][2]/d[p][3]};
  },
  length(g, spatial=false) {
    return this._integral(g,spatial?'length3d':'length');
  },
  area(g) {
    this.validate(g);if(!(g.flags&1))return null;
    const a=this.point(g,g.knots[g.degree]),b=this.point(g,g.knots[g.controlPoints.length]);
    const extent=Math.max(1,...g.controlPoints.map(p=>Math.hypot(p.x-a.x,p.y-a.y,(p.z||0)-a.z)));
    if(Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)>extent*1e-8)return null;
    return Math.abs(this._integral(g,'area'));
  },
  _integral(g, mode) {
    this.validate(g);
    // Homojen kontrol noktalarının türev eğrisi; büyük koordinatlarda yerel orijin kullan.
    const origin=g.controlPoints[0],p=g.degree,u=g.knots;
    const h=g.controlPoints.map((v,i)=>{const w=g.weights?.[i]??1;return [(v.x-origin.x)*w,(v.y-origin.y)*w,((v.z||0)-(origin.z||0))*w,w];});
    const derivative=h.slice(1).map((v,i)=>{const den=u[i+p+1]-u[i+1];return v.map((x,j)=>den?p*(x-h[i][j])/den:0);});
    const evaluate=(degree,knots,points,t)=>{
      let k=points.length-1;for(let i=degree;i<points.length;i++)if(t<knots[i+1]){k=i;break;}
      const d=Array.from({length:degree+1},(_,j)=>points[k-degree+j].slice());
      for(let r=1;r<=degree;r++)for(let j=degree;j>=r;j--){const i=k-degree+j,den=knots[i+degree-r+1]-knots[i],a=den?(t-knots[i])/den:0;for(let c=0;c<4;c++)d[j][c]=(1-a)*d[j-1][c]+a*d[j][c];}
      return d[degree];
    };
    const du=u.slice(1,-1),speed=t=>{const v=evaluate(p,u,h,t),d=evaluate(p-1,du,derivative,t),der=[0,1,2].map(i=>(d[i]*v[3]-v[i]*d[3])/(v[3]*v[3]));if(mode==='area')return (v[0]*der[1]-v[1]*der[0])/(2*v[3]);return Math.hypot(...der.slice(0,mode==='length3d'?3:2));};
    const nodes=[0,.5384693101056831,-.5384693101056831,.906179845938664,-.906179845938664],weights=[.5688888888888889,.4786286704993665,.4786286704993665,.2369268850561891,.2369268850561891];
    const quad=(a,b)=>{const mid=(a+b)/2,half=(b-a)/2;return half*nodes.reduce((s,x,i)=>s+weights[i]*speed(mid+half*x),0);};
    const integrate=(a,b,whole,depth)=>{const mid=(a+b)/2,left=quad(a,mid),right=quad(mid,b),sum=left+right;if(depth>=14||Math.abs(sum-whole)<=1e-9*Math.max(1,Math.abs(sum)))return sum;return integrate(a,mid,left,depth+1)+integrate(mid,b,right,depth+1);};
    let length=0;for(let i=p;i<g.controlPoints.length;i++)if(u[i+1]>u[i])length+=integrate(u[i],u[i+1],quad(u[i],u[i+1]),0);return length;
  },
  sample(g,tolerance) {
    this.validate(g);
    const pts=g.controlPoints,origin=pts[0];
    const extent=Math.max(1,...pts.map(p=>Math.hypot(p.x-origin.x,p.y-origin.y,(p.z||0)-(origin.z||0))));
    const tol=Number.isFinite(tolerance)&&tolerance>0?tolerance:extent*1e-5;
    const out=[],distance=(p,a,b)=>{const v=[b.x-a.x,b.y-a.y,b.z-a.z],q=[p.x-a.x,p.y-a.y,p.z-a.z],l=v.reduce((s,x)=>s+x*x,0),t=l?Math.max(0,Math.min(1,q.reduce((s,x,i)=>s+x*v[i],0)/l)):0;return Math.hypot(...q.map((x,i)=>x-t*v[i]));};
    const subdivide=(a,b,pa,pb,depth)=>{
      const ts=[.25,.5,.75].map(v=>a+(b-a)*v),ps=ts.map(t=>this.point(g,t));
      if(depth<16&&Math.max(...ps.map(p=>distance(p,pa,pb)))>tol){subdivide(a,ts[1],pa,ps[1],depth+1);subdivide(ts[1],b,ps[1],pb,depth+1);}
      else out.push(pb);
    };
    for(let i=g.degree;i<pts.length;i++) if(g.knots[i+1]>g.knots[i]) {
      const a=g.knots[i],b=g.knots[i+1],pa=this.point(g,a),pb=this.point(g,b);
      if(!out.length)out.push(pa);subdivide(a,b,pa,pb,0);
    }
    return out;
  }
};
/* ============================================================
   AUTOCAD RENK İNDEKSİ (ACI) — 256 rengin TAM tablosu

   23.09.2026: DWG okuyucusunun kendi tablosunda yalnız 1-9 vardı;
   10-255 arası HER indeks tek bir griye (#c9d1d9) düşüyordu. Gerçek
   projelerde tabaka renkleri hemen her zaman bu aralıkta olduğu için
   (ör. bir depo projesinde 142, 210, 58, 254, 36, 201, 240, 163, 151,
   244, 50, 20) 18 tabakanın 14'ü aynı renkte açılıyordu — kullanıcının
   "renkler yok, tek renk açmış" dediği hata buydu.

   Tablo AutoCAD'in resmî acadrgb listesinden alındı (ezdxf/dxfgrabber
   ile birebir aynı). 0 = ByBlock, 256 = ByLayer; ikisi de renk değildir.
   ============================================================ */
const ACI_HEX = [
  '000000','ff0000','ffff00','00ff00','00ffff','0000ff','ff00ff','ffffff','414141','808080','ff0000','ffaaaa','bd0000','bd7e7e','810000','815656',
  '680000','684545','4f0000','4f3535','ff3f00','ffbfaa','bd2e00','bd8d7e','811f00','816056','681900','684e45','4f1300','4f3b35','ff7f00','ffd4aa',
  'bd5e00','bd9d7e','814000','816b56','683400','685645','4f2700','4f4235','ffbf00','ffeaaa','bd8d00','bdad7e','816000','817656','684e00','685f45',
  '4f3b00','4f4935','ffff00','ffffaa','bdbd00','bdbd7e','818100','818156','686800','686845','4f4f00','4f4f35','bfff00','eaffaa','8dbd00','adbd7e',
  '608100','768156','4e6800','5f6845','3b4f00','494f35','7fff00','d4ffaa','5ebd00','9dbd7e','408100','6b8156','346800','566845','274f00','424f35',
  '3fff00','bfffaa','2ebd00','8dbd7e','1f8100','608156','196800','4e6845','134f00','3b4f35','00ff00','aaffaa','00bd00','7ebd7e','008100','568156',
  '006800','456845','004f00','354f35','00ff3f','aaffbf','00bd2e','7ebd8d','00811f','568160','006819','45684e','004f13','354f3b','00ff7f','aaffd4',
  '00bd5e','7ebd9d','008140','56816b','006834','456856','004f27','354f42','00ffbf','aaffea','00bd8d','7ebdad','008160','568176','00684e','45685f',
  '004f3b','354f49','00ffff','aaffff','00bdbd','7ebdbd','008181','568181','006868','456868','004f4f','354f4f','00bfff','aaeaff','008dbd','7eadbd',
  '006081','567681','004e68','455f68','003b4f','35494f','007fff','aad4ff','005ebd','7e9dbd','004081','566b81','003468','455668','00274f','35424f',
  '003fff','aabfff','002ebd','7e8dbd','001f81','566081','001968','454e68','00134f','353b4f','0000ff','aaaaff','0000bd','7e7ebd','000081','565681',
  '000068','454568','00004f','35354f','3f00ff','bfaaff','2e00bd','8d7ebd','1f0081','605681','190068','4e4568','13004f','3b354f','7f00ff','d4aaff',
  '5e00bd','9d7ebd','400081','6b5681','340068','564568','27004f','42354f','bf00ff','eeaaff','8d00bd','ad7ebd','600081','765681','4e0068','5f4568',
  '3b004f','49354f','ff00ff','ffaaff','bd00bd','bd7ebd','810081','815681','680068','684568','4f004f','4f354f','ff00bf','ffaaea','bd008d','bd7ead',
  '810060','815676','68004e','68455f','4f003b','4f3549','ff007f','ffaad4','bd005e','bd7e9d','810040','81566b','680034','684556','4f0027','4f3542',
  'ff003f','ffaabf','bd002e','bd7e8d','81001f','815660','680019','68454e','4f0013','4f353b','333333','505050','696969','828282','bebebe','ffffff'
];

/**
 * ACI indeksi (ve varsa 24 bitlik gerçek renk) → '#rrggbb'.
 * @param {number} aci        0-255; 256 = ByLayer, 0 = ByBlock
 * @param {number} [trueColor] DWG/DXF gerçek renk (0xRRGGBB)
 */
function aciToHex(aci, trueColor) {
  if (Number.isInteger(trueColor) && trueColor >= 0 && trueColor <= 0xffffff)
    return '#' + (trueColor & 0xffffff).toString(16).padStart(6, '0');
  const i = Math.round(Math.abs(Number(aci)));
  if (!Number.isFinite(i) || i === 256) return '#ffffff';        // ByLayer
  return '#' + (ACI_HEX[i] || 'ffffff');
}

/** '#rrggbb' → en yakın ACI indeksi (1-255; 0 ve 256 üretilmez). */
function hexToAci(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ''));
  if (!m) return 7;
  const v = parseInt(m[1], 16), r = (v >> 16) & 255, g = (v >> 8) & 255, b = v & 255;
  let best = 7, bestD = Infinity;
  for (let i = 1; i < 256; i++) {
    const c = parseInt(ACI_HEX[i], 16);
    const d = (r - ((c >> 16) & 255)) ** 2 + (g - ((c >> 8) & 255)) ** 2 + (b - (c & 255)) ** 2;
    if (d < bestD) { bestD = d; best = i; }
  }
  return best;
}

if (typeof module !== 'undefined' && module.exports) module.exports = { transformFeature: _featureDonustur, insertArrayOffsets, Spline: CadSpline, aciToHex, hexToAci, ACI_HEX };
/* Renk çevirimi HEM node (dwg_parser) HEM tarayıcı (io.js) tarafında lazım.
   Node testleri io.js'i sahte bir global HaritaCAD ile yüklüyor; o yüzden
   module.exports dalına girsek bile global varsa oraya da bağlanır. */
if (typeof HaritaCAD !== 'undefined' && HaritaCAD) {
  HaritaCAD.transformFeature = _featureDonustur; HaritaCAD.insertArrayOffsets = insertArrayOffsets;
  HaritaCAD.Spline = CadSpline; HaritaCAD.aciToHex = aciToHex; HaritaCAD.hexToAci = hexToAci; HaritaCAD.ACI_HEX = ACI_HEX;
}

