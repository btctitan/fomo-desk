/* app.js - Grok Bot desk app, STEP 10 (Android PWA in Chrome, hosting B: read-only, static GitHub Pages).
   Data files in data/ are AES-256-GCM ciphertext (publish.py). The AES key is derived with PBKDF2-HMAC-SHA256 from
   the passphrase typed here (never sent anywhere) and the public salt data/kdf.json; the derived CryptoKey is stored
   non-extractable in IndexedDB. Live actions (sell, pause, mode, settings) are Telegram commands (STEP 11):
   where the spec has a button, the app shows the command text with a Copy button. Every coin link comes from the
   payload (links.py on the desk), never built here. */
(function(){
'use strict';
const POLL_MS=15000, STALE_MS=20*60*1000, IDB_NAME='fomo-desk', IDB_STORE='keys', FILES=['state','chart','activity','details','screen'];
const $=s=>document.querySelector(s), view=$('#view'), offline=$('#offline');
const reduce=matchMedia('(prefers-reduced-motion: reduce)').matches;
const BOTS=[['scanner','Scanner','#64d2ff'],['analyst','Analyst','#ffd60a'],['brain','Brain','#bf5af2'],['executor','Executor','#00d35a'],['risk','Risk','#ff6b9a']];
const BOTC=Object.fromEntries(BOTS.map(b=>[b[0],b[2]])), BOTN=Object.fromEntries(BOTS.map(b=>[b[0],b[1]]));
let S=null,C=null,A=null,D=null,SCR=null,tab='home',range='LIVE',sub=null,retryAt=0,failing=false,cryptoKey=null,pollers=[],odoPrev='',lastPts={},searchOpen=false,searchQ='';

function b64u(s){s=s.replace(/-/g,'+').replace(/_/g,'/');while(s.length%4)s+='=';const b=atob(s),u=new Uint8Array(b.length);for(let i=0;i<b.length;i++)u[i]=b.charCodeAt(i);return u}

/* ---------- IndexedDB (non-extractable CryptoKey) ---------- */
function idb(){return new Promise((res,rej)=>{const r=indexedDB.open(IDB_NAME,1);r.onupgradeneeded=()=>r.result.createObjectStore(IDB_STORE);r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error);});}
async function saveKey(k){try{const db=await idb();await new Promise((res,rej)=>{const t=db.transaction(IDB_STORE,'readwrite');t.objectStore(IDB_STORE).put(k,'aes');t.oncomplete=()=>res();t.onerror=()=>rej(t.error);});}catch(_){}}
async function loadStoredKey(){try{const db=await idb();return await new Promise((res,rej)=>{const t=db.transaction(IDB_STORE,'readonly');const q=t.objectStore(IDB_STORE).get('aes');q.onsuccess=()=>res(q.result||null);q.onerror=()=>rej(q.error);});}catch(_){return null}}
async function forgetKey(){cryptoKey=null;S=C=A=D=SCR=null;try{const db=await idb();await new Promise((res,rej)=>{const t=db.transaction(IDB_STORE,'readwrite');t.objectStore(IDB_STORE).delete('aes');t.oncomplete=()=>res();t.onerror=()=>rej(t.error);});}catch(_){}}
async function fetchKdf(){const r=await fetch('data/kdf.json?t='+Date.now(),{cache:'no-store'});if(!r.ok)throw new Error('kdf '+r.status);return r.json();}
async function deriveFromPass(pass,kdf){const mat=await crypto.subtle.importKey('raw',new TextEncoder().encode(pass),'PBKDF2',false,['deriveKey']);return crypto.subtle.deriveKey({name:'PBKDF2',salt:b64u(kdf.salt),iterations:kdf.iter,hash:'SHA-256'},mat,{name:'AES-GCM',length:256},false,['decrypt']);}
async function decryptBlob(name,key,optional){
  const r=await fetch('data/'+name+'.json?t='+Date.now(),{cache:'no-store'});
  if(!r.ok){ if(optional&&r.status===404) return null; throw new Error(name+' '+r.status); }
  const j=await r.json();
  const pt=await crypto.subtle.decrypt({name:'AES-GCM',iv:b64u(j.iv)},key,b64u(j.ct));
  return JSON.parse(new TextDecoder().decode(pt));
}

/* ---------- format ---------- */
const usd=(v,d=2)=>v==null||isNaN(v)?'—':(v<0?'-':'')+'$'+Math.abs(Number(v)).toLocaleString('en-US',{minimumFractionDigits:d,maximumFractionDigits:d});
const big=v=>v==null?'—':v>=1e9?'$'+(v/1e9).toFixed(2)+'B':v>=1e6?'$'+(v/1e6).toFixed(2)+'M':v>=1e3?'$'+(v/1e3).toFixed(1)+'K':usd(v);
const price=v=>v==null?'—':v>=1?usd(v,v>=100?2:4):'$'+Number(v).toPrecision(4);
const pct=(v,d=2)=>v==null||isNaN(v)?'—':(v>=0?'+':'')+Number(v).toFixed(d)+'%';
const hhmm=t=>new Date(t).toLocaleTimeString('fr-FR',{hour:'2-digit',minute:'2-digit'});
const age=t=>{if(!t)return null;const m=Math.max(0,(Date.now()-t)/60000);return m<60?Math.round(m)+'m':m<2880?Math.round(m/60)+'h':Math.round(m/1440)+'d'};
const esc=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const coin=m=>(D&&D.coins&&D.coins[m])||null;
const sym=m=>{const c=coin(m);return c&&(c.symbol||c.name)||(m?m.slice(0,4)+'…'+m.slice(-4):'?')};
const setting=(g,k)=>{const a=D&&D.account&&D.account.settings;return a&&a[g]?a[g][k]:null};
const tg=(name,vals)=>{const t=(D&&D.account&&D.account.telegram||{})[name]||name;return t.replace(/\{(\w+)\}/g,(_,k)=>vals&&vals[k]!=null?vals[k]:'{'+k+'}')};
const cmd=(text,label)=>`<button class="cmd" data-copy="${esc(text)}" aria-label="Copy Telegram command">${label?'<span>'+esc(label)+'</span>':''}<code>${esc(text)}</code><i>Copy</i></button>`;
const fomoBtn=(link,cls)=>link?`<a class="${cls||'fomo'}" href="${esc(link)}" target="_blank" rel="noopener">Open on FOMO</a>`:'';
const paperPill=()=>S&&S.mode==='PAPER'?'<span class="pill paper">PAPER</span>':'';
function toast(t){let e=$('#toast');if(!e){e=document.createElement('div');e.id='toast';document.body.appendChild(e)}e.textContent=t;e.className='show';clearTimeout(e._t);e._t=setTimeout(()=>e.className='',1600)}

/* ---------- odometer: changed digits roll 600ms ease-out, 30ms stagger ---------- */
function odo(text){
  const prev=odoPrev; odoPrev=text; let h='';
  [...text].forEach((ch,i)=>{
    if(/\d/.test(ch)){const d=+ch, from=/\d/.test(prev[i]||'')?+prev[i]:d;
      h+=`<span class="col" data-to="${d}" data-from="${from}" data-i="${i}"><div style="transform:translateY(${-from}em)">${[0,1,2,3,4,5,6,7,8,9].map(n=>'<b>'+n+'</b>').join('')}</div></span>`;}
    else h+=`<span class="col"><b>${esc(ch)}</b></span>`;
  });
  return h;
}
function rollDigits(){
  let k=0;
  document.querySelectorAll('.odo .col[data-to]').forEach(c=>{
    const to=+c.dataset.to, d=c.firstElementChild;
    if(reduce||+c.dataset.from===to){d.style.transition='none';d.style.transform=`translateY(${-to}em)`;return}
    d.style.transitionDelay=(k++*30)+'ms';
    requestAnimationFrame(()=>requestAnimationFrame(()=>{d.style.transform=`translateY(${-to}em)`}));
  });
}

/* ---------- live screen card (persistent node, double buffered, never flashes) ---------- */
const screenCard=(()=>{
  const el=document.createElement('div'); el.className='screen'; el.id='screenCard';
  el.innerHTML='<img class="buf" alt=""><img class="buf" alt=""><div class="shade"></div><div class="tl"><i class="dot"></i><span></span></div><div class="tr"></div><div class="none"></div>';
  const imgs=[...el.querySelectorAll('img')]; let front=0, lastT=null, url=null;
  function set(scr){
    if(!scr||!scr.jpg||scr.t===lastT) return;
    lastT=scr.t; const back=imgs[1-front];
    const bin=atob(scr.jpg), u8=new Uint8Array(bin.length); for(let i=0;i<bin.length;i++)u8[i]=bin.charCodeAt(i);
    const nu=URL.createObjectURL(new Blob([u8],{type:'image/jpeg'}));
    back.onload=()=>{back.classList.add('on');imgs[front].classList.remove('on');front=1-front;if(url)URL.revokeObjectURL(url);url=nu;};
    back.src=nu;
  }
  function labels(){
    const meta=S&&S.screen||{}, t=meta.t, fresh=t&&Date.now()-t<5000;
    el.querySelector('.tl .dot').style.background=fresh?'var(--red)':'var(--t3)';
    el.querySelector('.tl span').textContent=fresh?"Live · Bot's computer":(t?'Last frame '+hhmm(t):'No frame yet');
    const lane=S&&S.lane;
    el.querySelector('.tr').innerHTML=lane?`<span style="color:${BOTC[lane.bot]||'#fff'}">${esc(BOTN[lane.bot]||lane.bot)} · ${esc(lane.action)}</span>`:'Idle';
    el.querySelector('.none').textContent=t?'':(meta.omitted?'Screen not published: '+meta.omitted:'No frame yet');
  }
  return {el,set,labels,src:()=>imgs[front].src,img:()=>imgs[front]};
})();
screenCard.el.addEventListener('click',()=>openFull());
if(window.DeskFloor) DeskFloor.el().querySelector('.fstage').addEventListener('click',()=>openFull());
function screenMint(){return (S&&S.lane&&S.lane.mint)||(S&&S.lastOrder&&S.lastOrder.mint)||null}
function openFull(){
  if(!S||!S.screen||!S.screen.t) return;
  const m=screenMint(), link=m&&((coin(m)||{}).link||(S.lastOrder&&S.lastOrder.mint===m&&S.lastOrder.link));
  const o=document.createElement('div'); o.className='full';
  o.innerHTML=`<div class="fz"><img src="${screenCard.src()}" alt="Bot's computer"></div><div class="fbar"><button class="close" aria-label="Close">✕</button><span>${esc(screenCard.el.querySelector('.tl span').textContent)}</span>${link?fomoBtn(link,'fomo sm'):''}</div>`;
  document.body.appendChild(o);
  if(o.requestFullscreen) o.requestFullscreen().then(()=>screen.orientation&&screen.orientation.lock&&screen.orientation.lock('any').catch(()=>{})).catch(()=>{});
  const img=o.querySelector('img'), pts=new Map(); let s=1,x=0,y=0,d0=0,s0=1,last=null;
  const apply=()=>img.style.transform=`translate(${x}px,${y}px) scale(${s})`;
  o.querySelector('.fz').addEventListener('pointerdown',e=>{pts.set(e.pointerId,e);if(pts.size===2){const [a,b]=[...pts.values()];d0=Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY);s0=s}last=e});
  o.querySelector('.fz').addEventListener('pointermove',e=>{if(!pts.has(e.pointerId))return;pts.set(e.pointerId,e);
    if(pts.size===2){const [a,b]=[...pts.values()];s=Math.min(5,Math.max(1,s0*Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY)/(d0||1)));}
    else if(s>1&&last){x+=e.clientX-last.clientX;y+=e.clientY-last.clientY;} last=e; if(s===1){x=y=0} apply();});
  const up=e=>{pts.delete(e.pointerId);last=null};
  o.querySelector('.fz').addEventListener('pointerup',up);o.querySelector('.fz').addEventListener('pointercancel',up);
  o.querySelector('.fz').addEventListener('dblclick',()=>{s=s>1?1:2.5;x=y=0;apply()});
  o.querySelector('.close').addEventListener('click',()=>{if(document.fullscreenElement)document.exitFullscreen().catch(()=>{});o.remove()});
}

