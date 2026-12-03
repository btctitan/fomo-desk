/* floor.js - animated "desk floor" for Home: agent cards + isometric pixel office drawn in canvas.
   Robots move every frame (local animation). What they SHOW comes only from the published payload:
   bot counts/headlines, scanner feed (real kills/passes with time), analyst layers, cash, orders, positions,
   optional state.floor (new coins seen by the scanner). No trade, profit or balance is invented here. */
(function(){
'use strict';
const W=204,H=140,OX=102,OY=37,TW=8,TH=4;
const reduce=matchMedia('(prefers-reduced-motion: reduce)').matches;
const esc=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const hhmm=t=>new Date(t).toLocaleTimeString('fr-FR',{hour:'2-digit',minute:'2-digit'});
const usd=v=>v==null||isNaN(v)?'—':'$'+Number(v).toFixed(2);
const short=(s,n)=>{s=String(s||'?');return s.length>n?s.slice(0,n-1)+'…':s};
const ago=t=>{if(!t)return '—';const m=Math.max(0,Math.round((Date.now()-t)/60000));return m<1?'à l’instant':m<60?'il y a '+m+' min':m<1440?'il y a '+Math.round(m/60)+' h':'il y a '+Math.round(m/1440)+' j'};
const killTxt=r=>String(r||'').replace(/liq \$0\.0K/,'liquidité ~$0').replace(/^liq /,'liquidité ').replace(/in 1h/,'en 1h');
// desk layout (tile coords on a 12x12 floor)
const DESKS=[
  {id:'scanner',tag:'SCAN',name:'Scanner',col:'#64d2ff',x:1.4,y:6.2},
  {id:'analyst',tag:'VET',name:'Analyst',col:'#ffd60a',x:3.8,y:3.8},
  {id:'brain',tag:'CHIEF',name:'Brain',col:'#bf5af2',x:6.2,y:1.4},
  {id:'executor',tag:'FILLS',name:'Executor',col:'#00d35a',x:5.4,y:10.2},
  {id:'risk',tag:'RISK',name:'Risk',col:'#ff6b9a',x:7.8,y:7.8},
  {id:'social',tag:'SOCIAL',name:'Social',col:'#ff453a',x:10,y:5.6},
];
const ORDER=DESKS.map((d,i)=>i).sort((a,b)=>(DESKS[a].x+DESKS[a].y)-(DESKS[b].x+DESKS[b].y));
const iso=(x,y,z)=>[OX+(x-y)*TW,OY+(x+y)*TH-(z||0)];

let S=null,D=null,img=null,imgGet=null,el=null,cv=null,ctx=null,P=1,raf=0,lastF=0,stat=null,statKey='';
let seenScan=0,seenNew=0,tokens=[],flash={},queueNew=[],t0=performance.now();

function poly(c,pts,fill){c.beginPath();pts.forEach((p,i)=>i?c.lineTo(p[0],p[1]):c.moveTo(p[0],p[1]));c.closePath();c.fillStyle=fill;c.fill();}
function box(c,x,y,w,d,h,top,left,right,z0){z0=z0||0;
  poly(c,[iso(x,y+d,h+z0),iso(x+w,y+d,h+z0),iso(x+w,y+d,z0),iso(x,y+d,z0)],left);
  poly(c,[iso(x+w,y,h+z0),iso(x+w,y+d,h+z0),iso(x+w,y+d,z0),iso(x+w,y,z0)],right);
  poly(c,[iso(x,y,h+z0),iso(x+w,y,h+z0),iso(x+w,y+d,h+z0),iso(x,y+d,h+z0)],top);}
function txt(c,s,x,y,col,size,align){c.font=`${size||5}px ui-monospace,Menlo,Consolas,monospace`;c.textAlign=align||'center';c.textBaseline='alphabetic';c.fillStyle=col||'#fff';c.fillText(s,x,y);}

/* ---------- static layer: floor, walls, wall screen (real last frame), signs ---------- */
function drawStatic(){
  stat=document.createElement('canvas');stat.width=cv.width;stat.height=cv.height;const c=stat.getContext('2d');
  c.setTransform(P,0,0,P,0,0);c.imageSmoothingEnabled=true;
  c.fillStyle='#070a1a';c.fillRect(0,0,W,H);
  // walls
  poly(c,[iso(0,0,34),iso(0,12,34),iso(0,12,0),iso(0,0,0)],'#141a3a');
  poly(c,[iso(0,0,34),iso(12,0,34),iso(12,0,0),iso(0,0,0)],'#101530');
  for(let i=1;i<12;i++){c.strokeStyle='rgba(255,255,255,.035)';c.lineWidth=.5;c.beginPath();let a=iso(0,i,34),b=iso(0,i,0);c.moveTo(a[0],a[1]);c.lineTo(b[0],b[1]);a=iso(i,0,34);b=iso(i,0,0);c.moveTo(a[0],a[1]);c.lineTo(b[0],b[1]);c.stroke();}
  poly(c,[iso(0,0,35),iso(0,12,35),iso(0,12,33),iso(0,0,33)],'#ff2fa8');poly(c,[iso(0,0,35),iso(12,0,35),iso(12,0,33),iso(0,0,33)],'#ff2fa8');
  // floor
  for(let x=0;x<12;x++)for(let y=0;y<12;y++)poly(c,[iso(x,y),iso(x+1,y),iso(x+1,y+1),iso(x,y+1)],(x+y)%2?'#0d1330':'#0b1029');
  // carpet in the middle
  poly(c,[iso(3.6,5.3),iso(9,5.3),iso(9,6.4),iso(3.6,6.4)],'rgba(255,47,168,.10)');
  // wall screen on back-right wall = last real frame of the bot's computer
  const a=iso(3,0,29),b=iso(9.5,0,29),hgt=17;
  poly(c,[[a[0]-1,a[1]-1],[b[0]+1,b[1]-1],[b[0]+1,b[1]+hgt+1],[a[0]-1,a[1]+hgt+1]],'#05060c');
  if(img&&img.complete&&img.naturalWidth){c.save();c.setTransform(P*(b[0]-a[0])/img.naturalWidth,P*(b[1]-a[1])/img.naturalWidth,0,P*hgt/img.naturalHeight,P*a[0],P*a[1]);c.globalAlpha=.9;c.drawImage(img,0,0);c.restore();c.setTransform(P,0,0,P,0,0);}
  else{poly(c,[a,b,[b[0],b[1]+hgt],[a[0],a[1]+hgt]],'#0a0f24');}
  // wall sign (left wall): FOMO + GROKBOT
  c.save();const s=iso(0,9.2,22);c.setTransform(P,-.5*P,0,P,P*s[0],P*s[1]);txt(c,'FOMO',0,0,'#ffffff',9,'left');txt(c,'GROKBOT · DESK',0,8,'#ff2fa8',4.5,'left');c.restore();c.setTransform(P,0,0,P,0,0);
  // door where new coins come in (left wall)
  const d1=iso(0,5.8,0),d2=iso(0,7.2,0);poly(c,[d1,d2,[d2[0],d2[1]-14],[d1[0],d1[1]-14]],'#1d2a5c');
  c.save();const ds=iso(0,7.1,16);c.setTransform(P,-.5*P,0,P,P*ds[0],P*ds[1]);txt(c,'NOUVEAUX',0,0,'#64d2ff',3.5,'left');c.restore();c.setTransform(P,0,0,P,0,0);
}

/* ---------- live helpers from the real payload ---------- */
const bot=id=>((S&&S.bots)||{})[id]||{};
const feed=()=>((S&&S.botExtra&&S.botExtra.scanner&&S.botExtra.scanner.feed)||[]);
const decs=id=>((D&&D.decisions)||{})[id]||[];
const lastTs=id=>id==='scanner'?Math.max(0,...feed().map(f=>f.ts||0),...decs('scanner').map(d=>d.ts||0)):Math.max(0,...decs(id).map(d=>d.ts||0));
const stale=()=>!S||!S.updatedAt||Date.now()-new Date(S.updatedAt)>20*60000;
function mood(id){ // 'off' | 'sleep' | 'busy' | 'idle'
  if(id==='social') return 'off';
  const b=bot(id); if(stale()) return 'sleep'; if(b.paused||b.running===false) return 'sleep';
  const lt=lastTs(id); if(lt&&Date.now()-lt<10*60000) return 'busy';
  if(id==='scanner') return 'busy';           // scanner always reads the live coin stream while running
  return 'idle';
}
function bubble(id){
  const f=feed()[0];
  if(id==='scanner'){ if(f&&Date.now()-f.ts<15*60000) return (/pass/i.test(f.verdict)?'✓ ':'✕ ')+short(f.symbol||'?',8); return 'je surveille'; }
  if(id==='analyst'){ const d=decs('analyst')[0]; return d&&Date.now()-d.ts<15*60000?'j’analyse':'en attente'; }
  if(id==='brain') return usd(S&&S.cash);
  if(id==='executor') return ((S&&S.positions)||[]).length?'position ouverte':'0 ordre';
  if(id==='risk') return ((S&&S.positions)||[]).length?'je surveille':'0 ouvert';
  return 'éteint';
}

/* ---------- cards + journal (HTML) ---------- */
function cardsHtml(){
  const f=feed()[0], an=(S&&S.botExtra&&S.botExtra.analyst)||{}, ad=decs('analyst')[0], pos=((S&&S.positions)||[]).length;
  const rx=(S&&S.botExtra&&S.botExtra.risk)||{}, fl=(S&&S.floor)||null;
  const lines={
    scanner:[`${bot('scanner').count||0} coins jugés`, f?`${hhmm(f.ts)} ${/pass/i.test(f.verdict)?'✓':'✕'} ${short(f.symbol||'?',8)} · ${String(f.reason||'').replace(/^liq /,'liq. ')}`:'aucun coin jugé', fl&&fl.new10!=null?`${fl.new10} nouveaux en 10 min`:''],
    analyst:[`${bot('analyst').count||0} analysés`, ad?`${hhmm(ad.ts)} ${ad.reason?'✕':'✓'} ${short((((D&&D.coins)||{})[ad.mint]||{}).symbol||an.symbol||'?',8)} · ${ad.reason||ad.title||''}`:'rien à analyser'],
    brain:[`cash ${usd(S&&S.cash)}`, bot('brain').detail?'je choisis la mise':'' ],
    executor:[`${bot('executor').count||0} trade`, `${pos} position · ${S&&S.lastOrder?'dernier ordre '+hhmm(S.lastOrder.ts):'0 ordre'}`],
    risk:[pos?pos+' ouvert':'rien d’ouvert', `stop -${rx.stop_pct!=null?rx.stop_pct:25}% · trail ${rx.trail_pct!=null?rx.trail_pct:40}%`],
    social:['off','désactivé'],
  };
  return DESKS.map(d=>{const m=mood(d.id),l=lines[d.id];
    return `<div class="fc ${m}" style="--c:${d.col}"><div class="fct"><i></i><b>${d.tag}</b><span>${d.name}</span><em>${m==='busy'?'travaille':m==='idle'?'en attente':m==='sleep'?'pause':'off'}</em></div><div class="fcl">${esc(l[0])}</div><div class="fcs">${esc(l[1])}</div>${l[2]?`<div class="fcs">${esc(l[2])}</div>`:''}<div class="fcb"><s></s></div></div>`}).join('');
}
function logHtml(){
  const f=feed().slice(0,5);
  return f.length?f.map(s=>`<div class="fl ${/pass/i.test(s.verdict)?'ok':'ko'}"><span>${hhmm(s.ts)}</span><b>${esc(short(s.symbol||'?',12))}</b><i>${/pass/i.test(s.verdict)?'✓ passé à l’Analyst':'✕ '+esc(killTxt(s.reason))}</i></div>`).join(''):'<div class="fl"><i>Aucun coin jugé pour l’instant</i></div>';
}
function head(){
  if(!el||!S) return;
  const st=stale(), up=S.updatedAt?new Date(S.updatedAt).getTime():null;
  el.querySelector('.flive').innerHTML=st?'<i class="off"></i> Desk hors ligne · dernière info '+esc(up?hhmm(up):'—'):`<i></i> En direct · infos ${esc(ago(up))} · mise à jour toutes les ${Math.round((S.publishedEvery||300)/60)} min`;
}

/* ---------- events: real scanner decisions become coin tokens ---------- */
function ingest(first){
  const f=feed().slice().reverse(); // oldest first
  if(first){ const last=f[f.length-1]; if(last){ spawn(last,true); } seenScan=last?last.ts:0; }
  else f.filter(s=>s.ts>seenScan).forEach((s,i)=>setTimeout(()=>spawn(s,false),i*2500));
  if(f.length) seenScan=Math.max(seenScan,f[f.length-1].ts);
  const fl=S&&S.floor, rn=(fl&&fl.recent)||[];
  if(rn.length){ const fresh=rn.filter(r=>r.ts>seenNew).sort((a,b)=>a.ts-b.ts); if(fresh.length){ const base=fresh[0].ts;
      fresh.slice(-12).forEach(r=>queueNew.push({at:performance.now()+Math.min(240000,(r.ts-base)),s:r.s})); seenNew=fresh[fresh.length-1].ts; } }
}
function spawn(s,replay){const pass=/pass/i.test(s.verdict||'');tokens.push({kind:pass?'pass':'kill',sym:short(s.symbol||'?',7),reason:killTxt(s.reason),ts:s.ts,t:performance.now(),dur:5200,replay});}
function pathPt(k,u){ // door -> scanner desk -> bin (kill) or analyst (pass); 'seen' -> scanner and fades
  const door=iso(0.3,6.5,4), sc=iso(DESKS[0].x+1,DESKS[0].y+1.4,12), bin=iso(0.8,9,8), an=iso(DESKS[1].x+1,DESKS[1].y+1.4,12);
  const L=(a,b,v)=>[a[0]+(b[0]-a[0])*v,a[1]+(b[1]-a[1])*v-Math.sin(v*Math.PI)*8];
  if(u<.45) return L(door,sc,u/.45); if(k==='seen') return sc; return L(sc,k==='pass'?an:bin,(u-.45)/.55);
}

/* ---------- sprites ---------- */
function robot(c,d,t,m,i){
  const [sx,sy]=iso(d.x+1.25,d.y+.15,0), ph=t/1000+i*1.7;
  const bob=m==='sleep'||m==='off'?0:Math.round(Math.sin(ph*(m==='busy'?3:1.2))*.6);
  const dim=m==='off'?.35:1; c.globalAlpha=dim;
  // chair
  c.fillStyle='#232a4a';c.fillRect(sx-6,sy-15,12,10);c.fillStyle='#1a2040';c.fillRect(sx-5,sy-5,10,2);
  // body
  c.fillStyle='#e9ecf5';c.fillRect(sx-4,sy-14+bob,8,7);c.fillStyle='#c9cee0';c.fillRect(sx-4,sy-8+bob,8,1);
  c.fillStyle=d.col;c.fillRect(sx-1,sy-12+bob,2,2);
  // head
  const hy=sy-22+bob+(m==='sleep'?2:0);
  c.fillStyle='#f4f6fb';c.fillRect(sx-5,hy,10,8);c.fillRect(sx-4,hy-1,8,1);
  c.fillStyle='#141831';c.fillRect(sx-4,hy+2,8,4);
  const blink=(ph%4)<.15, look=m==='idle'?Math.round(Math.sin(ph*.7)*1.2):0;
  if(m==='sleep'||m==='off'){c.fillStyle=d.col;c.fillRect(sx-3,hy+4,2,1);c.fillRect(sx+1,hy+4,2,1);}
  else if(!blink){c.fillStyle=d.col;c.fillRect(sx-3+look,hy+3,2,2);c.fillRect(sx+1+look,hy+3,2,2);}
  // antenna led
  c.fillStyle='#c9cee0';c.fillRect(sx,hy-3,1,2);c.fillStyle=(m==='busy'&&Math.sin(ph*6)>0)||m==='idle'?d.col:'#444a66';c.fillRect(sx-.5,hy-4.5,2,2);
  c.globalAlpha=1;
  return [sx,sy,hy];
}
function arms(c,sx,sy,t,m,i){ if(m==='off') return; const ph=t/1000+i;
  const sp=m==='busy'?14:m==='idle'?3:0, l=Math.sin(ph*sp)>0?1:0, r=Math.sin(ph*sp+1.6)>0?1:0;
  c.fillStyle='#e9ecf5';c.fillRect(sx-7,sy-12+(m==='sleep'?2:l),3,2);c.fillRect(sx+4,sy-12+(m==='sleep'?2:r),3,2);}
function monitor(c,d,t,m,i){
  const [mx,my]=iso(d.x+.55,d.y+.65,9), x=Math.round(mx-8),y=Math.round(my-13),w=16,h=11, ph=t/1000+i;
  c.fillStyle='#2a3156';c.fillRect(x-1,y-1,w+2,h+2);c.fillStyle='#1a1f3a';c.fillRect(mx-1,my-2,2,3);
  const on=m!=='off'&&m!=='sleep';c.fillStyle=on?'#06122a':'#05060c';c.fillRect(x,y,w,h);
  if(!on){ if(m==='sleep'){txt(c,'z',x+w/2,y+8,'#556',5);} return; }
  c.save();c.beginPath();c.rect(x,y,w,h);c.clip();
  if(d.id==='scanner'){ // sweeping scan line over the coin list
    for(let k=0;k<5;k++){c.fillStyle='rgba(100,210,255,.35)';c.fillRect(x+1,y+1+k*2,4+((k*7+Math.floor(ph*3))%9),1);}
    const sl=(ph*9)%h;c.fillStyle='rgba(100,210,255,.9)';c.fillRect(x,y+sl,w,1);
    if(flash.scanner&&t-flash.scanner.t<1200){c.fillStyle=flash.scanner.kind==='kill'?'rgba(255,69,58,.7)':'rgba(0,211,90,.7)';c.fillRect(x,y,w,h);}
  } else if(d.id==='analyst'){ // the 8 real audit layers of the last audited coin
    const ls=((S&&S.botExtra&&S.botExtra.analyst)||{}).layers||[];const cur=Math.floor(ph*2)%8;
    for(let k=0;k<8;k++){const l=ls[k];c.fillStyle=l&&l.pass===true?'#00d35a':l&&l.pass===false?'#ff453a':'#3a4166';c.globalAlpha=k===cur?1:.6;c.fillRect(x+1+(k%4)*4,y+2+Math.floor(k/4)*4,3,3);}c.globalAlpha=1;
  } else if(d.id==='brain'){ txt(c,usd(S&&S.cash).replace('.00',''),x+w/2,y+7,'#bf5af2',4.5); c.fillStyle='rgba(191,90,242,.5)';c.fillRect(x+2,y+8.5,(w-4)*(.5+.5*Math.sin(ph*2)),1);
  } else if(d.id==='executor'){ txt(c,String(((S&&S.positions)||[]).length),x+w/2,y+7,'#00d35a',5); if(Math.sin(ph*4)>0){c.fillStyle='#00d35a';c.fillRect(x+w/2+3,y+3,1,4);} txt(c,'ordre',x+w/2,y+10.5,'rgba(0,211,90,.6)',2.6);
  } else if(d.id==='risk'){ c.fillStyle='#ff6b9a';c.globalAlpha=.6+.4*Math.sin(ph*2);c.fillRect(x+6,y+2,4,4);c.fillRect(x+7,y+6,2,2);c.globalAlpha=1; txt(c,'-'+(((S&&S.botExtra&&S.botExtra.risk)||{}).stop_pct||25)+'%',x+w/2,y+10.5,'rgba(255,107,154,.8)',2.6); }
  c.restore();
}
function desk(c,d){box(c,d.x,d.y+.4,2,1,8,'#2b345e','#1b2244','#151b38');c.fillStyle='#0e1330';const k=iso(d.x+1.3,d.y+1,8.2);c.fillRect(k[0]-4,k[1]-1,8,1.5);}
function label(c,d,m){const [x,y]=iso(d.x+1,d.y+1.4,1);txt(c,d.tag,x,y,m==='off'?'#555b78':d.col,3.6);}
function bub(c,sx,hy,s,col,t,i){c.font='3.6px ui-monospace,Menlo,monospace';const w=Math.ceil(c.measureText(s).width)+4,y=hy-9+Math.sin(t/700+i)*.5;
  c.fillStyle='rgba(8,10,24,.92)';c.fillRect(sx-w/2,y-4.5,w,6);c.fillStyle=col;c.fillRect(sx-w/2,y+1.5,w,.5);c.fillRect(sx-.5,y+1.5,1,1.5);txt(c,s,sx,y,'#fff',3.6);}
function props(c,t){
  // bin for rejected coins (near the scanner)
  box(c,.4,8.6,.8,.8,6,'#3a1220','#2a0d18','#20090f');const bl=iso(.8,9,8);txt(c,'REJET',bl[0],bl[1]-1,'#ff453a',3);
  // server rack with blinking lights, back-right corner
  box(c,10.6,.5,1,1,26,'#1c2348','#141a38','#0f1430');
  for(let k=0;k<6;k++){const p=iso(10.6+.5,1.5,4+k*3.6);c.fillStyle=Math.sin(t/(170+k*53)+k)>.2?(k%2?'#00d35a':'#64d2ff'):'#22284a';c.fillRect(p[0]-3,p[1]-1,1.5,1);c.fillRect(p[0]-1,p[1]-1,1.5,1);}
  // plants
  [[.5,.6],[.6,11],[11,10.8],[11.2,1.8],[3,11]].forEach(([x,y],k)=>{box(c,x,y,.6,.6,4,'#3b2a1e','#2a1d14','#22170f');const p=iso(x+.3,y+.3,4);const sw=Math.sin(t/900+k)*.6;
    c.fillStyle='#1f8a4c';c.fillRect(p[0]-3+sw,p[1]-8,6,6);c.fillStyle='#2fbf6a';c.fillRect(p[0]-2+sw,p[1]-11,4,4);c.fillRect(p[0]-4+sw,p[1]-6,2,3);});
}
function frame(t){
  raf=0; if(!el||!el.isConnected||document.hidden){return}
  raf=requestAnimationFrame(frame);
  if(t-lastF<33) return; lastF=t;
  const ci=imgGet&&imgGet(); if(ci!==img&&ci&&ci.naturalWidth){img=ci;stat=null;}
  if(!stat) drawStatic();
  const c=ctx; c.setTransform(1,0,0,1,0,0); c.drawImage(stat,0,0); c.setTransform(P,0,0,P,0,0);
  // wall screen glow + caption
  const a=iso(3,0,29); txt(c,img&&img.naturalWidth?'écran du bot':'pas d’image',a[0]+2,a[1]-2,'rgba(255,255,255,.55)',3,'left');
  props(c,t);
  const moods=DESKS.map(d=>mood(d.id));
  const heads=[];
  ORDER.forEach(i=>{const d=DESKS[i],m=moods[i];const [sx,sy,hy]=robot(c,d,t,m,i);desk(c,d);arms(c,sx,sy,t,m,i);monitor(c,d,t,m,i);heads[i]=[sx,hy];});
  ORDER.forEach(i=>{const d=DESKS[i],m=moods[i],[sx,hy]=heads[i];label(c,d,m);
    if(m==='sleep'){const z=(t/1000+i)%3;txt(c,'z',sx+6+z*2,hy-2-z*4,'rgba(200,210,255,'+(1-z/3)+')',4+z);}
    else if(m!=='off') bub(c,sx,hy,bubble(d.id),d.col,t,i);});
  // queued "new coin seen" tokens (state.floor, real mints from the stream, replayed at their real spacing)
  while(queueNew.length&&queueNew[0].at<=t){const q=queueNew.shift();tokens.push({kind:'seen',sym:short(q.s,7),t,dur:3000});}
  tokens=tokens.filter(k=>t-k.t<k.dur);
  tokens.forEach(k=>{const u=Math.min(1,(t-k.t)/k.dur),[x,y]=pathPt(k.kind,u);
    if(u>.44&&u<.47&&k.kind!=='seen') flash.scanner={t,kind:k.kind};
    const col=k.kind==='kill'&&u>.45?'#ff453a':k.kind==='pass'&&u>.45?'#00d35a':k.kind==='seen'?'#8a93b8':'#ffd60a';
    c.globalAlpha=k.kind==='seen'?1-u*.8:u>.9?(1-u)*10:1;
    c.fillStyle=col;c.beginPath();c.arc(x,y-4,3,0,7);c.fill();c.fillStyle='#000';txt(c,(k.sym||'?')[0].toUpperCase(),x,y-2.7,'#111',3.6);
    txt(c,k.sym,x,y-9,'#fff',3.4);
    if(k.kind==='kill'&&u>.5) txt(c,'✕ '+short(k.reason,16),x,y+4,'#ff8a80',3);
    if(k.replay&&u<.45) txt(c,'dernier coin jugé · '+hhmm(k.ts),x,y+4,'rgba(255,255,255,.7)',3);
    c.globalAlpha=1;});
  // corner clock
  const now=new Date();txt(c,now.toLocaleTimeString('fr-FR'),W-4,H-4,'rgba(255,255,255,.5)',4,'right');
}
function sizeCanvas(){ if(!cv) return; const r=cv.getBoundingClientRect(); if(!r.width) return; const dpr=Math.min(3,devicePixelRatio||1);
  cv.width=Math.round(r.width*dpr);cv.height=Math.round(r.width*dpr*H/W);P=cv.width/W;stat=null;}
function start(){ if(!raf&&!reduce) raf=requestAnimationFrame(frame); if(reduce){sizeCanvas();stat=null;frame(1e9);} }

function make(){
  el=document.createElement('div');el.className='floor';el.id='floor';
  el.innerHTML=`<div class="fh"><b>GROKBOT <u>×</u> DESK</b><span class="fm"></span><span class="fclk"></span></div>
  <div class="fcards"></div>
  <div class="fstage"><canvas aria-label="Le bureau des robots, en direct"></canvas><div class="flive"></div></div>
  <div class="flog"><div class="flh">SCAN · derniers coins jugés (vrais)</div><div class="fll"></div></div>`;
  cv=el.querySelector('canvas');ctx=cv.getContext('2d');
  setInterval(()=>{if(el.isConnected){el.querySelector('.fclk').textContent=new Date().toLocaleTimeString('fr-FR');head();}},1000);
  addEventListener('resize',()=>{sizeCanvas()});
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)start()});
  return el;
}
let firstData=true, lastKey='';
window.DeskFloor={
  el(){return el||make()},
  attached(){ sizeCanvas(); start(); },
  update(s,d,getImg){ S=s;D=d; if(getImg) imgGet=getImg;
    if(!el) make();
    const key=(s&&s.updatedAt)+'|'+feed().length+'|'+(feed()[0]||{}).ts;
    el.querySelector('.fm').innerHTML=s&&s.mode==='PAPER'?'<span class="pill paper">PAPER</span>':'';
    el.querySelector('.fcards').innerHTML=cardsHtml(); el.querySelector('.fll').innerHTML=logHtml(); head();
    if(key!==lastKey){ingest(firstData);firstData=false;lastKey=key;}
  },
  stats(){return {tokens:tokens.length,P,W,H}}
};
})();
