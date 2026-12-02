/* app.js - Grok Bot desk app (static, GitHub Pages). Data files in data/ are AES-256-GCM ciphertext.
   The AES key is derived with PBKDF2-HMAC-SHA256 from a passphrase the user types (never sent to any server)
   and the public salt in data/kdf.json. The derived CryptoKey is kept in IndexedDB (non-extractable). */
(function(){
'use strict';
const POLL_MS=15000, STALE_MS=20*60*1000, IDB_NAME='fomo-desk', IDB_STORE='keys';
const $=s=>document.querySelector(s), view=$('#view'), offline=$('#offline');
const reduce=matchMedia('(prefers-reduced-motion: reduce)').matches;
let S=null,A=null,C=null,tab='home',range='LIVE',lastGood=null,retryAt=0,failing=false,cryptoKey=null,pollers=[],odoPrev='';

function b64u(s){s=s.replace(/-/g,'+').replace(/_/g,'/');while(s.length%4)s+='=';const b=atob(s),u=new Uint8Array(b.length);for(let i=0;i<b.length;i++)u[i]=b.charCodeAt(i);return u}

/* ---------- IndexedDB (non-extractable CryptoKey) ---------- */
function idb(){
  return new Promise((res,rej)=>{
    const r=indexedDB.open(IDB_NAME,1);
    r.onupgradeneeded=()=>r.result.createObjectStore(IDB_STORE);
    r.onsuccess=()=>res(r.result);
    r.onerror=()=>rej(r.error);
  });
}
async function saveKey(k){
  try{
    const db=await idb();
    await new Promise((res,rej)=>{const t=db.transaction(IDB_STORE,'readwrite');t.objectStore(IDB_STORE).put(k,'aes');t.oncomplete=()=>res();t.onerror=()=>rej(t.error);});
  }catch(_){}
}
async function loadStoredKey(){
  try{
    const db=await idb();
    return await new Promise((res,rej)=>{const t=db.transaction(IDB_STORE,'readonly');const q=t.objectStore(IDB_STORE).get('aes');q.onsuccess=()=>res(q.result||null);q.onerror=()=>rej(q.error);});
  }catch(_){return null}
}
async function forgetKey(){
  cryptoKey=null; S=A=C=null;
  try{
    const db=await idb();
    await new Promise((res,rej)=>{const t=db.transaction(IDB_STORE,'readwrite');t.objectStore(IDB_STORE).delete('aes');t.oncomplete=()=>res();t.onerror=()=>rej(t.error);});
  }catch(_){}
}

async function fetchKdf(){
  const r=await fetch('data/kdf.json?t='+Date.now(),{cache:'no-store'});
  if(!r.ok) throw new Error('kdf '+r.status);
  return r.json();
}
async function deriveFromPass(pass, kdf){
  const mat=await crypto.subtle.importKey('raw',new TextEncoder().encode(pass),'PBKDF2',false,['deriveKey']);
  return crypto.subtle.deriveKey(
    {name:'PBKDF2',salt:b64u(kdf.salt),iterations:kdf.iter,hash:'SHA-256'},
    mat,{name:'AES-GCM',length:256},false,['decrypt']);
}
async function decryptBlob(name, key){
  const r=await fetch('data/'+name+'.json?t='+Date.now(),{cache:'no-store'});
  if(!r.ok) throw new Error(name+' '+r.status);
  const j=await r.json();
  const pt=await crypto.subtle.decrypt({name:'AES-GCM',iv:b64u(j.iv)},key,b64u(j.ct));
  return JSON.parse(new TextDecoder().decode(pt));
}
async function load(name){ return decryptBlob(name, cryptoKey); }

/* ---------- format ---------- */
const usd=(v,d=2)=>v==null?'—':'$'+Number(v).toLocaleString('en-US',{minimumFractionDigits:d,maximumFractionDigits:d});
const hhmm=t=>new Date(t).toLocaleTimeString('fr-FR',{hour:'2-digit',minute:'2-digit'});
const esc=s=>String(s==null?'':s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));

/* ---------- odometer ---------- */
function odo(text){
  const prev=odoPrev; odoPrev=text;
  let h='';
  [...text].forEach((ch,i)=>{
    if(/\d/.test(ch)){
      const d=+ch, from=/\d/.test(prev[i]||'')?+prev[i]:d;
      h+=`<span class="col" data-to="${d}" data-from="${from}" data-i="${i}"><div style="transform:translateY(${-from*66}px)">${[0,1,2,3,4,5,6,7,8,9].map(n=>'<b>'+n+'</b>').join('')}</div></span>`;
    } else h+=`<span class="col"><b>${esc(ch)}</b></span>`;
  });
  return h;
}
function rollDigits(){
  document.querySelectorAll('.odo .col[data-to]').forEach(c=>{
    const to=+c.dataset.to, d=c.firstElementChild;
    if(reduce){d.style.transform=`translateY(${-to*66}px)`;return}
    d.style.transitionDelay=(+c.dataset.i*30)+'ms';
    requestAnimationFrame(()=>requestAnimationFrame(()=>{d.style.transform=`translateY(${-to*66}px)`}));
  });
}

/* ---------- views ---------- */
const BOTS=[['scanner','Scanner','#64d2ff'],['analyst','Analyst','#ffd60a'],['brain','Brain','#bf5af2'],['executor','Executor','#00d35a'],['risk','Risk','#ff6b9a']];
function botCard(b){
  const c=(S.bots||{})[b[0]]||{};
  let extra='';
  if(b[0]==='risk') extra=`<div class="pills"><span class="pill pr">stop -${(S.settings&&S.settings.risk&&S.settings.risk.stop_pct)||25}%</span><span class="pill pg">trail ${(S.settings&&S.settings.executor&&S.settings.executor.trail_pct)||40}%</span></div>`;
  return `<div class="bot"><div class="nm"><i style="background:${b[2]}"></i>${b[1]}</div><div class="big" style="color:${b[2]}">${esc(c.headline||'Idle')}</div><div class="d">${esc(c.detail||'')}</div>${extra}</div>`;
}
function actRows(n){
  const items=(A&&A.items)||[];
  if(!items.length) return '<div class="emptyrow">Nothing yet tonight</div>';
  return items.slice(0,n).map(a=>`<div class="row"><div><div class="l">${esc(a.title)}</div><div class="s">${esc(a.subtitle)}</div></div><div class="r">${esc(a.value)}</div></div>`).join('');
}
function home(){
  const mult=S.nightStart?S.balance/S.nightStart:1, pct=S.todayPct||0;
  const paper=S.mode==='PAPER'?'<span class="pill paper">PAPER</span>':'';
  const holder=S.lastOrder?esc(S.lastOrder.text):'No order yet';
  return `<div class="nav"><button class="avatar" data-go="account"><i>${esc((S.fomoHandle||'G')[0].toUpperCase())}</i></button><h1>Grok Bot <span>›</span></h1><span class="iconbtn"><svg viewBox="0 0 24 24"><path d="M6 17h12l-1.5-2V11a4.5 4.5 0 0 0-9 0v4zM10 20h4"/></svg></span></div>
  <div class="bal"><div class="odo" id="odo">${odo(usd(S.balance))}</div>${paper}</div>
  <div class="sub"><span class="${pct>=0?'up':'dn'}">${pct>=0?'+':''}${pct.toFixed(2)}%</span><span>today</span><span class="pill mult">${mult.toFixed(2)}×</span></div>
  <div class="note" style="margin:6px 0 0;color:var(--orange)">${esc(S.banner||'')}</div>
  <div class="chartwrap"><canvas id="cv"></canvas><div class="empty" id="chartEmpty" hidden>Waiting for the first trade</div></div>
  <div class="ranges">${['LIVE','1H','4H','1D','1W','ALL'].map(r=>`<button data-r="${r}" class="${r===range?'on':''}">${r}</button>`).join('')}</div>
  <div class="screen"><div class="tl"><i class="dot"></i>${S.screen?'Last frame '+hhmm(S.screen.t):'No frame yet'}</div><div class="tr">Idle</div><span>Live screen is not published in hosting B</span></div>
  <div class="lastorder">${holder}</div>
  <div class="sec"><h2>Bots · ${BOTS.filter(b=>((S.bots||{})[b[0]]||{}).running!==false).length} running</h2></div><div class="carousel">${BOTS.map(botCard).join('')}</div>
  <div class="sec"><h2>Activity</h2><button data-go="activity">See all</button></div><div class="rows">${actRows(5)}</div>`;
}
function bots(){
  return `<h1 class="title">Bots</h1>`+BOTS.map(b=>{
    const c=(S.bots||{})[b[0]]||{};
    return `<div class="botfull"><div class="top"><i class="dot" style="background:${c.running===false?'var(--t3)':'var(--green)'}"></i><div class="grow"><div style="font-weight:600;color:${b[2]}">${b[1]}</div><div class="s" style="color:var(--t2);font-size:13px">${esc(c.headline||'Idle')} · ${c.count||0} today</div></div><span class="sw ${c.running===false?'':'on'}"></span></div><div class="note">${b[0]==='risk'?'Locked while a position is open. ':''}Read-only here. Last decisions: ${(c.decisions&&c.decisions.length)||'none yet'}.</div></div>`}).join('');
}
function activity(){ return `<h1 class="title">Activity</h1><div class="rows">${actRows(50)}</div>`; }
function account(){
  const st=S.settings||{};
  const groups=[['Brain','#bf5af2',st.brain],['Executor','#00d35a',st.executor],['Risk','#ff6b9a',st.risk],['Social','#64d2ff',st.social]];
  return `<h1 class="title">Account</h1>
  <div class="seg"><button class="${S.mode==='PAPER'?'on':''}">PAPER</button><button class="${S.mode==='LIVE'?'on':''}">LIVE</button></div>
  <div class="note">Mode is changed from Telegram or the desk (LIVE needs you to type LIVE). Hosting B is read-only.</div>
  <div class="rows" style="margin-top:12px"><div class="kv"><span>Cash</span><span>${usd(S.cash)}</span></div><div class="kv"><span>FOMO handle</span><span>${esc(S.fomoHandle||'—')}</span></div><div class="kv"><span>Pushes</span><span>${esc(S.pushStatus||'Telegram only')}</span></div></div>
  ${S.profileUrl?`<a class="btn" href="${esc(S.profileUrl)}" target="_blank" rel="noopener">Your FOMO profile</a>`:''}
  ${S.signupUrl?`<button class="btn" id="invite" data-url="${esc(S.signupUrl)}">Invite a friend</button>`:''}
  <button class="btn" id="lock">Verrouiller</button>
  ${groups.filter(g=>g[2]).map(g=>`<div class="group"><i style="background:${g[1]}"></i>${g[0]}</div><div class="rows">${Object.entries(g[2]).map(([k,v])=>`<div class="kv"><span class="mono">${esc(k)}</span><span class="mono">${esc(v)}</span></div>`).join('')}</div>`).join('')}
  <div class="note">Settings shown are the spec defaults; sliders arrive with the live desk.</div>
  <div class="note">Last update ${S.updatedAt?hhmm(S.updatedAt):'—'}</div>`;
}
function skeleton(){ document.body.classList.remove('locked'); view.innerHTML='<div class="skel" style="height:52px;margin-top:0"></div><div class="skel" style="height:66px;width:60%;margin-top:14px"></div><div class="skel" style="height:190px;margin-top:14px"></div><div class="skel" style="aspect-ratio:16/9;margin-top:14px;border-radius:22px"></div>'; }
function showUnlock(err){
  stopPoll(); document.body.classList.add('locked');
  view.innerHTML=`<form class="unlock" id="unlock" autocomplete="off">
    <h1>Grok Bot</h1>
    <p>Entrez le mot de passe du desk.</p>
    <label for="pw">Mot de passe</label>
    <input id="pw" name="password" type="password" autocomplete="current-password" inputmode="text" required>
    <button class="go" type="submit" id="go">Ouvrir</button>
    <div class="err" id="uerr" role="alert">${err?esc(err):''}</div>
  </form>`;
  const form=$('#unlock'), go=$('#go'), inp=$('#pw'), uerr=$('#uerr');
  if(inp) inp.focus();
  form.addEventListener('submit', async ev=>{
    ev.preventDefault();
    const pass=inp.value; inp.value='';
    go.disabled=true; uerr.textContent='';
    try{
      const kdf=await fetchKdf();
      const k=await deriveFromPass(pass,kdf);
      await decryptBlob('state',k);
      cryptoKey=k; await saveKey(k);
      document.body.classList.remove('locked');
      skeleton(); startPoll();
    }catch(_){
      uerr.textContent='Mot de passe incorrect';
      go.disabled=false; inp.focus();
    }
  });
}

function drawChart(){
  const cv=$('#cv'); if(!cv||!C) return;
  const now=Date.now(), span={LIVE:15*60e3,'1H':3600e3,'4H':4*3600e3,'1D':86400e3,'1W':7*86400e3,ALL:Infinity}[range];
  const pts=(C.points||[]).filter(p=>now-p[0]<=span), marks=(C.marks||[]).filter(m=>now-m.t<=span);
  $('#chartEmpty').hidden=!!(C.points&&C.points.length>1&&(C.marks||[]).length);
  FomoChart.draw(cv,{points:pts.length?pts:(C.points||[]).slice(-1),start:C.start,marks});
}
function render(){
  if(!S){skeleton();return}
  document.body.classList.remove('locked');
  view.innerHTML={home,bots,activity,account}[tab]();
  document.querySelectorAll('#tabs button').forEach(b=>b.classList.toggle('on',b.dataset.tab===tab));
  if(tab==='home'){rollDigits();drawChart()}
}
view.addEventListener('click',e=>{
  const g=e.target.closest('[data-go]'); if(g){tab=g.dataset.go;render();scrollTo(0,0);return}
  const r=e.target.closest('[data-r]'); if(r){range=r.dataset.r;render();return}
  const inv=e.target.closest('#invite'); if(inv){const u=inv.dataset.url;
    if(navigator.share) navigator.share({url:u,title:'FOMO'}).catch(()=>{});
    else navigator.clipboard.writeText(u).then(()=>{inv.textContent='Link copied'});}
  if(e.target.closest('#lock')){forgetKey().then(()=>showUnlock());}
});
$('#tabs').addEventListener('click',e=>{const b=e.target.closest('button');if(!b||document.body.classList.contains('locked'))return;tab=b.dataset.tab;render();scrollTo(0,0)});
addEventListener('resize',()=>{if(tab==='home')drawChart()});

/* ---------- polling ---------- */
function banner(){
  const stale=S&&S.updatedAt&&Date.now()-new Date(S.updatedAt)>STALE_MS;
  if(failing||stale){
    const n=Math.max(0,Math.ceil((retryAt-Date.now())/1000));
    offline.hidden=false; offline.textContent=`Desk offline · retrying in ${n}s · last update ${S&&S.updatedAt?hhmm(S.updatedAt):'—'}`;
  } else offline.hidden=true;
}
async function tick(){
  try{
    const [s,a,c]=await Promise.all([load('state'),load('activity'),load('chart')]);
    S=s;A=a;C=c;failing=false;lastGood=Date.now();
    const keep=scrollY; render(); scrollTo(0,keep);
  }catch(err){ failing=true; if(!S) skeleton(); }
  retryAt=Date.now()+POLL_MS; banner();
}
function startPoll(){
  stopPoll(); tick();
  pollers=[setInterval(tick,POLL_MS),setInterval(banner,1000)];
}
function stopPoll(){ pollers.forEach(clearInterval); pollers=[]; offline.hidden=true; }

(async function boot(){
  const stored=await loadStoredKey();
  if(stored){
    cryptoKey=stored;
    try{ await decryptBlob('state',cryptoKey); skeleton(); startPoll(); return; }
    catch(_){ await forgetKey(); }
  }
  showUnlock();
})();
if('serviceWorker' in navigator) addEventListener('load',()=>navigator.serviceWorker.register('sw.js').catch(()=>{}));
})();