/* ---------- pieces ---------- */
function checks(o){
  const c=(o&&o.checks)||{}, one=(k,n)=>`<span class="chk ${c[k]===true?'ok':c[k]===false?'no':''}" title="${n}">${c[k]===true?'✓':c[k]===false?'✕':'–'}<small>${n}</small></span>`;
  return `<span class="chks">${one('screen','screen')}${one('api','api')}${one('chain','chain')}</span>`;
}
function orderLine(o){
  if(!o) return '<div class="lastorder">No order yet</div>';
  const verb=o.side==='buy'?'Bought':'Sold', isPaper=/^PAPER/.test(o.quote_text||'');
  const st=o.status==='done'?(isPaper?'paper fill':'verified'):o.status==='unverified'?'unverified':o.status==='failed'?(o.error||'failed'):o.status;
  const label=o.status==='done'||o.status==='unverified'?verb:(o.side==='buy'?'Buy':'Sell');
  return `<div class="lastorder"><span>${label} ${esc(sym(o.mint))} · ${usd(o.fill_usd!=null?o.fill_usd:o.usd)} · ${esc(st)}</span>${checks(o)}</div>`;
}
function ring(score){
  const v=score==null?0:Math.max(0,Math.min(100,score)), r=17, L=2*Math.PI*r, col=score==null?'var(--t3)':v>=70?'var(--green)':'var(--orange)';
  return `<svg class="ring" viewBox="0 0 40 40"><circle cx="20" cy="20" r="${r}" stroke="var(--c2)"/><circle cx="20" cy="20" r="${r}" stroke="${col}" stroke-dasharray="${L*v/100} ${L}" transform="rotate(-90 20 20)"/><text x="20" y="24" text-anchor="middle">${score==null?'—':Math.round(v)}</text></svg>`;
}
function balanceAt(t){const pts=((C&&C.ranges&&C.ranges.ALL)||{}).points||[];let v=null;for(const p of pts){if(p[0]<=t)v=p[1];else break}return v}
function botCard(b){
  const c=(S.bots||{})[b[0]]||{}, x=(S.botExtra||{})[b[0]]||{};
  let body='';
  if(b[0]==='scanner'){
    const f=(x.feed||[]).slice(0,3);
    body=f.length?f.map(s=>/pass/i.test(s.verdict||'')?`<div class="feed"><span>${esc(s.symbol||sym(s.mint))}</span><b class="pass">→ Analyst</b></div>`:`<div class="feed killed"><s>${esc(s.symbol||sym(s.mint))}</s><b>${esc(s.reason||s.verdict||'killed')}</b></div>`).join(''):'<div class="d">No pool scanned yet</div>';
  } else if(b[0]==='analyst'){
    const ls=(x&&x.layers)||[]; const strips=[...Array(8)].map((_,i)=>{const l=ls[i];return `<i class="${l&&l.pass===true?'ok':l&&l.pass===false?'no':''}"></i>`}).join('');
    body=`<div class="an"><div class="strips">${strips}</div>${ring(x&&x.score)}</div><div class="d">${x&&x.social_pts!=null?'Social +'+esc(x.social_pts):(x&&x.symbol?esc(x.symbol):'Nothing audited yet')}</div>`;
  } else if(b[0]==='brain'){
    const lb=x.lastBuy; const before=lb&&balanceAt(lb.ts); const sc=lb&&coin(lb.mint)&&coin(lb.mint).score; const full=setting('brain','full_size_score')||80;
    body=lb?`<div class="d strong">${usd(lb.usd)}${before?' · '+Math.round(lb.usd/before*100)+'% of cash':''}</div><div class="d">${sc&&sc.score!=null?(sc.score>=full?full+'+ = full size':'under '+full+' = half size'):full+'+ = full size · under '+full+' = half size'}</div>`
      :`<div class="d">${full}+ = full size</div><div class="d">under ${full} = half size</div>`;
  } else if(b[0]==='executor'){
    const o=x.last; let bar='Waiting for the first trade', cls='';
    if(o){ if(o.status==='queued'){bar='Waiting for a dip -'+(setting('executor','dip_pct')||15)+'%'}
      else if(o.status==='clicking'){bar='Clicking '+(o.side==='buy'?'Buy':'Sell')+'...';cls='busy'}
      else if(o.status==='verifying'){bar='Verifying...';cls='busy'}
      else if(o.status==='done'){bar='✓ '+(o.side==='buy'?'Bought':'Sold')+' · '+(/^PAPER/.test(o.quote_text||'')?'paper':'verified');cls='ok'}
      else if(o.status==='unverified'){bar='Unverified · check FOMO';cls='bad'}
      else bar=(o.error||'Skipped');}
    body=`<div class="bar ${cls}">${esc(bar)}</div>`;
  } else {
    body=`<div class="pills"><span class="pill pr">stop -${esc(x.stop_pct!=null?x.stop_pct:25)}%</span><span class="pill pg">trail ${esc(x.trail_pct!=null?x.trail_pct:40)}%</span></div><div class="d">${x.open?x.open+' open':'Nothing open'}</div>`;
  }
  return `<div class="bot${c.paused?' paused':''}"><div class="nm"><i style="background:${b[2]}"></i>${b[1]}${c.paused?'<em>Paused</em>':''}</div><div class="big" style="color:${b[2]}">${esc(c.headline||'Idle')}</div>${body}</div>`;
}
function actRow(a){
  const kind=a.kind, open=kind==='rejected'?'audit':'coin';
  const sub=(a.subtitle||BOTN[a.bot]||'')+(a.ts?' · '+hhmm(a.ts):'');
  const cls=kind==='sold'?'up':kind==='stopped'?'dn':kind==='rejected'?'t2':'';
  return `<div class="row act" ${a.mint?`data-open="${open}" data-mint="${esc(a.mint)}"`:''}><div class="grow"><div class="l">${esc(a.title)}</div><div class="s">${esc(sub)}</div></div><div class="rc"><div class="r ${cls}">${esc(a.value||'')}</div>${a.link?`<a class="mini" href="${esc(a.link)}" target="_blank" rel="noopener">Open on FOMO</a>`:''}</div></div>`;
}
function tonight(){const ns=(A&&A.nightStart)||0;return ((A&&A.items)||[]).filter(a=>a.ts>=ns)}

