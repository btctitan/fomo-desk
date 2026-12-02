/* chart.js - canvas charts, devicePixelRatio aware. No libraries.
   line(): balance line #00d35a, gradient under it, dashed start line, marks above the line
           ("Bought X" blue, "+$N" green, "-25% · -$N" red); a later mark moves up a row, never overlaps.
           A new point slides in over 250 ms (o.slide = previous point count), unless reduced motion.
   candles(): 1-minute candles + orange dashed exit line. */
(function(){
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  function setup(canvas){
    const dpr = window.devicePixelRatio || 1, r = canvas.getBoundingClientRect();
    canvas.width = Math.round(r.width*dpr); canvas.height = Math.round(r.height*dpr);
    const g = canvas.getContext('2d'); g.setTransform(dpr,0,0,dpr,0,0);
    return {g, W:r.width, H:r.height};
  }
  function frame(canvas, o, k){
    const {g,W,H} = setup(canvas), padT = 46, padB = 10, padX = 16;
    let pts = (o.points||[]).slice();
    if(k<1 && pts.length>=2){ const a=pts[pts.length-2], b=pts[pts.length-1]; pts[pts.length-1]=[a[0]+(b[0]-a[0])*k, a[1]+(b[1]-a[1])*k]; }
    const start = o.start;
    g.clearRect(0,0,W,H);
    const vals = pts.map(p=>p[1]); if(start!=null) vals.push(start);
    if(!vals.length) return;
    let lo = Math.min(...vals), hi = Math.max(...vals);
    if(hi-lo < 1e-9){ const d = Math.max(Math.abs(hi)*0.01, 0.5); lo -= d; hi += d; }
    const t0 = pts.length? pts[0][0] : 0, t1 = (o.points&&o.points.length)? o.points[o.points.length-1][0] : 1;
    const X = t => pts.length<2 ? W/2 : padX + (t-t0)/(t1-t0||1)*(W-2*padX);
    const Y = v => padT + (hi-v)/(hi-lo)*(H-padT-padB);
    if(start!=null){ g.save(); g.setLineDash([4,4]); g.strokeStyle='rgba(235,235,245,.3)'; g.lineWidth=1; g.beginPath(); g.moveTo(0,Y(start)); g.lineTo(W,Y(start)); g.stroke(); g.restore(); }
    const col = '#00d35a';
    if(pts.length>=2){
      const gr = g.createLinearGradient(0,padT,0,H); gr.addColorStop(0,'rgba(0,211,90,.24)'); gr.addColorStop(1,'rgba(0,211,90,0)');
      g.beginPath(); pts.forEach((p,i)=>i?g.lineTo(X(p[0]),Y(p[1])):g.moveTo(X(p[0]),Y(p[1])));
      g.strokeStyle = col; g.lineWidth = 2; g.lineJoin='round'; g.stroke();
      const lx = X(pts[pts.length-1][0]);
      g.lineTo(lx,H); g.lineTo(X(t0),H); g.closePath(); g.fillStyle = gr; g.fill();
    }
    const last = pts[pts.length-1];
    if(last){ g.beginPath(); g.arc(X(last[0]),Y(last[1]),4,0,7); g.fillStyle=col; g.fill(); }
    const placed = [];
    g.font = '600 11px -apple-system,system-ui,Roboto,sans-serif'; g.textAlign='center';
    (o.marks||[]).forEach(m=>{
      const x = Math.min(Math.max(X(m.t),44),W-44), w = g.measureText(m.text).width + 10;
      let row = 0;
      while(placed.some(q=>q.row===row && Math.abs(q.x-x) < (q.w+w)/2)) row++;
      placed.push({x,w,row});
      const y = Math.max(12, Math.min(Y(m.v)-10, padT-6) - row*14);
      g.fillStyle = m.kind==='bought' ? '#0a84ff' : m.kind==='sold' ? '#00d35a' : '#ff453a';
      g.fillText(m.text, x, y);
    });
  }
  function line(canvas, o){
    if(!o.slide || reduce){ frame(canvas,o,1); return; }
    const t0 = performance.now();
    (function step(now){ const k = Math.min(1,(now-t0)/250); frame(canvas,o,1-Math.pow(1-k,3)); if(k<1) requestAnimationFrame(step); })(t0);
  }
  function candles(canvas, o){
    const {g,W,H} = setup(canvas), pad = 12, cs = o.candles||[];
    g.clearRect(0,0,W,H);
    if(!cs.length) return;
    let lo = Math.min(...cs.map(c=>c[3])), hi = Math.max(...cs.map(c=>c[2]));
    if(o.exit!=null){ lo=Math.min(lo,o.exit); hi=Math.max(hi,o.exit); }
    if(hi-lo<1e-12){ hi*=1.01; lo*=0.99; }
    const Y = v => pad + (hi-v)/(hi-lo)*(H-2*pad), n = cs.length, bw = Math.max(1, Math.min(8, (W-2*pad)/n*0.7));
    cs.forEach((c,i)=>{
      const x = pad + (i+0.5)*(W-2*pad)/n, up = c[4]>=c[1];
      g.strokeStyle = g.fillStyle = up ? '#00d35a' : '#ff453a';
      g.beginPath(); g.moveTo(x,Y(c[2])); g.lineTo(x,Y(c[3])); g.lineWidth=1; g.stroke();
      const top = Y(Math.max(c[1],c[4])), h = Math.max(1, Math.abs(Y(c[1])-Y(c[4])));
      g.fillRect(x-bw/2, top, bw, h);
    });
    if(o.exit!=null){ g.save(); g.setLineDash([5,4]); g.strokeStyle='#ff9f0a'; g.lineWidth=1.5; g.beginPath(); g.moveTo(0,Y(o.exit)); g.lineTo(W,Y(o.exit)); g.stroke(); g.restore(); }
  }
  window.FomoChart = { line, candles };
})();
