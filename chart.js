/* chart.js - tiny canvas line chart (devicePixelRatio aware). Gradient under the line is allowed by STEP 10.
   Marks above the line: "Bought X" blue, "+$N" green, "-25% · -$N" red; a later mark moves up a row. */
(function(){
  function draw(canvas, o){
    const dpr = window.devicePixelRatio || 1, r = canvas.getBoundingClientRect();
    canvas.width = Math.round(r.width*dpr); canvas.height = Math.round(r.height*dpr);
    const g = canvas.getContext('2d'); g.scale(dpr,dpr);
    const W = r.width, H = r.height, padT = 34, padB = 10, padX = 16;
    const pts = o.points||[], start = o.start;
    g.clearRect(0,0,W,H);
    let vals = pts.map(p=>p[1]); if(start!=null) vals.push(start);
    if(!vals.length) return;
    let lo = Math.min(...vals), hi = Math.max(...vals);
    if(hi-lo < 1e-9){ const d = Math.max(Math.abs(hi)*0.01, 0.5); lo -= d; hi += d; }
    const t0 = pts.length? pts[0][0] : 0, t1 = pts.length? pts[pts.length-1][0] : 1;
    const X = t => pts.length<2 ? W/2 : padX + (t-t0)/(t1-t0||1)*(W-2*padX);
    const Y = v => padT + (hi-v)/(hi-lo)*(H-padT-padB);
    if(start!=null){ g.save(); g.setLineDash([4,4]); g.strokeStyle='rgba(235,235,245,.3)'; g.lineWidth=1; g.beginPath(); g.moveTo(0,Y(start)); g.lineTo(W,Y(start)); g.stroke(); g.restore(); }
    const col = o.color||'#00d35a';
    if(pts.length>=2){
      const gr = g.createLinearGradient(0,padT,0,H); gr.addColorStop(0,'rgba(0,211,90,.28)'); gr.addColorStop(1,'rgba(0,211,90,0)');
      g.beginPath(); pts.forEach((p,i)=>i?g.lineTo(X(p[0]),Y(p[1])):g.moveTo(X(p[0]),Y(p[1])));
      g.strokeStyle = col; g.lineWidth = 2; g.lineJoin='round'; g.stroke();
      g.lineTo(X(t1),H); g.lineTo(X(t0),H); g.closePath(); g.fillStyle = gr; g.fill();
    }
    const last = pts[pts.length-1];
    if(last){ g.beginPath(); g.arc(X(last[0]),Y(last[1]),4,0,7); g.fillStyle=col; g.fill(); }
    const rows = [];
    (o.marks||[]).forEach(m=>{
      let row = 0; const x = X(m.t);
      while(rows.some(q=>q.row===row && Math.abs(q.x-x)<70)) row++;
      rows.push({x,row});
      g.font = '600 11px ui-monospace,Menlo,monospace'; g.textAlign='center';
      g.fillStyle = m.kind==='buy' ? '#0a84ff' : m.kind==='win' ? '#00d35a' : '#ff453a';
      g.fillText(m.text, Math.min(Math.max(x,40),W-40), Math.max(12, Y(m.v)-10-row*14));
    });
  }
  window.FomoChart = { draw };
})();