/* ---------- screens ---------- */
function home(){
  const mult=S.multiplier!=null?S.multiplier:(S.nightStart?S.balance/S.nightStart:null), p=S.todayPct||0;
  const items=(A&&A.items)||[], seen=+localStorage.getItem('seenAct')||0, dot=items.length&&items[0].ts>seen;
  const running=BOTS.filter(b=>((S.bots||{})[b[0]]||{}).running!==false).length;
  return `<div class="nav"><button class="avatar" data-go="account" aria-label="Account"><i>${esc((S.fomoHandle||'G')[0].toUpperCase())}</i></button><button class="brand" data-go="bots">Grok Bot <span>›</span></button><div class="navr"><button class="iconbtn" id="searchBtn" aria-label="Search"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/></svg></button><button class="iconbtn bell" data-go="activity" aria-label="Activity"><svg viewBox="0 0 24 24"><path d="M6 17h12l-1.5-2V11a4.5 4.5 0 0 0-9 0v4zM10 20h4"/></svg>${dot?'<b class="bdot"></b>':''}</button></div></div>
  ${searchOpen?searchBox():''}
  <div id="floorSlot"></div>
  <div class="bal"><div class="odo" id="odo">${odo(usd(S.balance))}</div>${paperPill()}</div>
  <div class="sub"><span class="${p>=0?'up':'dn'}">${pct(p)}</span><span>today</span>${mult!=null?`<span class="pill mult">${mult.toFixed(2)}×</span>`:''}</div>
  <div class="chartwrap"><canvas id="cv"></canvas><div class="empty" id="chartEmpty" hidden>Waiting for the first trade</div></div>
  <div class="ranges">${['LIVE','1H','4H','1D','1W','ALL'].map(r=>`<button data-r="${r}" class="${r===range?'on':''}">${r}</button>`).join('')}</div>
  ${orderLine(S.lastOrder)}
  <div class="sec"><h2>Bots · ${running} running</h2></div><div class="carousel">${BOTS.map(botCard).join('')}</div>
  <div class="sec"><h2>Activity</h2><button data-go="activity">See all</button></div>
  <div class="rows">${items.length?items.slice(0,5).map(actRow).join(''):'<div class="emptyrow">Waiting for the first trade</div>'}</div>
  <div class="note">Published every ${Math.round((S.publishedEvery||300)/60)} min · last ${S.updatedAt?hhmm(S.updatedAt):'—'}</div>`;
}
function searchBox(){
  const q=searchQ.trim().toLowerCase(), idx=S.coinIndex||[];
  const hits=q?idx.filter(c=>(c.name||'').toLowerCase().includes(q)||(c.symbol||'').toLowerCase().includes(q)||c.mint.toLowerCase().startsWith(q)):[];
  const looksMint=/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(searchQ.trim());
  return `<div class="search"><input id="q" placeholder="Name, symbol or mint" value="${esc(searchQ)}" autocomplete="off" autocapitalize="off" spellcheck="false">
  <div class="rows">${!q?'<div class="emptyrow">Coins the desk has seen</div>':hits.length?hits.slice(0,8).map(c=>`<div class="row" data-open="coin" data-mint="${esc(c.mint)}"><div class="grow"><div class="l">${esc(c.symbol||c.name||'?')}</div><div class="s mono">${esc(c.mint.slice(0,6)+'…'+c.mint.slice(-6))}</div></div><div class="r">›</div></div>`).join(''):`<div class="emptyrow">Not on the desk yet${looksMint?'<br>'+cmd(tg('buy',{x:searchQ.trim()}),'Telegram'):''}</div>`}</div></div>`;
}
function bots(){
  const open=(S.positions||[]).length, ns=(A&&A.nightStart)||0;
  return `<h1 class="title">Bots</h1>`+BOTS.map(b=>{
    const c=(S.bots||{})[b[0]]||{}, dec=((D&&D.decisions)||{})[b[0]]||[], today=dec.filter(d=>d.ts>=ns).length;
    const locked=b[0]==='risk'&&open;
    return `<div class="botfull" id="bot-${b[0]}"><div class="top"><i class="dot" style="background:${c.paused?'var(--t3)':'var(--green)'}"></i><div class="grow"><div class="bn" style="color:${b[2]}">${b[1]}</div><div class="s">${esc(c.headline||'Idle')} · ${today} today</div></div><span class="sw ${c.paused?'':'on'}${locked?' lock':''}" aria-label="${c.paused?'Paused':'Running'} (read-only)"></span></div>
    <div class="cmdrow">${locked?'<span class="note">Locked while a position is open</span>':cmd(tg(c.paused?'resume':'pause',{bot:b[1]}),'Telegram')}</div>
    <div class="dec">${dec.length?dec.slice(0,20).map(d=>`<div class="drow" ${d.mint?`data-open="${b[0]==='analyst'||b[0]==='scanner'?'audit':'coin'}" data-mint="${esc(d.mint)}"`:''}><span class="dt">${hhmm(d.ts)}</span><span class="grow">${esc(d.title||'')} <b>${esc(d.mint?sym(d.mint):'')}</b>${d.reason?'<small>'+esc(d.reason)+'</small>':''}</span>${d.link?`<a class="mini" href="${esc(d.link)}" target="_blank" rel="noopener">FOMO</a>`:''}</div>`).join(''):'<div class="emptyrow sm">No decisions yet</div>'}</div>
    <button class="link" data-settings="${b[0]}">Settings ›</button></div>`}).join('');
}
function activity(){
  const t=tonight(), older=((A&&A.items)||[]).filter(a=>!t.includes(a));
  localStorage.setItem('seenAct',String(((A&&A.items)||[])[0]?A.items[0].ts:Date.now()));
  return `<h1 class="title">Activity</h1><div class="rows">${t.length?t.map(actRow).join(''):'<div class="emptyrow">Nothing yet tonight</div>'}</div>${older.length?`<div class="sec"><h2>Earlier</h2></div><div class="rows">${older.map(actRow).join('')}</div>`:''}`;
}
const GROUPS=[['scanner','Scanner'],['analyst','Analyst'],['social','Social'],['brain','Brain'],['executor','Executor'],['risk','Risk'],['desk','Desk']];
const NAMES={'risk.stop_pct':'stop','executor.trail_pct':'trail','executor.dip_pct':'dip','desk.fee_pct':'fee'};
function settingRow(g,k,v){
  const key=g+'.'+k, rg=((D&&D.account&&D.account.ranges)||{})[key];
  let ctl='';
  if(Array.isArray(rg)&&rg.length===2&&typeof rg[0]==='number'&&typeof v==='number'){
    const st=rg[1]-rg[0]<=1?0.01:rg[1]-rg[0]<=100?0.5:1;
    ctl=`<input type="range" min="${rg[0]}" max="${rg[1]}" step="${st}" value="${v}" disabled aria-label="${esc(key)}">`;
  }
  const shown=v==null?'—':typeof v==='boolean'?(v?'on':'off'):String(v);
  const nm=NAMES[key]||key, ex=typeof v==='number'?(key.endsWith('stop_pct')?'-'+v+'%':v):v;
  const lim=Array.isArray(rg)&&rg.length===2&&typeof rg[0]==='number'?`<div class="lim"><span>${rg[0]}</span><span>min · max</span><span>${rg[1]}</span></div>`:(Array.isArray(rg)?`<div class="lim"><span>${esc(rg.join(' · '))}</span></div>`:'');
  return `<div class="set"><div class="sk"><span class="mono">${esc(k)}</span><b class="mono">${esc(shown)}</b></div>${ctl}${lim}<div class="tgl">${cmd(tg('set',{name:nm,value:ex==null?'…':ex}))}</div></div>`;
}
function account(){
  const ac=(D&&D.account)||{}, st=ac.settings||{};
  return `<h1 class="title">Account</h1>
  <div class="seg"><button class="${S.mode==='PAPER'?'on':''}" disabled>PAPER</button><button class="${S.mode==='LIVE'?'on':''}" disabled>LIVE</button></div>
  <div class="cmdrow">${cmd(tg(S.mode==='PAPER'?'mode_live':'mode_paper'),'Telegram')}<span class="note">${S.mode==='PAPER'?'LIVE needs you to type LIVE · '+(ac.paperNights||0)+' PAPER night(s) done · STEP 15 '+(ac.step15Passed?'passed':'not passed'):''}</span></div>
  <div class="rows mt"><div class="kv"><span>Cash</span><span class="mono">${usd(S.cash)}</span></div><div class="kv"><span>FOMO handle</span><span>${esc(S.fomoHandle?'@'+S.fomoHandle:'—')}</span></div><div class="kv"><span>Withdraw address</span><span>${ac.withdrawAddressSet?'set':'not set'}</span></div></div>
  ${S.profileUrl?`<a class="btn" href="${esc(S.profileUrl)}" target="_blank" rel="noopener">Your FOMO profile</a>`:''}
  ${S.signupUrl?`<button class="btn" id="invite" data-url="${esc(S.signupUrl)}">Invite a friend</button>`:''}
  <div class="group">Copy picks</div><div class="rows"><div class="kv"><span>Schedule</span><span>off</span></div></div><div class="cmdrow">${cmd(tg('picks'),'Telegram')}</div>
  <div class="group">Pushes</div><div class="rows"><div class="kv"><span>Telegram</span><span>not connected</span></div><div class="kv"><span>Notifications</span><span class="t2">Plan B: Telegram only</span></div><div class="kv"><span>Send test push</span><span class="t2">after STEP 11</span></div><div class="kv"><span>Watch in Grok Bot</span><span class="t2">in the Grok Bot app</span></div></div>
  ${GROUPS.filter(g=>st[g[0]]).map(g=>`<div class="group" id="set-${g[0]}"><i style="background:${BOTC[g[0]]||'var(--t2)'}"></i>${g[1]}</div><div class="rows sets">${Object.entries(st[g[0]]).map(([k,v])=>settingRow(g[0],k,v)).join('')}</div>`).join('')}
  <div class="note">Read-only: settings change through Telegram and need your yes (logged to change_log).</div>
  <button class="btn" id="lock">Lock</button>
  <div class="note">Last update ${S.updatedAt?hhmm(S.updatedAt):'—'}</div>`;
}
function coinScreen(m){
  const c=coin(m);
  if(!c) return back()+`<div class="emptyrow">This coin is not in the published data yet.</div>`;
  const p=c.position, sh=c.shield||{passed:0,of:8}, ag=age(c.created_at);
  return back()+`<div class="ch"><div><div class="cn">${esc(c.name||c.symbol||'?')} ${paperPill()}</div><div class="s">${esc(c.symbol||'?')} · Solana${ag?' · '+ag+' old':''}</div></div><button class="shield ${sh.passed===sh.of?'ok':''}" data-open="audit" data-mint="${esc(m)}">⛉ ${sh.passed}/${sh.of}</button></div>
  <div class="cp">${price(c.price)}</div>
  <div class="sub">${c.since_entry_pct!=null?`<span class="${c.since_entry_pct>=0?'up':'dn'}">${c.since_entry_pct>=0?'▲':'▼'} ${Math.abs(c.since_entry_pct).toFixed(2)}% since entry</span>`:'<span>No position</span>'}</div>
  <div class="chartwrap sm"><canvas id="cc"></canvas><div class="empty" ${(c.candles||[]).length?'hidden':''}>No price ticks yet</div></div>
  <div class="rows stats"><div class="kv"><span>Market cap</span><span>${big(c.market_cap_usd)}</span></div><div class="kv"><span>Liquidity</span><span>${big(c.liquidity_usd)}</span></div><div class="kv"><span>Holders</span><span>${c.holders!=null?Number(c.holders).toLocaleString('en-US'):'—'}</span></div></div>
  ${p?`<div class="rows mt"><div class="kv"><span>Your position</span><span>${usd(p.size_usd)} in · ${esc(BOTN[c.position_bot]||'Executor')}</span></div>${c.exit_price?`<div class="kv"><span>Exit line</span><span class="o">${price(c.exit_price)}</span></div>`:''}</div>`:''}
  <div class="two">${fomoBtn(c.link,'btn fomo2')}${p?'<button class="btn" id="sellNow">Sell now</button>':''}</div>`;
}
function auditScreen(m){
  const c=coin(m), a=c&&c.audit;
  if(!a) return back()+`<div class="emptyrow">No audit for this coin yet.</div>`;
  const ls=a.layers||[], s=a.social, sc=a.score||{};
  const discs=ls.map((l,i)=>`<div class="disc ${l.pass===true?'ok':l.pass===false?'no':'na'}" style="--d:${i*350}ms"><b>${l.n}</b><i>${l.pass===true?'✓':l.pass===false?'✕':'–'}</i></div>`).join('');
  return back()+`<div class="ch"><div><div class="cn">${esc(c.name||c.symbol||'?')} ${paperPill()}</div><div class="s">Audit · ${ls.filter(l=>l.pass===true).length}/${ls.length} layers</div></div>${ring(sc.score)}</div>
  <div class="discs${reduce?' still':''}"><div class="beam"></div>${discs}</div>
  <div class="rows">${ls.map(l=>`<div class="kv"><span>${l.n}. ${esc(l.name)}</span><span class="${l.pass===true?'up':l.pass===false?'dn':'t2'}">${esc(l.value==null?'—':l.value)}</span></div>`).join('')}</div>
  <div class="rows mt"><div class="kv"><span>${s&&s.socialPts!=null?'Social +'+esc(s.socialPts):'Social: off'}</span><span class="t2">${s&&s.social!=null?esc(s.social):''}</span></div></div>
  <div class="two">${fomoBtn(c.link,'btn fomo2')}<button class="btn" data-open="coin" data-mint="${esc(m)}">Coin</button></div>`;
}
const back=()=>`<div class="nav"><button class="backb" id="back">‹ Back</button></div>`;
function sellSheet(m){
  const c=coin(m), x=c&&(c.symbol||m);
  const sh=document.createElement('div'); sh.className='sheet';
  sh.innerHTML=`<div class="sbg"></div><div class="sbox"><div class="grab"></div><h3>Sell ${esc(c&&c.symbol||'')}</h3><p class="note">The app is read-only (hosting B). Send one of these to the desk on Telegram; it asks “Sell N% of X now?”, you answer yes, Executor clicks it and verifies.</p>${[25,50,100].map(p=>cmd(tg('sell',{x,pct:p}),p+'%')).join('')}<button class="btn" id="sclose">Close</button></div>`;
  document.body.appendChild(sh);
  sh.addEventListener('click',e=>{if(e.target.closest('#sclose')||e.target.classList.contains('sbg'))sh.remove()});
}

