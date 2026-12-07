(function (root) {
  'use strict';
  const cross = (a,b) => a.x*b.y-a.y*b.x;
  const sub = (a,b) => ({x:a.x-b.x,y:a.y-b.y});
  const tau=2*Math.PI,norm=a=>((a%tau)+tau)%tau;
  const lerp = (s,t) => t===0?{...s.a}:t===1?{...s.b}:s.arc
    ? {x:s.arc.cx+s.arc.r*Math.cos(s.arc.start+s.arc.delta*t),y:s.arc.cy+s.arc.r*Math.sin(s.arc.start+s.arc.delta*t),z:s.a.z}
    : {x:s.a.x+(s.b.x-s.a.x)*t,y:s.a.y+(s.b.y-s.a.y)*t,z:s.a.z+(s.b.z-s.a.z)*t};
  function parameter(s,p,tol){
    if(!s.arc){const d=sub(s.b,s.a);return ((p.x-s.a.x)*d.x+(p.y-s.a.y)*d.y)/(s.length*s.length);}
    if(Math.hypot(p.x-s.a.x,p.y-s.a.y)<=tol)return 0;
    if(Math.hypot(p.x-s.b.x,p.y-s.b.y)<=tol)return 1;
    const a=s.arc;if(Math.abs(Math.hypot(p.x-a.cx,p.y-a.cy)-a.r)>tol)return NaN;
    return norm(Math.sign(a.delta)*(Math.atan2(p.y-a.cy,p.x-a.cx)-a.start))/Math.abs(a.delta);
  }
  function box(points) {
    const b={minX:Infinity,minY:Infinity,maxX:-Infinity,maxY:-Infinity};
    for(const p of points){b.minX=Math.min(b.minX,p.x);b.minY=Math.min(b.minY,p.y);b.maxX=Math.max(b.maxX,p.x);b.maxY=Math.max(b.maxY,p.y);}return b;
  }
  const overlaps = (a,b,t) => a.minX<=b.maxX+t&&b.minX<=a.maxX+t&&a.minY<=b.maxY+t&&b.minY<=a.maxY+t;
  function onEdge(p,a,b,tol) {
    const d=sub(b,a),q=sub(p,a),l=Math.hypot(d.x,d.y);
    return l>0&&Math.abs(cross(d,q))<=tol*l&&(q.x*d.x+q.y*d.y)>=-tol*l&&(q.x*d.x+q.y*d.y)<=l*l+tol*l;
  }
  function inside(p,edges,tol) {
    let yes=false;
    for(const edge of edges){
      const {a,b}=edge;
      if(edge.arc){
        const arc=edge.arc,t=parameter(edge,p,tol);
        if(Number.isFinite(t)&&t>=0&&t<=1)return 0;
        // Cardinal-angle cuts make every stored arc monotone in Y. This
        // half-open endpoint rule counts shared vertices exactly once.
        if((a.y>p.y)===(b.y>p.y))continue;
        const dy=p.y-arc.cy,h=Math.sqrt(Math.max(0,(arc.r-Math.abs(dy))*(arc.r+Math.abs(dy))));
        for(const x of [arc.cx-h,arc.cx+h]){
          const u=parameter(edge,{x,y:p.y},tol);
          if(u>=-tol/edge.length&&u<=1+tol/edge.length){if(p.x<x)yes=!yes;break;}
        }
      }else{
        if(onEdge(p,a,b,tol))return 0;
        if((a.y>p.y)!==(b.y>p.y)&&p.x<a.x+(b.x-a.x)*(p.y-a.y)/(b.y-a.y))yes=!yes;
      }
    }
    return yes?1:-1;
  }
  function area(edges) {
    const o=edges[0].a;let sum=0;
    for(const e of edges){
      sum+=cross(sub(e.a,o),sub(e.b,o));
      if(e.arc){const d=e.arc.delta,term=Math.abs(d)<.001?d*d*d/6*(1-d*d/20+d*d*d*d/840):d-Math.sin(d);sum+=e.arc.r*e.arc.r*term;}
    }
    return sum/2;
  }
  function find(entries,point,{tolerance=1e-7}={}) {
    const tol=tolerance;
    if(!(tol>0&&Number.isFinite(tol))||![point.x,point.y].every(Number.isFinite))throw Error('Alan Sor: geçersiz koordinat veya tolerans.');
    const segments=[],curves=[];
    function add(a,b,arc){
      if(![a.x,a.y,a.z,b.x,b.y,b.z].every(Number.isFinite))throw Error('Alan Sor: sınırda geçersiz koordinat var.');
      if(arc&&(![arc.cx,arc.cy,arc.r,arc.start,arc.delta].every(Number.isFinite)||arc.r<=0))throw Error('Alan Sor: geçersiz yay tanımı.');
      if(arc&&Math.abs(a.z-b.z)>tol)throw Error('Alan Sor: yay uçlarının kotları uyuşmuyor.');
      const length=arc?arc.r*Math.abs(arc.delta):Math.hypot(b.x-a.x,b.y-a.y);if(length<=tol)return;
      const s={a,b,arc,length,cuts:[0,1]};
      if(arc)for(const angle of [0,Math.PI/2,Math.PI,3*Math.PI/2]){
        const t=norm(Math.sign(arc.delta)*(angle-arc.start))/Math.abs(arc.delta);if(t>0&&t<1)s.cuts.push(t);
      }
      s.bounds=box(s.cuts.map(t=>lerp(s,t)));segments.push(s);
    }
    for(const entry of entries){
      const f=entry.feature||entry,l=entry.layer,g=f.geometry||{};
      if(f.visible===false||l&&l.visible===false)continue;
      let pts,closed=false;
      if(f.type==='line')pts=[{x:g.x1,y:g.y1,z:g.z1},{x:g.x2,y:g.y2,z:g.z2}];
      else if(f.type==='polyline'||f.type==='polygon'){pts=g.points||f.points||[];closed=f.type==='polygon';}
      else if(f.type==='rectangle'){pts=[{x:g.x,y:g.y},{x:g.x+g.width,y:g.y},{x:g.x+g.width,y:g.y+g.height},{x:g.x,y:g.y+g.height}].map(p=>({...p,z:g.z}));closed=true;}
      else if(f.type==='circle'||f.type==='arc'){
        const start=f.type==='circle'?0:g.startAngle,sign=g.counterClockwise===false?-1:1;
        const raw=f.type==='circle'?tau:g.endAngle-start,delta=Math.abs(raw)>=tau-1e-12?sign*tau:sign*norm(sign*raw);
        const at=t=>({x:g.cx+g.radius*Math.cos(start+delta*t),y:g.cy+g.radius*Math.sin(start+delta*t),z:g.cz??0});
        add(at(0),at(1),{cx:g.cx,cy:g.cy,r:g.radius,start,delta});continue;
      }
      else if(f.type==='spline'){if(!f.getBounds)throw Error('Alan Sor: spline/elips sınırlar henüz desteklenmiyor.');curves.push(f.getBounds());continue;}
      else continue;
      pts=pts.map(p=>({x:p.x,y:p.y,z:p.z??0,bulge:p.bulge??0}));
      if(pts.some(p=>![p.x,p.y,p.z].every(Number.isFinite)))throw Error('Alan Sor: sınırda geçersiz koordinat var.');
      const n=closed?pts.length:pts.length-1;
      for(let i=0;i<n;i++){
        const a=pts[i],b=pts[(i+1)%pts.length],v=a.bulge;
        if(v){
          const dx=b.x-a.x,dy=b.y-a.y,k=(1-v*v)/(4*v),cx=a.x+dx/2-dy*k,cy=a.y+dy/2+dx*k;
          add(a,b,{cx,cy,r:Math.hypot(dx,dy)*(1+v*v)/(4*Math.abs(v)),start:Math.atan2(a.y-cy,a.x-cx),delta:4*Math.atan(v)});
        }else add(a,b,null);
      }
    }
    segments.sort((a,b)=>a.bounds.minX-b.bounds.minX);
    const cut=(s,t)=>{if(t>=-tol/s.length&&t<=1+tol/s.length)s.cuts.push(Math.max(0,Math.min(1,t)));};
    const crossAt=(a,b,p)=>{const t=parameter(a,p,tol),u=parameter(b,p,tol);if(t>=-tol/a.length&&t<=1+tol/a.length&&u>=-tol/b.length&&u<=1+tol/b.length){cut(a,t);cut(b,u);}};
    // Split crossings and overlapping collinear edges before building the graph.
    for(let i=0;i<segments.length;i++)for(let j=i+1;j<segments.length;j++){
      const a=segments[i],b=segments[j];if(b.bounds.minX>a.bounds.maxX+tol)break;
      if(!overlaps(a.bounds,b.bounds,tol))continue;
      if(a.arc&&b.arc){
        const A=a.arc,B=b.arc,dx=B.cx-A.cx,dy=B.cy-A.cy,d=Math.hypot(dx,dy);
        if(d<=tol&&Math.abs(A.r-B.r)<=tol){for(const p of [a.a,a.b,b.a,b.b])crossAt(a,b,p);continue;}
        if(d<=tol||d>A.r+B.r+tol||d<Math.abs(A.r-B.r)-tol)continue;
        const x=((A.r-B.r)*(A.r+B.r)+d*d)/(2*d),h2=(A.r-x)*(A.r+x);
        if(h2 < -tol*(2*A.r+tol))continue;
        const h=Math.sqrt(Math.max(0,h2)),cx=A.cx+x*dx/d,cy=A.cy+x*dy/d;
        for(const sign of [-1,1])crossAt(a,b,{x:cx-sign*h*dy/d,y:cy+sign*h*dx/d});continue;
      }
      if(a.arc||b.arc){
        const line=a.arc?b:a,arc=a.arc?a:b,A=arc.arc,r=sub(line.b,line.a),q={x:A.cx-line.a.x,y:A.cy-line.a.y};
        const perpendicular=Math.abs(cross(r,q))/line.length;if(perpendicular>A.r+tol)continue;
        const t=(q.x*r.x+q.y*r.y)/(line.length*line.length),dt=Math.sqrt(Math.max(0,(A.r-perpendicular)*(A.r+perpendicular)))/line.length;
        for(const v of [t-dt,t+dt])crossAt(line,arc,lerp(line,v));continue;
      }
      const r=sub(a.b,a.a),s=sub(b.b,b.a),q=sub(b.a,a.a),den=cross(r,s);
      if(Math.abs(den)>1e-12*a.length*b.length){
        const t=cross(q,s)/den,u=cross(q,r)/den;
        if(t>=-tol/a.length&&t<=1+tol/a.length&&u>=-tol/b.length&&u<=1+tol/b.length){cut(a,t);cut(b,u);}
      }else if(Math.abs(cross(q,r))<=tol*a.length){
        for(const p of [b.a,b.b])cut(a,((p.x-a.a.x)*r.x+(p.y-a.a.y)*r.y)/(a.length*a.length));
        for(const p of [a.a,a.b])cut(b,((p.x-b.a.x)*s.x+(p.y-b.a.y)*s.y)/(b.length*b.length));
      }
    }
    const nodes=[],grid=new Map(),edges=[],unique=new Map();
    function node(p){
      const x=Math.floor(p.x/tol),y=Math.floor(p.y/tol);
      for(let dx=-1;dx<=1;dx++)for(let dy=-1;dy<=1;dy++)for(const n of grid.get((x+dx)+','+(y+dy))||[])if(Math.hypot(n.x-p.x,n.y-p.y)<=tol)return n;
      const n={x:p.x,y:p.y,id:nodes.length,out:[]};nodes.push(n);
      const key=x+','+y;if(!grid.has(key))grid.set(key,[]);grid.get(key).push(n);return n;
    }
    for(const s of segments){
      s.cuts.sort((a,b)=>a-b);
      const ts=s.cuts.filter((t,i,a)=>!i||t-a[i-1]>tol/s.length);
      for(let i=1;i<ts.length;i++){
        const a=lerp(s,ts[i-1]),b=lerp(s,ts[i]),u=node(a),v=node(b);if(u===v)continue;
        const arc=s.arc?{...s.arc,start:s.arc.start+s.arc.delta*ts[i-1],delta:s.arc.delta*(ts[i]-ts[i-1])}:null;
        const length=s.length*(ts[i]-ts[i-1]),mid=lerp(s,(ts[i]+ts[i-1])/2);
        const key=Math.min(u.id,v.id)+':'+Math.max(u.id,v.id);
        const old=(unique.get(key)||[]).find(e=>Math.hypot(e.mid.x-mid.x,e.mid.y-mid.y)<=tol);
        if(old){
          const same=old.from===u;
          if(Math.abs(old.a.z-(same?a.z:b.z))>tol||Math.abs(old.b.z-(same?b.z:a.z))>tol)old.conflict=old.twin.conflict=true;
          continue;
        }
        const e={from:u,to:v,a,b,arc,length,mid},rev={from:v,to:u,a:b,b:a,arc:arc?{...arc,start:arc.start+arc.delta,delta:-arc.delta}:null,length,mid};e.twin=rev;rev.twin=e;
        u.out.push(e);v.out.push(rev);edges.push(e,rev);if(!unique.has(key))unique.set(key,[]);unique.get(key).push(e);
      }
    }
    const direction=e=>{const a=norm(e.arc?e.arc.start+Math.sign(e.arc.delta)*Math.PI/2:Math.atan2(e.to.y-e.from.y,e.to.x-e.from.x));return a<1e-12||tau-a<1e-12?0:a;};
    const curvature=e=>e.arc?Math.sign(e.arc.delta)/e.arc.r:0;
    for(const n of nodes){n.out.sort((a,b)=>Math.abs(direction(a)-direction(b))<1e-12?curvature(a)-curvature(b):direction(a)-direction(b));n.out.forEach((e,i)=>e.index=i);}
    const faces=[];
    for(const start of edges){
      if(start.visited)continue;
      const walk=[];let e=start;
      do{
        if(e.visited&&e!==start)break;
        e.visited=true;walk.push(e);
        const out=e.to.out;e=out[(e.twin.index+out.length-1)%out.length];
      }while(e!==start&&walk.length<=edges.length);
      if(e!==start)continue;
      // Remove out-and-back branches that do not bound an area.
      const boundary=[];
      for(const h of walk){if(boundary.at(-1)===h.twin)boundary.pop();else boundary.push(h);}
      while(boundary.length>1&&boundary[0]===boundary.at(-1).twin){boundary.shift();boundary.pop();}
      if(boundary.length<2)continue;
      const pts=boundary.map(h=>({x:h.from.x,y:h.from.y,z:h.a.z,...(h.arc?{bulge:Math.tan(h.arc.delta/4)}:{})})),signed=area(boundary);
      if(signed>tol*tol)faces.push({points:pts,area:signed,edges:boundary,bounds:box(boundary.flatMap(e=>[e.a,e.b,e.mid]))});
    }
    const candidates=faces.filter(f=>inside(point,f.edges,tol)===1).sort((a,b)=>a.area-b.area);
    const selected=candidates[0];
    if(!selected)throw Error('Alan Sor: bu noktayı çevreleyen kapalı sınır bulunamadı. Bölgenin içine tıklayın.');
    if(curves.some(b=>overlaps(b,selected.bounds,tol)))throw Error('Alan Sor: bu bölgedeki spline/elips sınırları henüz desteklenmiyor.');
    if(new Set(selected.edges.map(e=>e.from.id)).size!==selected.edges.length||faces.some(f=>f!==selected&&f.points.every(p=>inside(p,selected.edges,tol)===1)))throw Error('Alan Sor: iç boşluklu bölge henüz desteklenmiyor.');
    for(let i=0;i<selected.edges.length;i++){
      const e=selected.edges[i],next=selected.edges[(i+1)%selected.edges.length];
      if(e.conflict||Math.abs(e.b.z-next.a.z)>tol)throw Error('Alan Sor: birleşen sınırların kotları uyuşmuyor.');
    }
    return {points:selected.points,area:selected.area,perimeter:selected.edges.reduce((s,e)=>s+e.length,0)};
  }
  const api={find};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  root.HaritaCAD=root.HaritaCAD||{};root.HaritaCAD.Boundary=api;
})(typeof globalThis!=='undefined'?globalThis:this);
