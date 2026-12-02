/* ============================================================
   HaritaCAD - Dosya I/O
   DXF Parser/Writer, GeoJSON Import/Export, PNG Export
   ============================================================ */

window.HaritaCAD = window.HaritaCAD || {};

// ============================================================
//  DXF PARSER (Gelişmiş AutoCAD & Netcad Uyumlu)
// ============================================================
// ============================================================
//  DXF PARSER (Hafıza Dostu & Hızlı Akış Tabanlı)
// ============================================================
HaritaCAD.DXFParser = {
  /**
   * DXF metnini okur.
   * @returns {{ layers: Array, features: Array }}
   *
   * Netcad DXF'inde dikkat edilen noktalar:
   *  • Eski tip POLYLINE'ın köşeleri AYRI "VERTEX" nesneleridir ve
   *    SEQEND ile biter. Bunlar toplanmazsa tüm hatlar kaybolur.
   *  • Tabaka renkleri TABLES/LAYER bölümündeki ACI indeksindedir (kod 62).
   *  • TEXT yüksekliği (kod 40) harita birimindedir; yok sayılırsa
   *    yazılar sabit boyutta çizilip üst üste biner.
   */
  parse(dxfContent) {
    const lines = String(dxfContent || '').split(/\r?\n/);
    const n = lines.length;

    // Grup kodu / değer çiftlerini sırayla oku
    const pairs = [];
    for (let i = 0; i + 1 < n; i += 2) {
      const codeStr = lines[i].trim();
      if (codeStr === '') {
        // Boş satır desenkronize etmesin → 1 satır kaydır
        i -= 1;
        continue;
      }
      const code = parseInt(codeStr, 10);
      if (isNaN(code)) {
        i -= 1;
        continue;
      }
      const val = lines[i + 1];
      pairs.push([code, val]);
    }

    if(!pairs.some(([c,v])=>c===0&&v.trim()==='SECTION')||!pairs.some(([c,v])=>c===0&&v.trim()==='EOF'))throw Error('DXF dosyası eksik veya geçersiz: SECTION / EOF bölümü bulunamadı.');
    // Okunamayan TEK nesne dosyanın tamamını düşürmesin: atlananlar sayılır,
    // çağıran kullanıcıya bildirir. (Mimari DWG'lerde bir bozuk eğri yüzünden
    // 160 bin nesnelik proje hiç açılmıyordu.)
    const rapor = { atlanan: 0, ilkHata: '' };
    return {
      layers: this._parseLayerTable(pairs),
      features: this._parseEntities(pairs, this._parseBlocks(pairs), [], rapor),
      atlanan: rapor.atlanan,
      ilkHata: rapor.ilkHata
    };
  },

  // ----------------------------------------------------------
  //  TABLES → LAYER
  // ----------------------------------------------------------
  _parseLayerTable(pairs) {
    const layers = [];
    let inTable = false, cur = null;

    for (let i = 0; i < pairs.length; i++) {
      const [code, val] = pairs[i];

      if (!inTable) {
        // "0/TABLE" ardından "2/LAYER"
        if (code === 2 && val.trim() === 'LAYER' && i > 0 && pairs[i - 1][0] === 0 && pairs[i - 1][1].trim() === 'TABLE') {
          inTable = true;
        }
        continue;
      }

      if (code === 0) {
        const v = val.trim();
        if (cur && cur.name) layers.push(this._finishLayer(cur));
        cur = null;
        if (v === 'ENDTAB' || v === 'ENDSEC') break;
        if (v === 'LAYER') cur = {};
        continue;
      }
      if (!cur) continue;

      if (code === 2) cur.name = val.trim();
      else if (code === 62) cur.aci = parseInt(val, 10);
      else if (code === 420) cur.trueColor = parseInt(val, 10);
      else if (code === 70) cur.flags = parseInt(val, 10) || 0;
      else if (code === 370) cur.lineweight = parseInt(val, 10);
      else if (code === 6) cur.ltype = val;
    }
    if (cur && cur.name) layers.push(this._finishLayer(cur));
    return layers;
  },

  _finishLayer(l) {
    const aci = (l.aci === undefined || isNaN(l.aci)) ? 7 : l.aci;
    return {
      name: l.name,
      // Negatif ACI = kapalı tabaka (AutoCAD kuralı)
      color: (Number.isInteger(l.trueColor) && l.trueColor >= 0)
        ? '#' + (l.trueColor & 0xffffff).toString(16).padStart(6, '0')
        : HaritaCAD.DXFParser.aciToHex(Math.abs(aci)),
      visible: aci >= 0,
      locked: !!(l.flags & 4),
      lineWidth: (l.lineweight >= 0) ? l.lineweight / 100 : 0.25,
      lineStyle: l.ltype || 'Continuous',
      opacity: 1
    };
  },

  // ----------------------------------------------------------
  //  ENTITIES
  // ----------------------------------------------------------
  _parseBlocks(pairs) {
    const blocks = new Map();
    let inBlocks = false;
    for (let i = 0; i < pairs.length; i++) {
      const [code, raw] = pairs[i], value = raw.trim();
      if (code === 2 && value === 'BLOCKS' && pairs[i-1]?.[1].trim() === 'SECTION') inBlocks = true;
      if (!inBlocks) continue;
      if (code === 0 && value === 'ENDSEC') break;
      if (code !== 0 || value !== 'BLOCK') continue;
      const header = {};
      let j = i + 1;
      while (j < pairs.length && pairs[j][0] !== 0) { header[pairs[j][0]] = pairs[j][1]; j++; }
      const start = j;
      while (j < pairs.length && !(pairs[j][0] === 0 && pairs[j][1].trim() === 'ENDBLK')) j++;
      const name = (header[2] || header[3] || '').trim();
      if (name) blocks.set(name.toUpperCase(), { name, base: { x: Number(header[10]) || 0, y: Number(header[20]) || 0, z: Number(header[30]) || 0 },
        pairs: [[0,'SECTION'],[2,'ENTITIES'],...pairs.slice(start,j),[0,'ENDSEC']] });
      i = j;
    }
    return blocks;
  },

  _insertFeatures(data, blocks, chain, rapor) {
    const g = data.g, name = (g[2] || '').trim().toUpperCase();
    const block = blocks.get(name);
    if (!block) throw new Error('DXF blok tanımı bulunamadı: ' + name);
    if (chain.includes(name) || chain.length >= 32) throw new Error('DXF iç içe blok döngüsü/sınırı: ' + name);
    if (Number(g[70] || 1) !== 1 || Number(g[71] || 1) !== 1) {
      const features=[];
      for(const offset of HaritaCAD.insertArrayOffsets(g[70],g[71],Number(g[44]),Number(g[45]),Number(g[50]||0)*Math.PI/180)) {
        const copy={...data,g:{...g,70:1,71:1,10:Number(g[10]||0)+offset.x,20:Number(g[20]||0)+offset.y}};
        for(const f of this._insertFeatures(copy,blocks,chain,rapor)) features.push(f);
      }
      return features;
    }
    const num = (c, fallback=0) => g[c] === undefined ? fallback : Number(g[c]);
    const sx=num(41,1), sy=num(42,1), sz=num(43,1), angle=num(50)*Math.PI/180;
    const cos=Math.cos(angle), sin=Math.sin(angle), base=block.base;
    const frame=HaritaCAD.Spline.ocsFrame({x:num(210),y:num(220),z:num(230,1)});
    const transform = p => { const x=(p.x-base.x)*sx, y=(p.y-base.y)*sy; return HaritaCAD.Spline.ocsPoint({
      x:num(10)+x*cos-y*sin, y:num(20)+x*sin+y*cos, z:num(30)+((p.z||0)-base.z)*sz },frame); };
    const props = this._props(data);
    return this._parseEntities(block.pairs, blocks, [...chain,name], rapor).map(f => {
      if(props.cadInvisible)f.visible=false;
      if (!f.properties.layer || f.properties.layer === '0') f.properties.layer = props.layer;
      f.layer = f.properties.layer;
      return HaritaCAD.transformFeature(f, transform, false, sx, sy, angle);
    });
  },

  _parseEntities(pairs, blocks = new Map(), chain = [], rapor = { atlanan: 0, ilkHata: '' }) {
    const features = [];

    // ENTITIES bölümünün başını bul
    let start = -1;
    for (let i = 0; i < pairs.length; i++) {
      if (pairs[i][0] === 2 && pairs[i][1].trim() === 'ENTITIES') { start = i + 1; break; }
    }
    if (start < 0) return features;

    let type = null;
    let data = null;
    // Eski tip POLYLINE, köşelerini ayrı VERTEX nesnelerinden toplar
    let openPolyline = null;

    // Tek nesnenin hatası dosyayı düşürmesin — atla, say, devam et.
    const flush = () => { try { _flush(); } catch (err) {
      rapor.atlanan++;
      if (!rapor.ilkHata) rapor.ilkHata = (type || '?') + ': ' + err.message;
    } };

    const _flush = () => {
      if (!type || !data) return;
      for(const code of [10,11,12,13,20,21,22,23,30,31,32,33,38,40,41,42,50,51]){
        if(data.g[code]!==undefined&&!Number.isFinite(Number(data.g[code])))throw Error('Geçersiz sayısal DXF alanı: '+code);
      }

      if (type === 'INSERT') {
        for (const f of this._insertFeatures(data, blocks, chain, rapor)) features.push(f);
        return;
      }

      if (type === 'VERTEX') {
        if (openPolyline && data.pts.length > 0) {
          const p = data.pts[0];
          if (!(openPolyline.flags & 8)) p.z = openPolyline.elevation;
          openPolyline.pts.push(p);
        }
        return;
      }

      if (type === 'SEQEND') {
        if (openPolyline) {
          const f = this._polylineFeature(openPolyline.pts, openPolyline.flags, openPolyline.props, openPolyline.plane);
          if (f) features.push(f);
          openPolyline = null;
        }
        return;
      }

      if (type === 'POLYLINE') {
        if (openPolyline) {
          const f = this._polylineFeature(openPolyline.pts, openPolyline.flags, openPolyline.props, openPolyline.plane);
          if (f) features.push(f);
        }
        openPolyline = { pts: [], flags: data.g70 || 0, elevation: parseFloat(data.g[30]) || 0, props: this._props(data),
          plane:(data.g70&8)?null:{kind:'POLYLINE',normal:{x:Number(data.g[210]??0),y:Number(data.g[220]??0),z:Number(data.g[230]??1)}} };
        return;
      }

      const f = this._createFeature(type, data);
      if (f) features.push(f);
      else {rapor.atlanan++;if(!rapor.ilkHata)rapor.ilkHata="Okunamayan nesne: "+type;}
    };

    for (let i = start; i < pairs.length; i++) {
      const [code, rawVal] = pairs[i];
      const val = rawVal;

      if (code === 0) {
        flush();
        const v = val.trim();
        if (v === 'ENDSEC' || v === 'EOF') {
          if (openPolyline) {
            try {
              const f = this._polylineFeature(openPolyline.pts, openPolyline.flags, openPolyline.props, openPolyline.plane);
              if (f) features.push(f);
            } catch (err) {
              rapor.atlanan++;
              if (!rapor.ilkHata) rapor.ilkHata = 'POLYLINE: ' + err.message;
            }
            openPolyline = null;
          }
          type = null;
          break;
        }
        type = v;
        data = { pts: [], g: {}, textChunks: [] };
        continue;
      }
      if (!data) continue;
      if(type==='SPLINE') {
        if(code===40||code===41) {const key=code===40?'knots':'weights';(data[key]||=[]).push(Number(val));continue;}
        if(code===11) {(data.fitPoints||=[]).push({x:Number(val),y:0,z:0});continue;}
        if((code===21||code===31)&&data.fitPoints?.length) {data.fitPoints[data.fitPoints.length-1][code===21?'y':'z']=Number(val);continue;}
      }
      if (type === 'MTEXT' && code === 3) data.textChunks.push(val);
      if (type === 'MTEXT' && (code === 50 || code === 11)) data.rotationSource = code;

      if (code === 10) {
        data.pts.push({ x: parseFloat(val) || 0, y: 0, z: 0, bulge: 0, phase: data.phase || 0 });
        data.g[10] = val;
      } else if (code === 20) {
        if (data.pts.length) data.pts[data.pts.length - 1].y = parseFloat(val) || 0;
        data.g[20] = val;
      } else if (code === 30) {
        if (data.pts.length) data.pts[data.pts.length - 1].z = parseFloat(val) || 0;
        data.g[30] = val;
      } else if (code === 42) {
        if (data.pts.length) data.pts[data.pts.length - 1].bulge = parseFloat(val) || 0;
        data.g[42] = val;
      } else {
        if (code === 70) data.g70 = parseInt(val, 10) || 0;
        if (code === 91) data.phase = 1;        // sınır yolları başlıyor
        else if (code === 98) data.phase = 2;   // tohum noktaları başlıyor
        data.g[code] = val;
      }
    }

    flush();
    return features;
  },

  _props(data) {
    const layer = (data.g[8] || '0').trim();
    const props = { layer, source: 'AutoCAD/Netcad' };
    if(Number(data.g[60])===1)props.cadInvisible=true;
    const aci = parseInt(data.g[62], 10);
    if (!isNaN(aci) && aci > 0 && aci !== 256) props.color = this.aciToHex(aci);
    const rgb = Number(data.g[420]);
    if (data.g[420] !== undefined && Number.isInteger(rgb) && rgb >= 0 && rgb <= 0xffffff)
      props.color = '#' + rgb.toString(16).padStart(6, '0');
    const weight = Number(data.g[370]);
    if (data.g[370] !== undefined && Number.isFinite(weight) && weight >= 0) props.lineWidth = weight / 100;
    if (data.g[6]) props.lineStyle = data.g[6].trim();
    return props;
  },

  _styleFor(props) {
    const st = {};
    if (props.color) st.color = props.color;
    if (props.lineStyle) st.lineStyle = props.lineStyle;
    if (props.lineWidth !== undefined) st.lineWidth = props.lineWidth;
    return Object.keys(st).length > 0 ? st : null;
  },

  _polylineFeature(rawPts, flags, props, plane=null) {
    if (!rawPts || rawPts.length < 2) return null;
    const pts = rawPts.map(p => ({ x: p.x, y: p.y, z: p.z || 0, bulge: p.bulge || 0 }));
    if(plane&&!(plane.normal.x===0&&plane.normal.y===0&&plane.normal.z>0)) {
      const f=new HaritaCAD.Feature('spline',HaritaCAD.Spline.fromOcsPolyline({...plane,points:pts,closed:!!(flags&1),flags:flags&129}),props);
      if(props.cadInvisible)f.visible=false;f.style=this._styleFor(props);return f;
    }
    const closedFlag = (flags & 1) === 1;
    const first = pts[0], last = pts[pts.length - 1];
    const coincident = pts.length >= 3 && Math.hypot(first.x - last.x, first.y - last.y) < 1e-6;
    const closed = closedFlag || coincident;
    // KAPALI BAYRAĞI (70=1) varsa kapanış DXF'te ÖRTÜKtür: son nokta gerçek bir
    // köşedir, atılırsa tam turda köşe kaybedilir (24 MB'lık test çiziminde
    // 69.155 → 69.151). Yalnız bayrak YOKken, çakışan son nokta açıkça
    // "kapanış tekrarı" demektir; o zaman atılır.
    const ring = (coincident && !closedFlag) ? pts.slice(0, -1) : pts;
    if (closed && ring.length >= 2) {
      const f = new HaritaCAD.Feature('polygon', { points: ring }, props);
      if(props.cadInvisible)f.visible=false;
      f.style = this._styleFor(props);
      return f;
    }
    const f = new HaritaCAD.Feature('polyline', { points: pts }, props);
    if(props.cadInvisible)f.visible=false;
    f.style = this._styleFor(props);
    return f;
  },

  _createFeature(type, data) {
    const props = this._props(data);
    const g = data.g;
    const pts = data.pts;
    const num = (c, d = 0) => { const v = parseFloat(g[c]); return isNaN(v) ? d : v; };

    let feature = null;

    switch (type) {
      case 'ELLIPSE':
        feature=new HaritaCAD.Feature('spline',HaritaCAD.Spline.fromEllipse({center:{x:num(10),y:num(20),z:num(30)},major:{x:num(11),y:num(21),z:num(31)},normal:{x:num(210),y:num(220),z:num(230,1)},ratio:num(40),start:num(41),end:num(42,2*Math.PI)}),props);break;
      case 'SPLINE': {
        const geometry={degree:num(71),flags:num(70),controlPoints:pts.map(p=>({x:p.x,y:p.y,z:p.z})),knots:data.knots||[],weights:data.weights||[],fitPoints:data.fitPoints||[]};
        for(const [key,code] of [['startTangent',12],['endTangent',13],['normal',210]]) if(g[code]!==undefined) geometry[key]={x:num(code),y:num(code+10),z:num(code+20)};
        // Uyum noktalı eğride kontrol noktası/düğüm dosyada yoktur, hesaplanır.
        feature=new HaritaCAD.Feature('spline',HaritaCAD.Spline.fromCadSpline(geometry),props);break;
      }
      case 'POINT':
        if (!pts.length) return null;
        feature = new HaritaCAD.Feature('point', { x: pts[0].x, y: pts[0].y, z: (pts[0].z !== undefined ? pts[0].z : num(30)) }, props);
        break;

      case 'LINE':
        feature = new HaritaCAD.Feature('line', {
          x1: num(10), y1: num(20), z1: num(30),
          x2: num(11), y2: num(21), z2: num(31)
        }, props);
        break;

      case 'CIRCLE':
      case 'ARC': {
        const geometry={cx:num(10),cy:num(20),cz:num(30),radius:num(40,1)};
        if(type==='ARC')Object.assign(geometry,{startAngle:num(50)*Math.PI/180,endAngle:num(51,360)*Math.PI/180});
        const normal={x:num(210),y:num(220),z:num(230,1)};
        feature=normal.x===0&&normal.y===0&&normal.z>0
          ? new HaritaCAD.Feature(type.toLowerCase(),geometry,props)
          : new HaritaCAD.Feature('spline',HaritaCAD.Spline.fromOcsCircle(geometry,normal,type==='CIRCLE'),props);
        break;
      }

      case 'LWPOLYLINE':
        return this._polylineFeature(pts.map(p => ({ ...p, z: num(38) })), data.g70 || 0, props,
          {kind:'LWPOLYLINE',normal:{x:num(210),y:num(220),z:num(230,1)}});

      case 'SOLID':
      case '3DFACE': {
        if ([10, 11, 12].some(c => g[c] === undefined)) return null;
        const q = [0, 1, 2, 3].map(i => ({ x: num(10 + i), y: num(20 + i), z: num(30 + i) }));
        if (g[13] === undefined) q[3] = { ...q[2] };
        const triangle = q[2].x === q[3].x && q[2].y === q[3].y && q[2].z === q[3].z;
        const quad = triangle ? q.slice(0, 3) : (type === 'SOLID' ? [q[0], q[1], q[3], q[2]] : q);
        props.filled = true;
        props.dxfFaceType = type;
        if (type === '3DFACE') props.dxfInvisibleEdges = num(70);
        feature = new HaritaCAD.Feature('polygon', { points: quad }, props);
        break;
      }

      case 'HATCH': {
        const ring = pts.filter(p => p.phase === 1).map(p => ({ x: p.x, y: p.y, z: p.z || 0 }));
        if (ring.length < 3) return null;
        props.filled = true;
        feature = new HaritaCAD.Feature('polygon', { points: ring }, props);
        break;
      }

      case 'TEXT':
      case 'ATTRIB':
      case 'ATTDEF':
      case 'MTEXT': {
        if(type==='ATTDEF' && !(num(70)&2)) return null;
        const rawText = (type === 'MTEXT' ? (data.textChunks || []).join('') : '') + (g[1] || '');
        const text = this._cleanText(rawText, type === 'MTEXT');
        if (!text) return null;
        const height = num(40, type === 'MTEXT' ? num(46, 2.5) : 2.5);
        const rot = type === 'MTEXT'
          ? (data.rotationSource === 11 ? Math.atan2(num(21), num(11, 1)) : num(50)) * 180 / Math.PI
          : num(50);
        const z = num(30);
        props.text = text;
        feature = new HaritaCAD.Feature('text', { x: num(10), y: num(20), z, text, rotation: rot }, props);
        if(type==='ATTRIB'||type==='ATTDEF') {
          props.cadAttribute={tag:(g[2]||'').trim(),flags:num(70),kind:type};
          feature.visible=!(num(70)&1);
        }
        if(num(60)===1) feature.visible=false;
        feature.style = Object.assign({ fontSize: height || 2.5, rotation: rot }, this._styleFor(props) || {});
        if(type==='TEXT'&&(num(72)||num(73))){
          const h=num(72),v=num(73);
          if(h<=2){feature.style.anchor=({0:'b',1:'b',2:'m',3:'t'}[v]||'b')+({0:'l',1:'c',2:'r'}[h]||'l');
            feature.geometry.x=num(11,num(10));feature.geometry.y=num(21,num(20));feature.geometry.z=num(31,num(30));}
        }
        if (type === 'MTEXT') {
          const anchors = ['tl', 'tc', 'tr', 'ml', 'mc', 'mr', 'bl', 'bc', 'br'];
          feature.style.anchor = anchors[num(71, 1) - 1] || 'tl';
          feature.style.lineSpacing = num(44, 1);
          props.dxfMtext = { rawText, plainText: text, width: num(41), attachment: num(71, 1),
            direction: num(72, 1), spacingStyle: num(73, 1) };
        }
        return feature;
      }

    }
    if (feature) {feature.style = this._styleFor(props);if(props.cadInvisible)feature.visible=false;}
    return feature;
  },

  // MTEXT biçim kodlarını temizle: \P satır sonu, \f.. yazı tipi, {} gruplar
  _cleanText(t, multiline = false) {
    const input = String(t); let out = '';
    for (let i = 0; i < input.length; i++) {
      if (input[i] === '\\') {
        const rest = input.slice(i);
        const unicode = /^\\U\+([0-9a-f]{4})/i.exec(rest);
        if (unicode) { out += String.fromCharCode(parseInt(unicode[1], 16)); i += unicode[0].length - 1; continue; }
        if (multiline) {
          const next = input[i + 1];
          if (next === '\\' || next === '{' || next === '}') { out += next; i++; continue; }
          if (next === 'P') { out += '\n'; i++; continue; }
          if (next === '~') { out += '\u00a0'; i++; continue; }
          if (/[LlOoKk]/.test(next || '')) { i++; continue; }
          const format = /^\\[ACcFfHQTWp][^;]*;/.exec(rest);
          if (format) { i += format[0].length - 1; continue; }
          const stack = /^\\S([^;]*);/.exec(rest);
          if (stack) { out += stack[1].replace(/[\^#]/g, '/'); i += stack[0].length - 1; continue; }
        }
      }
      if (multiline && (input[i] === '{' || input[i] === '}')) continue;
      out += input[i];
    }
    return out.replace(/%%[dDcCpP]/g, m => ({ '%%d': '°', '%%c': 'Ø', '%%p': '±' }[m.toLowerCase()]));
  },

  /**
   * AutoCAD renk indeksi (ACI) → hex.
   * 23.09.2026: burada 10-249 aralığı HSV ile ÜRETİLİYORDU ve gerçek AutoCAD
   * paletiyle birkaç birim kayıyordu. Artık DWG okuyucusuyla ORTAK olan
   * resmî 256'lık tablo kullanılıyor (cad_transform.js: ACI_HEX).
   */
  aciToHex(aci) {
    return HaritaCAD.aciToHex(aci);
  }
};

// ============================================================
//  DXF WRITER — AutoCAD 2000 (AC1015) tam iskelet
//
//  Netcad ve AutoCAD, AC1015 sürümünü bildiren bir dosyada o sürümün
//  zorunlu yapılarını arar. Eksikse dosya reddedilir ve çizim BOŞ açılır.
//  Bu yüzden aşağıdaki bölümlerin hepsi yazılır:
//    • Her nesne ve tablo kaydında benzersiz handle (kod 5 / 105)
//    • Subclass işaretleri (kod 100)
//    • VPORT, LTYPE, LAYER, STYLE, VIEW, UCS, APPID, DIMSTYLE, BLOCK_RECORD
//    • BLOCKS bölümü (*Model_Space, *Paper_Space)
//    • OBJECTS bölümü (kök sözlük)
//    • $EXTMIN / $EXTMAX — açılışta ekranın çizime gelmesi için
// ============================================================
(function () {

// --- DXF grup kodu yazım yardımcıları (bu dosyaya özel) ---
function g(code, value) {
  return code + '\n' + value + '\n';
}

function num(v) {
  const n = Number(v);
  if (!isFinite(n)) return '0.0';
  // TAM DUYARLIK: toFixed(8) koordinatı yuvarlıyordu (13729.43162655526 →
  // 13729.43162656) ve aç-kaydet turunda değer değişiyordu. String(n) bir
  // double'ı BİREBİR geri okunacak en kısa gösterimle yazar → kayıpsız.
  // DXF üstel gösterimi sevmez; nadir uç değerlerde sabit gösterime düşülür.
  let s = String(n);
  if (s.indexOf('e') >= 0 || s.indexOf('E') >= 0) {
    s = n.toFixed(12).replace(/0+$/, '');
    if (s.endsWith('.')) s += '0';
    return s;
  }
  return s.indexOf('.') >= 0 ? s : s + '.0';
}

function pt(x, y, z) {
  return g(10, num(x)) + g(20, num(y)) + g(30, num(z || 0));
}

HaritaCAD.DXFWriter = {
  write(project, options={}) {
    this._allowUnsupported=options.allowUnsupported===true;
    this._omitted=[];
    // Handle sayacı: sabit iskelet handle'ları 0xFF altında kalır
    this._handle = 0x100;

    const bounds = this._bounds(project);
    let dxf = '';
    dxf += this._header(project, bounds);
    dxf += g(0, 'SECTION') + g(2, 'CLASSES') + g(0, 'CLASS')
      + g(1, 'ACDBDICTIONARYWDFLT') + g(2, 'AcDbDictionaryWithDefault')
      + g(3, 'ObjectDBX Classes') + g(90, 0) + g(280, 0) + g(281, 0) + g(0, 'ENDSEC');
    dxf += this._tables(project);
    dxf += this._blocks();
    dxf += this._entities(project);
    dxf += this._objects();
    dxf += g(0, 'EOF');
    return dxf;
  },

  // Yeni benzersiz handle (büyük harf onaltılık)
  _nextHandle() {
    return (this._handle++).toString(16).toUpperCase();
  },

  _bounds(project) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const layer of project.layers) {
      for (const f of layer.features) {
        const b = f.getBounds();
        if (b.minX < minX) minX = b.minX;
        if (b.minY < minY) minY = b.minY;
        if (b.maxX > maxX) maxX = b.maxX;
        if (b.maxY > maxY) maxY = b.maxY;
      }
    }
    if (!isFinite(minX)) return { minX: 0, minY: 0, maxX: 100, maxY: 100 };
    // Sıfır genişlikli sınır kutusu okuyucuları şaşırtır
    if (maxX - minX < 1e-6) { minX -= 1; maxX += 1; }
    if (maxY - minY < 1e-6) { minY -= 1; maxY += 1; }
    return { minX, minY, maxX, maxY };
  },

  // ----------------------------------------------------------
  _header(project, b) {
    const activeLayer = project.layers.find(l => l.id === project.activeLayerId) || project.layers[0];
    let s = g(0, 'SECTION') + g(2, 'HEADER');
    s += g(9, '$ACADVER') + g(1, 'AC1015');
    // Netcad ANSI bekler; dosya CP1254 baytlarıyla kaydedilir
    s += g(9, '$DWGCODEPAGE') + g(3, 'ANSI_1254');
    s += g(9, '$HANDSEED') + g(5, 'FFFF');
    s += g(9, '$INSBASE') + pt(0, 0, 0);
    s += g(9, '$EXTMIN') + pt(b.minX, b.minY, 0);
    s += g(9, '$EXTMAX') + pt(b.maxX, b.maxY, 0);
    s += g(9, '$LIMMIN') + g(10, num(b.minX)) + g(20, num(b.minY));
    s += g(9, '$LIMMAX') + g(10, num(b.maxX)) + g(20, num(b.maxY));
    s += g(9, '$CLAYER') + g(8, (activeLayer && activeLayer.name) || '0');
    s += g(9, '$INSUNITS') + g(70, 6);          // 6 = metre
    s += g(9, '$LUNITS') + g(70, 2);            // ondalık
    s += g(9, '$LUPREC') + g(70, 4);
    s += g(9, '$AUNITS') + g(70, 0);
    s += g(9, '$AUPREC') + g(70, 4);
    s += g(9, '$TEXTSTYLE') + g(7, 'Standard');
    s += g(9, '$CELTYPE') + g(6, 'ByLayer');
    s += g(9, '$CECOLOR') + g(62, 256);         // ByLayer
    s += g(9, '$PDMODE') + g(70, 34);           // nokta sembolü: daire + artı
    s += g(9, '$PDSIZE') + g(40, '-3.0');       // ekrana göre %3
    s += g(0, 'ENDSEC');
    return s;
  },

  // ----------------------------------------------------------
  _tables(project) {
    let s = g(0, 'SECTION') + g(2, 'TABLES');

    // --- VPORT: açılış görünümü çizimi kapsasın ---
    const b = this._bounds(project);
    const cx = (b.minX + b.maxX) / 2;
    const cy = (b.minY + b.maxY) / 2;
    const height = Math.max(b.maxY - b.minY, (b.maxX - b.minX) * 0.6, 1);
    s += g(0, 'TABLE') + g(2, 'VPORT') + g(5, '8') + g(100, 'AcDbSymbolTable') + g(70, 1);
    s += g(0, 'VPORT') + g(5, '30') + g(100, 'AcDbSymbolTableRecord') + g(100, 'AcDbViewportTableRecord');
    s += g(2, '*Active') + g(70, 0);
    s += g(10, '0.0') + g(20, '0.0') + g(11, '1.0') + g(21, '1.0');
    s += g(12, num(cx)) + g(22, num(cy));
    s += g(13, '0.0') + g(23, '0.0') + g(14, '10.0') + g(24, '10.0') + g(15, '10.0') + g(25, '10.0');
    s += g(16, '0.0') + g(26, '0.0') + g(36, '1.0') + g(17, '0.0') + g(27, '0.0') + g(37, '0.0');
    s += g(40, num(height * 1.1)) + g(41, '1.6') + g(42, '50.0') + g(43, '0.0') + g(44, '0.0');
    s += g(50, '0.0') + g(51, '0.0') + g(71, 0) + g(72, 100) + g(73, 1) + g(74, 3);
    s += g(75, 0) + g(76, 0) + g(77, 0) + g(78, 0);
    s += g(0, 'ENDTAB');

    /* --- LTYPE ---
       Standartlar + ÇİZİMDE GERÇEKTEN KULLANILAN Netcad/Semboloji tipleri.
       25.09.2026'ya kadar yalnız 7 standart yazılıyordu: KESIKLI, ÇİT-1, ORMAN
       gibi bir tiple çizilen çizim DXF'e Continuous olarak gidiyor, geri
       açılınca DÜZ çizgi oluyordu (kullanıcının bildirdiği hata). Artık tip adı
       tabloya da yazıldığı için gidiş-dönüş adı koruyor. */
    const STANDART = ['ByBlock', 'ByLayer', 'Continuous', 'DASHED', 'DOTTED', 'DASHDOT', 'CENTER'];
    const kullanilan = new Set();
    for (const l of project.layers) {
      const a = String(l.lineStyle || '').trim();
      if (a && a.toLowerCase() !== 'solid' && !STANDART.some(x => x.toUpperCase() === a.toUpperCase())) kullanilan.add(a);
      for (const f of l.features) {
        const b = String((f.style && f.style.lineStyle) || '').trim();
        if (b && b.toLowerCase() !== 'solid' && !STANDART.some(x => x.toUpperCase() === b.toUpperCase())) kullanilan.add(b);
      }
    }
    const ekTipler = [...kullanilan];
    s += g(0, 'TABLE') + g(2, 'LTYPE') + g(5, '5') + g(100, 'AcDbSymbolTable') + g(70, 7 + ekTipler.length);
    s += this._ltype('14', 'ByBlock', '');
    s += this._ltype('15', 'ByLayer', '');
    s += this._ltype('16', 'Continuous', 'Solid line');
    s += this._ltype('17', 'DASHED', 'Dashed __ __ __ __');
    s += this._ltype('18', 'DOTTED', 'Dotted . . . . .');
    s += this._ltype('19', 'DASHDOT', 'Dash dot _ . _ . _');
    s += this._ltype('1A', 'CENTER', 'Center _ _ . _ _');
    for (const ad of ekTipler) s += this._ltype(this._nextHandle(), ad, 'Netcad ' + ad);
    s += g(0, 'ENDTAB');
    this._ltypeYazilan = new Set([...STANDART.map(x => x.toUpperCase()), ...ekTipler.map(x => x.toUpperCase())]);

    // --- LAYER ---
    s += g(0, 'TABLE') + g(2, 'LAYER') + g(5, '2') + g(100, 'AcDbSymbolTable') + g(70, project.layers.length);
    for (const layer of project.layers) {
      const rgb = this._hexToRgb(layer.color);
      // Çizgi tipi LTYPE tablosuna da yazıldığı için adıyla korunur (bkz. _tables).
      const ls = String(layer.lineStyle || '').trim();
      const lsU = ls.toUpperCase();
      const ltype = (ls && lsU !== 'SOLID' && this._ltypeYazilan && this._ltypeYazilan.has(lsU)) ? ls : 'Continuous';
      s += g(0, 'LAYER') + g(5, this._nextHandle());
      s += g(100, 'AcDbSymbolTableRecord') + g(100, 'AcDbLayerTableRecord');
      s += g(2, this._layerName(layer.name));
      s += g(70, layer.locked ? 4 : 0);
      s += g(62, layer.visible === false ? -this._colorToAci(layer.color) : this._colorToAci(layer.color));
      if (rgb) s += g(420, (rgb.r << 16) | (rgb.g << 8) | rgb.b);
      s += g(6, ltype);
      s += g(370, this._lineweight(layer.lineWidth ?? 0.25, true));  // 1/100 mm, standart değer
      s += g(390, 'F');
    }
    s += g(0, 'ENDTAB');

    // --- STYLE: TEXT nesneleri "Standard" stiline bağlanır ---
    s += g(0, 'TABLE') + g(2, 'STYLE') + g(5, '3') + g(100, 'AcDbSymbolTable') + g(70, 1);
    s += g(0, 'STYLE') + g(5, '11') + g(100, 'AcDbSymbolTableRecord') + g(100, 'AcDbTextStyleTableRecord');
    s += g(2, 'Standard') + g(70, 0) + g(40, '0.0') + g(41, '1.0') + g(50, '0.0');
    s += g(71, 0) + g(42, '2.5') + g(3, 'txt') + g(4, '');
    s += g(0, 'ENDTAB');

    // --- VIEW / UCS: boş ama bölüm var olmalı ---
    s += g(0, 'TABLE') + g(2, 'VIEW') + g(5, '6') + g(100, 'AcDbSymbolTable') + g(70, 0) + g(0, 'ENDTAB');
    s += g(0, 'TABLE') + g(2, 'UCS') + g(5, '7') + g(100, 'AcDbSymbolTable') + g(70, 0) + g(0, 'ENDTAB');

    // --- APPID ---
    s += g(0, 'TABLE') + g(2, 'APPID') + g(5, '9') + g(100, 'AcDbSymbolTable') + g(70, 1);
    s += g(0, 'APPID') + g(5, '12') + g(100, 'AcDbSymbolTableRecord') + g(100, 'AcDbRegAppTableRecord');
    s += g(2, 'ACAD') + g(70, 0);
    s += g(0, 'ENDTAB');

    // --- DIMSTYLE ---
    s += g(0, 'TABLE') + g(2, 'DIMSTYLE') + g(5, 'A') + g(100, 'AcDbSymbolTable') + g(70, 1);
    s += g(100, 'AcDbDimStyleTable') + g(71, 0);
    s += g(0, 'DIMSTYLE') + g(105, '27') + g(100, 'AcDbSymbolTableRecord') + g(100, 'AcDbDimStyleTableRecord');
    s += g(2, 'Standard') + g(70, 0);
    s += g(0, 'ENDTAB');

    // --- BLOCK_RECORD: AC1015'te zorunlu, sahiplik zinciri buradan başlar ---
    s += g(0, 'TABLE') + g(2, 'BLOCK_RECORD') + g(5, '1') + g(100, 'AcDbSymbolTable') + g(70, 2);
    s += g(0, 'BLOCK_RECORD') + g(5, '1F') + g(100, 'AcDbSymbolTableRecord') + g(100, 'AcDbBlockTableRecord') + g(2, '*Model_Space');
    s += g(0, 'BLOCK_RECORD') + g(5, '1B') + g(100, 'AcDbSymbolTableRecord') + g(100, 'AcDbBlockTableRecord') + g(2, '*Paper_Space');
    s += g(0, 'ENDTAB');

    s += g(0, 'ENDSEC');
    return s;
  },

  /* 25.09.2026: Netcad/Semboloji çizgi tiplerinin deseni (piksel) DXF birimine
     çevrilir. Süslemeli tipler (ÇİT, DUVAR, İRTİFAK…) DXF'te çizilemez; onlar
     için makul bir kesik desen yazılır — ÖNEMLİ OLAN ADIN KORUNMASI, çünkü
     HaritaCAD dosyayı geri açınca kendi desenini ada göre yeniden kuruyor. */
  _sembolojiDeseni(ad) {
    const S = (typeof HaritaCAD !== 'undefined') && HaritaCAD.Semboloji;
    const t = S && S.tip ? S.tip(ad) : null;
    if (t && Array.isArray(t.dash) && t.dash.length) {
      const out = [];
      t.dash.forEach((v, i) => out.push(i % 2 ? -Math.abs(v) / 10 : Math.abs(v) / 10));
      return out;
    }
    if (t && (t.sus || t.dalga || t.cift)) return [0.8, -0.35];   // süslemeli: temsilî kesik
    return null;
  },

  _ltype(handle, name, desc) {
    const patterns = { DASHED: [0.5, -0.25], DOTTED: [0, -0.25], DASHDOT: [0.5, -0.25, 0, -0.25], CENTER: [1.25, -0.25, 0.25, -0.25] };
    const pattern = patterns[name] || this._sembolojiDeseni(name) || [];
    let s = g(0, 'LTYPE') + g(5, handle);
    s += g(100, 'AcDbSymbolTableRecord') + g(100, 'AcDbLinetypeTableRecord');
    s += g(2, name) + g(70, 0) + g(3, desc) + g(72, 65) + g(73, pattern.length)
      + g(40, num(pattern.reduce((sum, v) => sum + Math.abs(v), 0)));
    for (const v of pattern) s += g(49, num(v)) + g(74, 0);
    return s;
  },

  // ----------------------------------------------------------
  _blocks() {
    let s = g(0, 'SECTION') + g(2, 'BLOCKS');

    s += g(0, 'BLOCK') + g(5, '20') + g(330, '1F') + g(100, 'AcDbEntity') + g(8, '0');
    s += g(100, 'AcDbBlockBegin') + g(2, '*Model_Space') + g(70, 0) + pt(0, 0, 0);
    s += g(3, '*Model_Space') + g(1, '');
    s += g(0, 'ENDBLK') + g(5, '21') + g(330, '1F') + g(100, 'AcDbEntity') + g(8, '0') + g(100, 'AcDbBlockEnd');

    s += g(0, 'BLOCK') + g(5, '1C') + g(330, '1B') + g(100, 'AcDbEntity') + g(67, 1) + g(8, '0');
    s += g(100, 'AcDbBlockBegin') + g(2, '*Paper_Space') + g(70, 0) + pt(0, 0, 0);
    s += g(3, '*Paper_Space') + g(1, '');
    s += g(0, 'ENDBLK') + g(5, '1D') + g(330, '1B') + g(100, 'AcDbEntity') + g(67, 1) + g(8, '0') + g(100, 'AcDbBlockEnd');

    s += g(0, 'ENDSEC');
    return s;
  },

  _objects() {
    let s = g(0, 'SECTION') + g(2, 'OBJECTS');
    s += g(0, 'DICTIONARY') + g(5, 'C') + g(330, '0') + g(100, 'AcDbDictionary') + g(281, 1);
    s += g(3, 'ACAD_GROUP') + g(350, 'D');
    s += g(3, 'ACAD_PLOTSTYLENAME') + g(350, 'E');
    s += g(0, 'DICTIONARY') + g(5, 'D') + g(330, 'C') + g(100, 'AcDbDictionary') + g(281, 1);
    s += g(0, 'ACDBDICTIONARYWDFLT') + g(5, 'E') + g(330, 'C')
      + g(100, 'AcDbDictionary') + g(281, 1) + g(3, 'Normal') + g(350, 'F')
      + g(100, 'AcDbDictionaryWithDefault') + g(340, 'F');
    s += g(0, 'ACDBPLACEHOLDER') + g(5, 'F') + g(330, 'E');
    s += g(0, 'ENDSEC');
    return s;
  },

  // ----------------------------------------------------------
  _entities(project) {
    let s = g(0, 'SECTION') + g(2, 'ENTITIES');
    for (const layer of project.layers) {
      const layerName = this._layerName(layer.name);
      for (const feature of layer.features) {
        const body=this._featureToDxf(feature, layerName);
        if(!body){
          this._omitted.push({type:feature.type,layer:layer.name,id:feature.id});
          continue;
        }
        s += body;
      }
    }
    if(this._omitted.length&&!this._allowUnsupported){
      const e=new Error(this._omitted.length+' nesne DXF/DWG içine yazılamıyor. HCAD tüm proje verilerini saklar.');
      e.omitted=this._omitted.slice();throw e;
    }
    s += g(0, 'ENDSEC');
    return s;
  },

  // Her nesnenin ortak başlığı: handle, sahip (model space), katman
  _entityHead(type, layerName, subclass) {
    let s = g(0, type) + g(5, this._nextHandle()) + g(330, '1F');
    s += g(100, 'AcDbEntity') + g(8, layerName) + g(100, subclass);
    return s;
  },

  _featureToDxf(feature, layerName) {
    const body = this._geometryToDxf(feature, layerName);
    if (!body) return body;
    const style = feature.style || {};
    let common = '';
    if(feature.visible===false) common += g(60,1);
    const rgb = this._hexToRgb(style.color);
    if (rgb) common += g(62, this._colorToAci(style.color)) + g(420, (rgb.r << 16) | (rgb.g << 8) | rgb.b);
    if (Number.isFinite(style.lineWidth) && style.lineWidth >= 0) common += g(370, this._lineweight(style.lineWidth));
    const ham = String(style.lineStyle || '').trim();
    const type = ham.toUpperCase();
    if (['DASHED', 'DOTTED', 'DASHDOT', 'CENTER', 'CONTINUOUS', 'BYBLOCK', 'BYLAYER'].includes(type)) common += g(6, type);
    else if (type === 'SOLID') common += g(6, 'Continuous');
    // Netcad/Semboloji tipi: LTYPE tablosuna yazıldıysa adıyla geçer
    else if (ham && this._ltypeYazilan && this._ltypeYazilan.has(type)) common += g(6, ham);
    // Yalnız ana nesnenin AcDbEntity alanına ekle; VERTEX sahipliğine dokunma.
    const marker = g(100, 'AcDbEntity') + g(8, layerName);
    return body.replace(marker, marker + common);
  },

  _geometryToDxf(feature, layerName) {
    const g_ = feature.geometry;
    if (!g_) return '';
    const finite=v=>typeof v==='number'&&Number.isFinite(v);
    const requireKeys=keys=>{if(keys.some(k=>!finite(g_[k])))throw Error(layerName+' tabakasındaki '+feature.type+' nesnesinin koordinatı/ölçüsü geçersiz.');};
    if(['point','text'].includes(feature.type))requireKeys(['x','y']);
    if(feature.type==='line')requireKeys(['x1','y1','x2','y2']);
    if(feature.type==='rectangle')requireKeys(['x','y','width','height']);
    if(['circle','arc'].includes(feature.type)){requireKeys(['cx','cy','radius']);if(g_.radius<=0)throw Error('Daire/yay yarıçapı pozitif olmalı.');}
    if(feature.type==='arc')requireKeys(['startAngle','endAngle']);
    // Kapalı poligon normalde en az 3 köşe ister; ancak yaylı (bulge≠0) iki köşeli
    // kapalı LWPOLYLINE geçerli bir daire/halka tanımıdır (AutoCAD DONUT, BİRLEŞTİR ile iki yarım yay).
    const minKose=feature.type==='polygon'?(Array.isArray(g_.points)&&g_.points.length===2&&g_.points.some(p=>p&&finite(p.bulge)&&Math.abs(p.bulge)>1e-12)?2:3):2;
    if(['polyline','polygon'].includes(feature.type)&&(!Array.isArray(g_.points)||g_.points.length<minKose||g_.points.some(p=>!p||!finite(p.x)||!finite(p.y))))throw Error(layerName+' tabakasında eksik/geçersiz köşeli '+feature.type+' var.');
    for(const p of [g_,...(g_.points||[])])for(const k of ['z','z1','z2','cz','bulge'])if(p[k]!=null&&!finite(p[k]))throw Error('Nesnede geçersiz kot veya yay katsayısı var.');

    switch (feature.type) {
      case 'spline': {
        HaritaCAD.Spline.validate(g_);
        if(HaritaCAD.Spline.isOriginalPolyline(g_))return this._ocsPolyline(g_.cadPolyline,layerName);
        if(g_.cadEllipse) {
          const e=g_.cadEllipse;
          if(HaritaCAD.Spline.isOriginalEllipse(g_)) {
            const circular=HaritaCAD.Spline.circularDxf(e);
            if(circular) {
              let s=this._entityHead(circular.type,layerName,'AcDbCircle')+pt(circular.center.x,circular.center.y,circular.center.z)+g(40,num(circular.radius));
              s+=g(210,num(circular.normal.x))+g(220,num(circular.normal.y))+g(230,num(circular.normal.z));
              if(circular.type==='ARC')s+=g(100,'AcDbArc')+g(50,num(this._normalizeDeg(circular.start*180/Math.PI)))+g(51,num(this._normalizeDeg(circular.end*180/Math.PI)));
              return s;
            }
            return this._entityHead('ELLIPSE',layerName,'AcDbEllipse')+pt(e.center.x,e.center.y,e.center.z||0)+g(11,num(e.major.x))+g(21,num(e.major.y))+g(31,num(e.major.z||0))+g(210,num((e.normal||{x:0}).x))+g(220,num((e.normal||{y:0}).y))+g(230,num((e.normal||{z:1}).z))+g(40,num(e.ratio))+g(41,num(e.start??0))+g(42,num(e.end??2*Math.PI));
          }
        }
        let s=this._entityHead('SPLINE',layerName,'AcDbSpline');
        if(g_.normal)s+=g(210,num(g_.normal.x))+g(220,num(g_.normal.y))+g(230,num(g_.normal.z));
        s+=g(70,g_.flags||0)+g(71,g_.degree)+g(72,g_.knots.length)+g(73,g_.controlPoints.length)+g(74,(g_.fitPoints||[]).length);
        for(const [key,code] of [['startTangent',12],['endTangent',13]]) if(g_[key])s+=g(code,num(g_[key].x))+g(code+10,num(g_[key].y))+g(code+20,num(g_[key].z||0));
        for(const k of g_.knots)s+=g(40,num(k));for(const w of g_.weights||[])s+=g(41,num(w));
        for(const p of g_.controlPoints)s+=pt(p.x,p.y,p.z||0);
        for(const p of g_.fitPoints||[])s+=g(11,num(p.x))+g(21,num(p.y))+g(31,num(p.z||0));
        return s;
      }
      case 'point':
        return this._entityHead('POINT', layerName, 'AcDbPoint') + pt(g_.x, g_.y, g_.z || 0);

      case 'line':
        return this._entityHead('LINE', layerName, 'AcDbLine')
          + pt(g_.x1, g_.y1, g_.z1 || 0)
          + g(11, num(g_.x2)) + g(21, num(g_.y2)) + g(31, num(g_.z2 || 0));

      case 'polyline':
        return this._lwpolyline(feature.geometry.points, false, layerName);

      case 'polygon':
        if (feature.properties && ['SOLID', '3DFACE'].includes(feature.properties.dxfFaceType)
            && [3, 4].includes(g_.points.length)) return this._face(feature, layerName);
        return this._lwpolyline(feature.geometry.points, true, layerName);

      case 'rectangle':
        return this._lwpolyline(feature.getPoints(), true, layerName);

      case 'circle':
        return this._entityHead('CIRCLE', layerName, 'AcDbCircle')
          + pt(g_.cx, g_.cy, g_.cz || 0) + g(40, num(g_.radius));

      case 'arc': {
        const start = this._normalizeDeg(g_.startAngle * 180 / Math.PI);
        const end = this._normalizeDeg(g_.endAngle * 180 / Math.PI);
        return this._entityHead('ARC', layerName, 'AcDbCircle')
          + pt(g_.cx, g_.cy, g_.cz || 0) + g(40, num(g_.radius))
          + g(100, 'AcDbArc') + g(50, num(start)) + g(51, num(end));
      }

      case 'text': {
        const text = g_.text || (feature.properties && feature.properties.text) || '';
        if (!text) return '';
        const size = (feature.style && feature.style.fontSize) || 2.5;
        const rot = (feature.style && feature.style.rotation != null) ? feature.style.rotation : ((g_.rotation != null) ? g_.rotation : ((feature.properties && feature.properties.rotation) || 0));
        if ((feature.properties && feature.properties.dxfMtext) || /[\r\n]/.test(text)) {
          const meta = feature.properties && feature.properties.dxfMtext || {};
          const style = feature.style || {};
          const anchors = ['tl', 'tc', 'tr', 'ml', 'mc', 'mr', 'bl', 'bc', 'br'];
          const attachment = anchors.indexOf(style.anchor) + 1 || meta.attachment || 1;
          let raw = text === meta.plainText ? meta.rawText : String(text).replace(/\\/g, '\\\\').replace(/([{}])/g, '\\$1').replace(/\r?\n/g, '\\P');
          let s = this._entityHead('MTEXT', layerName, 'AcDbMText') + pt(g_.x, g_.y, g_.z || 0);
          s += g(40, num(size)) + g(41, num(meta.width || 0)) + g(71, attachment) + g(72, meta.direction || 1);
          while (raw.length >= 250) { s += g(3, raw.slice(0, 250)); raw = raw.slice(250); }
          s += g(1, raw) + g(7, 'Standard') + g(50, num(rot * Math.PI / 180));
          s += g(73, meta.spacingStyle || 1) + g(44, num(style.lineSpacing || 1));
          return s;
        }
        const anchor=feature.style?.anchor||'bl';
        const horizontal={l:0,c:1,r:2}[anchor[1]]||0,vertical={b:0,m:2,t:3}[anchor[0]]||0;
        return this._entityHead('TEXT', layerName, 'AcDbText')
          + pt(g_.x, g_.y, g_.z || 0)
          + g(40, num(size))
          + g(1, this._escapeText(text))
          + g(50, num(rot))         // dönüş açısı
          + g(41, '1.0')            // genişlik oranı
          + g(51, '0.0')            // eğiklik
          + g(7, 'Standard')
          + g(71, 0)
          + g(72, horizontal)
          + g(11, num(g_.x)) + g(21, num(g_.y)) + g(31, num(g_.z || 0))
          + g(100, 'AcDbText')
          + g(73, vertical);
      }

      default:
        return '';
    }
  },

  _face(feature, layerName) {
    const type = feature.properties.dxfFaceType;
    const points = feature.geometry.points;
    const q = points.length === 3 ? [...points, points[2]]
      : (type === 'SOLID' ? [points[0], points[1], points[3], points[2]] : points);
    let s = this._entityHead(type, layerName, type === 'SOLID' ? 'AcDbTrace' : 'AcDbFace');
    q.forEach((p, i) => { s += g(10 + i, num(p.x)) + g(20 + i, num(p.y)) + g(30 + i, num(p.z || 0)); });
    if (type === '3DFACE') s += g(70, feature.properties.dxfInvisibleEdges || 0);
    return s;
  },

  _ocsPolyline(e,layerName) {
    const points=e.points,elevation=points[0].z||0,flags=((e.flags||0)&128)|(e.closed?1:0),normal=HaritaCAD.Spline.ocsFrame(e.normal).z;
    const extrusion=g(210,num(normal.x))+g(220,num(normal.y))+g(230,num(normal.z));
    if(e.kind!=='POLYLINE') {
      let s=this._entityHead('LWPOLYLINE',layerName,'AcDbPolyline')+g(90,points.length)+g(70,flags)+g(38,num(elevation))+extrusion;
      for(const p of points)s+=g(10,num(p.x))+g(20,num(p.y))+(p.bulge?g(42,num(p.bulge)):'');
      return s;
    }
    const owner=this._nextHandle();
    let s=g(0,'POLYLINE')+g(5,owner)+g(330,'1F')+g(100,'AcDbEntity')+g(8,layerName)+g(100,'AcDb2dPolyline')+g(66,1)+pt(0,0,elevation)+g(70,flags)+extrusion;
    for(const p of points)s+=g(0,'VERTEX')+g(5,this._nextHandle())+g(330,owner)+g(100,'AcDbEntity')+g(8,layerName)+g(100,'AcDbVertex')+g(100,'AcDb2dVertex')+pt(p.x,p.y,0)+g(70,0)+(p.bulge?g(42,num(p.bulge)):'');
    return s+g(0,'SEQEND')+g(5,this._nextHandle())+g(330,owner)+g(100,'AcDbEntity')+g(8,layerName);
  },

  _lwpolyline(points, closed, layerName) {
    if (!points || points.length < 2) return '';
    const elevation = points[0].z || 0;
    if (points.some(p => (p.z || 0) !== elevation)) {
      if (points.some(p => p.bulge)) {
        throw new Error('Farklı kotlu yaylı çoklu doğru DXF olarak kayıpsız yazılamıyor.');
      }
      return this._polyline3d(points, closed, layerName);
    }
    let s = this._entityHead('LWPOLYLINE', layerName, 'AcDbPolyline');
    s += g(90, points.length) + g(70, closed ? 1 : 0);
    if (elevation) s += g(38, num(elevation));
    for (const p of points) {
      s += g(10, num(p.x)) + g(20, num(p.y));
      if (p.bulge) s += g(42, num(p.bulge));
    }
    return s;
  },

  _polyline3d(points, closed, layerName) {
    const owner = this._nextHandle();
    let s = g(0, 'POLYLINE') + g(5, owner) + g(330, '1F');
    s += g(100, 'AcDbEntity') + g(8, layerName) + g(100, 'AcDb3dPolyline');
    s += g(66, 1) + pt(0, 0, 0) + g(70, 8 | (closed ? 1 : 0));
    for (const p of points) {
      s += g(0, 'VERTEX') + g(5, this._nextHandle()) + g(330, owner);
      s += g(100, 'AcDbEntity') + g(8, layerName) + g(100, 'AcDbVertex');
      s += g(100, 'AcDb3dPolylineVertex') + pt(p.x, p.y, p.z || 0) + g(70, 32);
    }
    return s + g(0, 'SEQEND') + g(5, this._nextHandle()) + g(330, owner)
      + g(100, 'AcDbEntity') + g(8, layerName);
  },

  _normalizeDeg(deg) {
    let d = deg % 360;
    if (d < 0) d += 360;
    return d;
  },

  // DXF tek satır TEXT taşır; satır sonları ve ^ kaçışları temizlenir
  _escapeText(text) {
    return String(text).replace(/\r?\n/g, ' ').replace(/\^/g, '');
  },

  // Katman adında DXF'in kabul etmediği karakterler var
  _layerName(name) {
    const clean = String(name || '0').replace(/[<>/\\":;?*|=`,]/g, '_').trim();
    return clean.length > 0 ? clean.slice(0, 255) : '0';
  },

  /**
   * DXF 370 yalnız AutoCAD'in standart çizgi kalınlıklarını kabul eder (1/100 mm). Başka bir değer
   * (ör. 1,60 mm → 160) AutoCAD'de "Bad lineweight value" ile tüm çizimin atılmasına, DWG dönüşümünün
   * başarısız olmasına yol açar. Kalınlık en yakın standart değere oturtulur.
   */
  LINEWEIGHTS: [0, 5, 9, 13, 15, 18, 20, 25, 30, 35, 40, 50, 53, 60, 70, 80, 90, 100, 106, 120, 140, 158, 200, 211],
  _lineweight(mm, katman = false) {
    const v = Number(mm) * 100;
    if (!Number.isFinite(v) || v < 0) return katman ? 25 : -3;
    return this.LINEWEIGHTS.reduce((a, b) => (Math.abs(b - v) < Math.abs(a - v) ? b : a));
  },

  _hexToRgb(hex) {
    if (!hex || typeof hex !== 'string') return null;
    const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
    if (!m) return null;
    const v = parseInt(m[1], 16);
    return { r: (v >> 16) & 255, g: (v >> 8) & 255, b: v & 255 };
  },

  /* Hex → ACI: eskiden yalnız 38 renklik bir alt kümeye bakılıyordu, bu yüzden
     DWG/DXF'ten okunan bir tabaka rengi geri yazılırken en yakın "kaba" renge
     kayıyordu. Artık 255 rengin tamamı taranıyor; dosyadan gelen bir renk
     kendi indeksine BİREBİR geri dönüyor. */
  _colorToAci(hexColor) {
    return HaritaCAD.hexToAci(hexColor);
  }
};

})();

// ============================================================
//  NETCAD ASCII NOKTA DOSYASI (serbest formatlı koordinat listesi)
//  Netcad tarafında: Nokta > Nokta Oku > Serbest Formatlı
//  Sütun düzeni Netcad geleneğidir: Nokta No, Y (sağa), X (yukarı), Z, Kod
//  HaritaCAD içinde x = sağa (easting), y = yukarı (northing) tutulur.
// ============================================================
HaritaCAD.NetcadPoints = {
  /**
   * NOKTA DOSYASI OKUMA  (.ncn / .txt / .asc / .csv)
   *
   * Yaygın biçim: `NoktaNo <ayraç> Y <ayraç> X <ayraç> Z [<ayraç> Kod]`
   * Ayraç virgül, noktalı virgül, sekme ya da boşluk olabilir.
   *
   * SÜTUN SIRASI OTOMATİK TANINIR: Netcad "Y (sağa), X (yukarı)" sırasıyla
   * yazar; birçok CSV ise tersini yapar. Türkiye TM/UTM'de yukarı değer
   * (kuzey) 4.000.000'un üzerindedir, sağa değer 1.000.000'un altında —
   * bu farktan hangi sütunun hangisi olduğu kesin anlaşılır. Varsayıma
   * dayanmak noktaları denizin ortasına atıyordu.
   */
  import(text, options = {}) {
    const features = [];
    const satirlar = String(text || '').split(/\r?\n/);
    let sira = 0;
    for (const ham of satirlar) {
      const st = ham.trim();
      if (!st || /^[#;*]/.test(st)) continue;                 // yorum satırı
      // Netcad'in kendi NCN satırı: `Ad Y X Z kod "" "" ""` — sütun sırası
      // KESİN (Y sağa, X yukarı). Büyüklüğe göre tahmin burada yapılmaz: yerel
      // koordinatlı noktalarda (Y=5.19 X=0) Y ile X yer değiştiriyordu.
      const ncn = /^(\S+)\s+(-?[\d.]+(?:E[+-]?\d+)?)\s+(-?[\d.]+(?:E[+-]?\d+)?)\s+(-?[\d.]+(?:E[+-]?\d+)?)\s+(-?\d+)\s+"[^"]*"\s+"[^"]*"\s+"[^"]*"$/i.exec(st);
      if (ncn) {
        const x = Number(ncn[2]), y = Number(ncn[3]);
        let z = Number(ncn[4]);
        if (!isFinite(x) || !isFinite(y)) continue;
        if (!isFinite(z) || Math.abs(z) > 1e7) z = 0;          // bozuk kot (ör. 3.07E+0032)
        sira++;
        const props = { layer: 'NOKTA', source: 'Nokta Dosyası', name: ncn[1], z: z };
        if (ncn[5] !== '0') props.code = ncn[5];
        features.push({ type: 'point', layer: 'NOKTA', geometry: { x: x, y: y, z: z }, properties: props });
        continue;
      }
      const par = st.split(/[;,\t]+|\s{1,}/).filter(x => x !== '');
      if (par.length < 3) continue;
      const sayi = par.map(x => Number(String(x).replace(',', '.')));
      // Ad: ilk sütun sayı değilse nokta numarasıdır
      let ad = null, bas = 0;
      if (options.order === 'YX') { ad = par[0]; bas = 1; } // NCN: Ad Y X [Z] [Kod], numeric names included
      else if (!isFinite(sayi[0])) { ad = par[0]; bas = 1; }
      else if (par.length >= 4) { ad = par[0]; bas = 1; }      // No Y X Z
      const a = sayi[bas], b = sayi[bas + 1];
      if (!isFinite(a) || !isFinite(b)) continue;
      const z = isFinite(sayi[bas + 2]) ? sayi[bas + 2] : 0;
      // Kuzey (yukarı) değeri büyük olandır
      const kuzeyIlk = options.order !== 'YX' && Math.abs(a) > Math.abs(b);
      const x = kuzeyIlk ? b : a;          // sağa  (easting)
      const y = kuzeyIlk ? a : b;          // yukarı (northing)
      sira++;
      features.push({
        type: 'point', layer: 'NOKTA',
        geometry: { x: x, y: y, z: z },
        properties: { layer: 'NOKTA', source: 'Nokta Dosyası',
                      name: ad || String(sira), z: z, ...(options.order === 'YX' && par[bas + 3] && !par[bas + 3].startsWith('"') ? { code: par[bas + 3] } : {}) }
      });
    }
    return { features, layers: [{ name: 'NOKTA', color: '#e040fb' }] };
  },

  /**
   * NETCAD NOKTA DOSYASI (.NCN) YAZMA.
   *
   * Biçim, Netcad'in kendi yazdığı dosyalardan çıkarıldı (masaüstündeki
   * 25 .NCN, 14.09.2026 — hepsi aynı):
   *
   *     1 457690.029 4555018.564 0.000 0 "" "" ""␍␊
   *     D1 463197.064 4522260.957 0.000 0 "" "" ""␍␊
   *
   *   Ad · Y (sağa) · X (yukarı) · Z · kod (tamsayı, hep 0) · üç boş "" alanı.
   *   Tek boşlukla ayrılır, 3 ondalık, her satır (sonuncusu dahil) CRLF,
   *   ANSI (CP1254). Ad boşluk içeremez.
   *
   * Yalnız NOKTA objeleri yazılır (çizgi köşeleri değil). Seçili nokta varsa
   * yalnız onlar, yoksa açık tabakalardaki bütün noktalar.
   * @returns {{ text: string, count: number, secili: boolean }}
   */
  write(project, options = {}) {
    const lines = [];
    const f3 = (v) => { const n = Number(v); return (isFinite(n) ? n : 0).toFixed(3); };
    const noktalar = [];
    for (const layer of project.layers) {
      for (const f of layer.features) {
        if (f.type === 'point') noktalar.push({ f, layer });
      }
    }
    const seciliVar = options.seciliyse !== false && noktalar.some(x => x.f.selected);
    let seq = 1;
    for (const { f, layer } of noktalar) {
      if (seciliVar ? !f.selected : !layer.visible) continue;
      const g = f.geometry || {}, p = f.properties || {};
      const z = g.z != null ? g.z : p.z;
      const kod = /^-?\d+$/.test(String(p.code != null ? p.code : (p.kod != null ? p.kod : '')).trim())
        ? parseInt(p.code != null ? p.code : p.kod, 10) : 0;
      lines.push(`${this._nameFor(f, seq)} ${f3(g.x)} ${f3(g.y)} ${f3(z)} ${kod} "" "" ""`);
      seq++;
    }
    return { text: lines.map(s => s + '\r\n').join(''), count: lines.length, secili: seciliVar };
  },

  // Nokta ve yazı objeleri tekil koordinat verir; çizgisel objelerin köşeleri alınır
  _pointsOf(feature) {
    switch (feature.type) {
      case 'point':
      case 'text':
        return [{ x: feature.geometry.x, y: feature.geometry.y, z: feature.properties && feature.properties.z }];
      case 'line':
      case 'polyline':
      case 'polygon':
      case 'rectangle':
        return feature.getPoints();
      case 'circle':
      case 'arc':
        return [{ x: feature.geometry.cx, y: feature.geometry.cy }];
      default:
        return [];
    }
  },

  _nameFor(feature, seq) {
    const p = feature.properties || {};
    const raw = p.name || feature.name || p.no || p.text || (feature.geometry && feature.geometry.text) || String(seq);
    // Netcad nokta adında boşluk ve tırnak olmamalı (alanlar boşlukla ayrılır)
    return String(raw).trim().replace(/[\s"]+/g, '_').slice(0, 32) || String(seq);
  }
};

// ============================================================
//  GEOJSON I/O
// ============================================================
HaritaCAD.GeoJSON = {
  // GeoJSON → HaritaCAD Features
  import(geojsonStr, srcCrs = null, targetCrs = null) {
    const geojson = typeof geojsonStr === 'string' ? JSON.parse(geojsonStr) : geojsonStr;
    const features = [];

    const transformPt = (x, y) => {
      if (srcCrs && targetCrs && srcCrs !== targetCrs && typeof proj4 !== 'undefined') {
        try {
          const pt = proj4(srcCrs, targetCrs, [x, y]);
          return { x: pt[0], y: pt[1] };
        } catch (e) {
          console.warn('[GeoJSON Import] Reprojection error:', e);
        }
      }
      return { x, y };
    };

    const processFeature = (geoFeature) => {
      const geom = geoFeature.geometry;
      if (!geom) return;
      const props = geoFeature.properties || {};

      switch (geom.type) {
        case 'Point': {
          const [rawX, rawY] = geom.coordinates;
          const { x, y } = transformPt(rawX, rawY);
          features.push(new HaritaCAD.Feature('point', { x, y }, props));
          break;
        }
        case 'LineString': {
          const points = geom.coordinates.map(([rawX, rawY]) => transformPt(rawX, rawY));
          if (points.length === 2) {
            features.push(new HaritaCAD.Feature('line', {
              x1: points[0].x, y1: points[0].y,
              x2: points[1].x, y2: points[1].y
            }, props));
          } else if (points.length > 2) {
            features.push(new HaritaCAD.Feature('polyline', { points }, props));
          }
          break;
        }
        case 'Polygon': {
          const coords = geom.coordinates[0];
          if (coords) {
            const points = coords.slice(0, -1).map(([rawX, rawY]) => transformPt(rawX, rawY));
            if (points.length >= 3) {
              features.push(new HaritaCAD.Feature('polygon', { points }, props));
            }
          }
          break;
        }
        case 'MultiPoint': {
          for (const [rawX, rawY] of geom.coordinates) {
            const { x, y } = transformPt(rawX, rawY);
            features.push(new HaritaCAD.Feature('point', { x, y }, props));
          }
          break;
        }
        case 'MultiLineString': {
          for (const line of geom.coordinates) {
            const points = line.map(([rawX, rawY]) => transformPt(rawX, rawY));
            if (points.length === 2) {
              features.push(new HaritaCAD.Feature('line', {
                x1: points[0].x, y1: points[0].y,
                x2: points[1].x, y2: points[1].y
              }, props));
            } else if (points.length > 2) {
              features.push(new HaritaCAD.Feature('polyline', { points }, props));
            }
          }
          break;
        }
        case 'MultiPolygon': {
          for (const poly of geom.coordinates) {
            const coords = poly[0];
            if (coords) {
              const points = coords.slice(0, -1).map(([rawX, rawY]) => transformPt(rawX, rawY));
              if (points.length >= 3) {
                features.push(new HaritaCAD.Feature('polygon', { points }, props));
              }
            }
          }
          break;
        }
      }
    };

    if (geojson.type === 'FeatureCollection') {
      for (const f of geojson.features) processFeature(f);
    } else if (geojson.type === 'Feature') {
      processFeature(geojson);
    }

    return features;
  },

  // HaritaCAD Project → GeoJSON
  export(project) {
    const features = [];

    for (const layer of project.layers) {
      for (const feature of layer.features) {
        const geoFeature = this._toGeoFeature(feature, layer.name);
        if (geoFeature) features.push(geoFeature);
      }
    }

    return JSON.stringify({
      type: 'FeatureCollection',
      features
    }, null, 2);
  },

  _toGeoFeature(feature, layerName) {
    const g = feature.geometry;
    const props = { ...feature.properties, layer: layerName };
    let geometry;

    switch (feature.type) {
      case 'point':
        geometry = { type: 'Point', coordinates: [g.x, g.y] };
        break;
      case 'line':
        geometry = { type: 'LineString', coordinates: [[g.x1, g.y1], [g.x2, g.y2]] };
        break;
      case 'polyline':
        geometry = { type: 'LineString', coordinates: g.points.map(p => [p.x, p.y]) };
        break;
      case 'polygon': {
        const coords = g.points.map(p => [p.x, p.y]);
        coords.push(coords[0]); // Close ring
        geometry = { type: 'Polygon', coordinates: [coords] };
        break;
      }
      case 'circle': {
        // Daireyi 64-gon olarak yaklaşık
        const coords = [];
        for (let i = 0; i <= 64; i++) {
          const angle = (i / 64) * 2 * Math.PI;
          coords.push([
            g.cx + g.radius * Math.cos(angle),
            g.cy + g.radius * Math.sin(angle)
          ]);
        }
        geometry = { type: 'Polygon', coordinates: [coords] };
        props._type = 'circle';
        props._radius = g.radius;
        break;
      }
      case 'rectangle': {
        const pts = feature.getPoints();
        const coords = pts.map(p => [p.x, p.y]);
        coords.push(coords[0]);
        geometry = { type: 'Polygon', coordinates: [coords] };
        props._type = 'rectangle';
        break;
      }
      default:
        return null;
    }

    return { type: 'Feature', geometry, properties: props };
  }
};

// ============================================================
//  PNG EXPORT
// ============================================================
HaritaCAD.ImageExport = {
  async exportPNG(app, filePath) {
    const canvas = app.viewport.canvas;

    // Canvas'ın mevcut durumunu PNG blob olarak al
    return new Promise((resolve) => {
      canvas.toBlob(async (blob) => {
        const buffer = await blob.arrayBuffer();
        const result = await window.electronAPI.saveBinary(filePath, new Uint8Array(buffer));
        resolve(result);
      }, 'image/png');
    });
  }
};

// ============================================================
//  PROJE I/O
// ============================================================
HaritaCAD.ProjectIO = {
  hasNativeData(p) {
    return !!(p&&(/\.hcad$/i.test(p.filePath||'')||this.hesapVar(p)));
  },

  /**
   * NCZ/DXF'e girmeyen GERÇEK veri var mı (SYM, yol, içmesuyu, atıksu, CBS)? Modüller açılınca `P.icmesuyu = {}`,
   * `P.cbs = {katmanlar:{}}` gibi BOŞ kaplar kuruyor; bunlar veri sayılmaz. Sayılınca Farklı Kaydet sekme adını
   * değiştirmiyor, Kaydet NCZ yerine HCAD soruyordu (23.11.2026). Sayı / yazı / true içeren her kap veri sayılır.
   */
  hesapVar(p) {
    const dolu=(v)=>{
      if(v==null||v===false||v==='')return false;
      if(Array.isArray(v))return v.some(dolu);
      if(typeof v==='object')return Object.values(v).some(dolu);
      return true;
    };
    return !!(p&&(p.arazi?.sym||dolu(p.yol)||dolu(p.icmesuyu)||dolu(p.atiksu)||dolu(p.cbsLocal)||dolu(p.cbs)));
  },

  async save(app, filePath, options={}) {
    const project=options.project||app.project,api=window.electronAPI;
    try{
      // The active document owns its path; a global Electron path can belong to another tab.
      if(!filePath&&!options.saveAs&&/\.hcad$/i.test(project.filePath||''))filePath=project.filePath;
      if(!filePath){
        const ad=project.filePath||String(project.name||'Proje').replace(/\.[^.]+$/,'')+'.hcad';
        if(api?.showSaveDialog){
          const result=await api.showSaveDialog({title:'HaritaCAD Projesini Kaydet — çizim, SYM ve hesaplar',filters:[{name:'HaritaCAD Projesi (*.hcad)',extensions:['hcad']}],defaultPath:ad});
          if(!result||result.canceled||!result.filePath)return false;
          filePath=result.filePath;
        }else filePath=ad;
      }
      if(!/\.[^\\/.]+$/.test(filePath))filePath+='.hcad';
      if(!/\.hcad$/i.test(filePath))throw new Error('Tam proje kaydı için .hcad uzantısını kullanın; NCZ/DXF çizim dosyasının üstüne yazılmadı.');
      if(project.nczKaynakYol&&!project.nczArsiv){
        if(!api?.readNczSource)throw Error('NCZ kaynak arşivi için uygulamayı BASLAT ile yeniden açın.');
        const source=await api.readNczSource(project.nczKaynakYol);
        if(!source?.success)throw Error('NCZ kaynak arşivi alınamadı: '+(source?.error||'bilinmeyen hata'));
        project.nczArsiv={base64:source.base64,kimlik:project.nczKaynakKimlik};
      }
      const snapshot=JSON.stringify(project.toJSON());
      if(api?.saveFile){
        const result=await api.saveFile(filePath,snapshot);
        if(!result?.success)throw new Error(result?.error||'Dosya yazılamadı');
      }else{
        const a=document.createElement('a'),url=URL.createObjectURL(new Blob([snapshot],{type:'application/json'}));
        a.href=url;a.download=filePath.split(/[\\/]/).pop();a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
      }
      const degismedi=JSON.stringify(project.toJSON())===snapshot;
      project.filePath=filePath;project.acikYol=filePath;project.acikTur='hcad';
      project.name=filePath.split(/[\\/]/).pop().replace(/\.hcad$/i,'');
      project.modified=!degismedi;
      if(app.project===project&&api?.setProjectPath)await api.setProjectPath(filePath);
      app.projeler?.tazele();
      app.setCommandOutput('HCAD projesi kaydedildi: '+filePath+(degismedi?' — çizim, SYM ve hesaplar birlikte':' — kayıt sırasında yapılan yeni değişiklikler henüz kaydedilmedi'));
      return true;
    }catch(err){app.setCommandOutput('Proje kaydetme hatası: '+err.message);return false;}
  },

  async open(app, filePath, content) {
    try {
      const json = JSON.parse(String(content).replace(/^\uFEFF/,''));
      const project = HaritaCAD.Project.fromJSON(json);
      project.filePath = filePath;
      project.acikYol=filePath;project.acikTur='hcad';
      project.name=String(filePath).split(/[\\/]/).pop().replace(/\.hcad$/i,'');
      if (app.projeler) app.projeler.projeKoy(project);   // dolu proje açıksa yeni sekmede
      else { app.project = project; app.ui?.gorunumKutulariniTazele?.(); }
      app.ui.refreshLayerList();
      app.ui.updateCRS();

      // Tüm verilere sığdır
      const bounds = project.getBounds();
      if (bounds) app.viewport.fitToBounds(bounds);

      app.requestRender();
      if(window.electronAPI?.setProjectPath)await window.electronAPI.setProjectPath(filePath);
      app.setCommandOutput('HCAD projesi açıldı: ' + filePath+(project.arazi?.sym?' · SYM hazır':'')+(project.icmesuyu?' · içmesuyu hesapları hazır':''));
      return true;
    } catch (err) {
      app.setCommandOutput('Proje açma hatası: ' + err.message);
      return false;
    }
  }
};

console.log('[HaritaCAD] io.js yüklendi');

// ============================================================
//  KML / KMZ  (Google Earth)
//
//  İdarede en çok alışverişi yapılan formatlardan biri: memba/içmesuyu
//  dosyaları, orman izin sınırları ve CBS aktarımları KML olarak dolaşıyor.
//
//  KML DAİMA WGS84 coğrafi koordinattır (boylam,enlem[,yükseklik]).
//  Çizim ise TM/UTM metrik koordinattadır; bu yüzden okurken projeksiyona,
//  yazarken WGS84'e çevrilir. Dönüşüm proj4 ile yapılır (js/gis.js'te
//  Türkiye tanımları yüklü). proj4 yoksa koordinatlar olduğu gibi bırakılır
//  ve kullanıcı uyarılır — sessizce yanlış yere çizmektense.
// ============================================================
HaritaCAD.KML = {
  /**
   * Çizimin koordinat sistemi (EPSG kodu).
   *
   * SIRA ÖNEMLİ: önce projenin AÇIKÇA belirttiği sistem, sonra ÇİZİMİN KENDİ
   * KOORDİNATLARINDAN çıkarım. Altlık haritanın "etkin CRS"i en sona bırakıldı,
   * çünkü o görünüm merkezine bakarak tahmin yapıyor: boş ya da henüz
   * ortalanmamış bir çizimde EPSG:4326 döndürüyor, kaynak = hedef olduğu için
   * dönüşüm atlanıyor ve KML'e METRE koordinatlar yazılıyordu — Google Earth
   * dosyayı okyanusa düşürüyordu. Dosyanın içeriği kullanıcının nereye
   * baktığına bağlı olmamalı.
   */
  _projeCrs(project, app) {
    const ACIK = { WGS84: 'EPSG:4326', ED50: 'EPSG:23036',
      ITRF96_30: 'EPSG:5254', ITRF96_33: 'EPSG:5255', ITRF96_36: 'EPSG:5256' };
    const cs = project && project.coordinateSystem;
    const explicit = project?.projectionCrs && project.projectionCrs !== 'auto' ? project.projectionCrs : cs;
    if (explicit && /^(EPSG|ESRI|HARITACAD):/.test(explicit)) {
      if (HaritaCAD.CRS) HaritaCAD.CRS.ensure(explicit);
      return explicit;
    }
    if (cs && ACIK[cs]) return ACIK[cs];

    const veri = this._veriCrs(project);
    if (veri) return veri;

    const bm = app && app.basemapManager;
    if (bm && typeof bm.getEffectiveCrs === 'function') {
      const c = bm.getEffectiveCrs();
      if (c && c !== 'auto') return c;
    }
    return cs === 'ED50' ? 'EPSG:23036' : 'EPSG:5255';
  },

  /** Çizimdeki nesnelerin ortalama konumundan CRS çıkarımı (veri yoksa null). */
  _veriCrs(project) {
    if (!project || !project.layers) return null;
    let nx = Infinity, ny = Infinity, xx = -Infinity, xy = -Infinity, sayi = 0;
    for (const l of project.layers) {
      for (const f of (l.features || [])) {
        let b = null;
        try { b = f.getBounds && f.getBounds(); } catch (e) { b = null; }
        if (!b || !isFinite(b.minX) || !isFinite(b.minY)) continue;
        if (b.minX < nx) nx = b.minX;
        if (b.maxX > xx) xx = b.maxX;
        if (b.minY < ny) ny = b.minY;
        if (b.maxY > xy) xy = b.maxY;
        sayi++;
      }
    }
    if (!sayi) return null;
    const cx = (nx + xx) / 2, cy = (ny + xy) / 2;
    if (cx > 1000000 && cx < 6000000 && cy > 3000000 && cy < 7000000) return 'EPSG:3857';
    if (Math.abs(cx) <= 180 && Math.abs(cy) <= 90) return 'EPSG:4326';
    if (cy > 3800000 && cy < 4800000) {                 // Türkiye ITRF96 3° dilimleri
      if (cx >= 100000 && cx < 380000) return 'EPSG:5254';
      if (cx >= 380000 && cx < 580000) return 'EPSG:5255';
      if (cx >= 580000 && cx < 730000) return 'EPSG:5256';
      if (cx >= 730000 && cx < 880000) return 'EPSG:5257';
      if (cx >= 880000) return 'EPSG:5258';
    }
    return null;
  },

  _cevir(kaynak, hedef, x, y) {
    if (typeof proj4 === 'undefined' || kaynak === hedef) return [x, y];
    try { return proj4(kaynak, hedef, [x, y]); } catch (e) { return [x, y]; }
  },

  // ---------- İÇE AKTARMA ----------
  /** KML metnini HaritaCAD objelerine çevirir. */
  import(kmlText, project, app) {
    const crs = this._projeCrs(project, app);
    const features = [];
    // <Placemark> blokları — düzenli ifade yeterli: KML basit ve düz yapıda,
    // DOMParser tarayıcıya bağımlı olurdu (ana süreçte de kullanılabilsin).
    const yerler = kmlText.match(/<Placemark[\s\S]*?<\/Placemark>/gi) || [];
    for (const yer of yerler) {
      const ad = (yer.match(/<name>([\s\S]*?)<\/name>/i) || [, ''])[1]
        .replace(/<!\[CDATA\[|\]\]>/g, '').trim();

      const oku = (etiket) => {
        const m = yer.match(new RegExp('<' + etiket + '[\\s\\S]*?<coordinates>([\\s\\S]*?)<\\/coordinates>', 'i'));
        if (!m) return null;
        const pts = [];
        for (const par of m[1].trim().split(/\s+/)) {
          const [lon, lat, z] = par.split(',').map(Number);
          if (!isFinite(lon) || !isFinite(lat)) continue;
          const [x, y] = this._cevir('EPSG:4326', crs, lon, lat);
          pts.push({ x: x, y: y, z: isFinite(z) ? z : 0 });
        }
        return pts.length ? pts : null;
      };

      const props = { layer: 'KML', source: 'Google Earth KML', name: ad || undefined };

      const nokta = oku('Point');
      if (nokta) { features.push({ type: 'point', layer: 'KML', geometry: nokta[0], properties: props }); continue; }

      const cizgi = oku('LineString');
      if (cizgi && cizgi.length >= 2) {
        features.push({ type: 'polyline', layer: 'KML', points: cizgi, geometry: { points: cizgi }, properties: props });
        continue;
      }

      const alan = oku('Polygon');
      if (alan && alan.length >= 3) {
        // KML çokgeni ilk noktayı sonda tekrarlar
        const ilk = alan[0], son = alan[alan.length - 1];
        const halka = (Math.abs(ilk.x - son.x) < 1e-9 && Math.abs(ilk.y - son.y) < 1e-9) ? alan.slice(0, -1) : alan;
        features.push({ type: 'polygon', layer: 'KML', points: halka, geometry: { points: halka }, properties: props });
      }
    }
    return { features, layers: [{ name: 'KML', color: '#00e5ff' }] };
  },

  // ---------- DIŞA AKTARMA ----------
  /** Projeyi KML metnine çevirir. */
  export(project, app) {
    const crs = this._projeCrs(project, app);
    const kac = (s) => String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const koor = (pts) => pts.map(p => {
      const [lon, lat] = this._cevir(crs, 'EPSG:4326', p.x, p.y);
      return lon.toFixed(9) + ',' + lat.toFixed(9) + ',' + (p.z || 0);
    }).join(' ');

    const govde = [];
    for (const l of project.layers) {
      if (!l.features || !l.features.length) continue;
      govde.push('  <Folder><name>' + kac(l.name) + '</name>');
      for (const f of l.features) {
        const g = f.geometry || {};
        const ad = kac((f.properties && (f.properties.name || f.properties.text)) || f.type);
        let geo = null;
        if (f.type === 'point') geo = '<Point><coordinates>' + koor([g]) + '</coordinates></Point>';
        else if (f.type === 'text') geo = '<Point><coordinates>' + koor([g]) + '</coordinates></Point>';
        else if (f.type === 'line') geo = '<LineString><coordinates>'
          + koor([{ x: g.x1, y: g.y1, z: g.z1 }, { x: g.x2, y: g.y2, z: g.z2 }]) + '</coordinates></LineString>';
        else if (f.type === 'polyline') geo = '<LineString><coordinates>' + koor(g.points || []) + '</coordinates></LineString>';
        else if (f.type === 'polygon') {
          const p = (g.points || []).slice();
          if (p.length >= 3) { p.push(p[0]); geo = '<Polygon><outerBoundaryIs><LinearRing><coordinates>'
            + koor(p) + '</coordinates></LinearRing></outerBoundaryIs></Polygon>'; }
        }
        if (!geo) continue;
        govde.push('    <Placemark><name>' + ad + '</name>' + geo + '</Placemark>');
      }
      govde.push('  </Folder>');
    }

    return '<?xml version="1.0" encoding="UTF-8"?>\n'
      + '<kml xmlns="http://www.opengis.net/kml/2.2">\n<Document>\n'
      + '  <name>' + kac(project.name || 'HaritaCAD') + '</name>\n'
      + govde.join('\n') + '\n</Document>\n</kml>\n';
  }
};