/* ---------- render ---------- */
function skeleton(){document.body.classList.remove('locked');view.innerHTML='<div class="skel" style="height:44px;margin-top:4px"></div><div class="skel" style="height:66px;width:62%;margin-top:14px"></div><div class="skel" style="height:18px;width:40%;margin-top:10px"></div><div class="skel" style="height:190px;margin-top:14px"></div><div class="skel" style="height:44px;margin-top:6px"></div><div class="skel" style="aspect-ratio:16/9;margin-top:14px;border-radius:22px"></div><div class="skel" style="height:132px;margin-top:24px;border-radius:22px"></div>';}
function drawChart(){
  const cv=$('#cv'); if(!cv||!C||!C.ranges) return;
  const R=C.ranges[range]||{}, pts=R.points||[], all=(C.ranges.ALL||{}).points||pts;
  const val=t=>{let v=null;for(const p of all){if(p[0]<=t)v=p[1];else break}return v==null&&all.length?all[0][1]:v};
  const marks=(R.marks||[]).filter(m=>['bought','sold','stopped'].includes(m.kind)).map(m=>{
    let text=m.label||'';
    if(m.kind==='sold') text=(m.value||'').split('·')[0].trim()||text;
    if(m.kind==='stopped') text='-'+(setting('risk','stop_pct')||25)+'% · '+((m.value||'').trim()||'');
    return {t:m.ts,v:val(m.ts),kind:m.kind,text};
  });
  $('#chartEmpty').hidden=!!(pts.length>1||marks.length);
  const prev=lastPts[range]; lastPts[range]=pts.length;
  FomoChart.line(cv,{points:pts,start:R.start,marks,slide:prev!=null&&pts.length>prev});
}
function render(){
  if(!S){skeleton();return}
  document.body.classList.remove('locked');
  const y=scrollY;
  if(sub&&sub.type==='coin') view.innerHTML=coinScreen(sub.mint);
  else if(sub&&sub.type==='audit') view.innerHTML=auditScreen(sub.mint);
  else view.innerHTML={home,bots,activity,account}[tab]();
  document.querySelectorAll('#tabs button').forEach(b=>b.classList.toggle('on',b.dataset.tab===tab&&!sub));
  if(!sub&&tab==='home'){const slot=$('#floorSlot');if(window.DeskFloor){DeskFloor.update(S,D,screenCard.img);slot.replaceWith(DeskFloor.el());DeskFloor.attached();}screenCard.labels();rollDigits();drawChart();
    if(searchOpen){const q=$('#q');if(q){q.focus();q.setSelectionRange(q.value.length,q.value.length)}}}
  if(sub&&sub.type==='coin'){const c=coin(sub.mint),cc=$('#cc');if(c&&cc)FomoChart.candles(cc,{candles:c.candles,exit:c.exit_price})}
  scrollTo(0,y);
}
function go(t){tab=t;sub=null;searchOpen=false;history.replaceState({},'' ,'#'+t);render();scrollTo(0,0)}
function openSub(type,mint){sub={type,mint};history.pushState({sub},'', '#'+type);render();scrollTo(0,0)}
addEventListener('popstate',()=>{if(document.querySelector('.sheet')){document.querySelector('.sheet').remove();return}sub=null;render()});
view.addEventListener('click',e=>{
  const cp=e.target.closest('[data-copy]'); if(cp){const t=cp.dataset.copy;(navigator.clipboard?navigator.clipboard.writeText(t):Promise.reject()).then(()=>toast('Copied · paste it in Telegram')).catch(()=>toast(t));return}
  if(e.target.closest('a')) return;
  const g=e.target.closest('[data-go]'); if(g){go(g.dataset.go);return}
  const r=e.target.closest('[data-r]'); if(r){range=r.dataset.r;render();return}
  const o=e.target.closest('[data-open]'); if(o){openSub(o.dataset.open,o.dataset.mint);return}
  const st=e.target.closest('[data-settings]'); if(st){go('account');const el=$('#set-'+st.dataset.settings)||$('#set-'+(st.dataset.settings==='scanner'?'scanner':st.dataset.settings));if(el)el.scrollIntoView();return}
  if(e.target.closest('#back')){history.back();return}
  if(e.target.closest('#sellNow')){sellSheet(sub.mint);return}
  if(e.target.closest('#searchBtn')){searchOpen=!searchOpen;searchQ='';render();return}
  const inv=e.target.closest('#invite'); if(inv){const u=inv.dataset.url;
    if(navigator.share) navigator.share({url:u,title:'FOMO'}).catch(()=>{});
    else (navigator.clipboard?navigator.clipboard.writeText(u):Promise.reject()).then(()=>{inv.textContent='Link copied'}).catch(()=>{});return}
  if(e.target.closest('#lock')){forgetKey().then(()=>showUnlock());}
});
view.addEventListener('input',e=>{if(e.target.id==='q'){searchQ=e.target.value;render()}});
document.body.addEventListener('click',e=>{const cp=e.target.closest('.sheet [data-copy]');if(cp){const t=cp.dataset.copy;(navigator.clipboard?navigator.clipboard.writeText(t):Promise.reject()).then(()=>toast('Copied · paste it in Telegram')).catch(()=>toast(t))}});
$('#tabs').addEventListener('click',e=>{const b=e.target.closest('button');if(!b||document.body.classList.contains('locked'))return;go(b.dataset.tab)});
addEventListener('resize',()=>{lastPts={};render()});

/* ---------- unlock ---------- */
function showUnlock(err){
  stopPoll(); document.body.classList.add('locked');
  view.innerHTML=`<form class="unlock" id="unlock" autocomplete="off"><h1>Grok Bot</h1><p>Entrez le mot de passe du desk.</p><label for="pw">Mot de passe</label><input id="pw" name="password" type="password" autocomplete="current-password" required><button class="go" type="submit" id="go">Ouvrir</button><div class="err" id="uerr" role="alert">${err?esc(err):''}</div></form>`;
  const form=$('#unlock'), gob=$('#go'), inp=$('#pw'), uerr=$('#uerr'); if(inp) inp.focus();
  form.addEventListener('submit',async ev=>{ev.preventDefault();const pass=inp.value;inp.value='';gob.disabled=true;uerr.textContent='';
    try{const kdf=await fetchKdf();const k=await deriveFromPass(pass,kdf);await decryptBlob('state',k);cryptoKey=k;await saveKey(k);document.body.classList.remove('locked');skeleton();startPoll();}
    catch(_){uerr.textContent='Mot de passe incorrect';gob.disabled=false;inp.focus();}});
}

/* ---------- polling: keep the last good numbers, never blank ---------- */
function banner(){
  const stale=S&&S.updatedAt&&Date.now()-new Date(S.updatedAt)>STALE_MS;
  if(failing||stale){const n=Math.max(0,Math.ceil((retryAt-Date.now())/1000));offline.hidden=false;offline.textContent=`Desk offline · retrying in ${n}s · last update ${S&&S.updatedAt?hhmm(S.updatedAt):'—'}`;}
  else offline.hidden=true;
  if(!sub&&tab==='home') screenCard.labels();
}
async function tick(){
  try{
    const [s,c,a,d,scr]=await Promise.all(FILES.map(f=>decryptBlob(f,cryptoKey,f==='screen')));
    const changed=!S||s.updatedAt!==S.updatedAt;
    S=s;C=c;A=a;D=d;SCR=scr;failing=false;
    if(scr) screenCard.set(scr);
    if(window.DeskFloor) DeskFloor.update(S,D,screenCard.img);
    if(changed&&!searchOpen) render();
  }catch(err){failing=true;if(!S)skeleton();}
  retryAt=Date.now()+POLL_MS; banner();
}
function startPoll(){stopPoll();tick();pollers=[setInterval(tick,POLL_MS),setInterval(banner,1000)];}
function stopPoll(){pollers.forEach(clearInterval);pollers=[];offline.hidden=true;}

(async function boot(){
  const t=(location.hash||'').slice(1); if(['home','bots','activity','account'].includes(t)) tab=t;
  const stored=await loadStoredKey();
  if(stored){cryptoKey=stored;try{await decryptBlob('state',cryptoKey);skeleton();startPoll();return}catch(_){await forgetKey();}}
  showUnlock();
})();
if('serviceWorker' in navigator) addEventListener('load',()=>navigator.serviceWorker.register('sw.js').catch(()=>{}));
})();
