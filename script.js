/* ═══════ CHANNEL (change these later) ═══════ */
const CHANNEL={
  name:'STREAM 24',
  tagline:'Live 24 hours a day'
};
const CFG=window.RADIO_CONFIG||{};
if(CFG.stationName)CHANNEL.name=CFG.stationName;

/* ═══════ HELPERS ═══════ */
const $=s=>document.querySelector(s),el=(t,c)=>{const e=document.createElement(t);if(c)e.className=c;return e};
let tt;function toast(m){const t=$('#toast');t.textContent=m;t.classList.add('show');clearTimeout(tt);tt=setTimeout(()=>t.classList.remove('show'),3000)}
const loaded={};
const js=u=>loaded[u]||(loaded[u]=new Promise((ok,no)=>{const s=el('script');s.src=u;s.onload=ok;s.onerror=()=>{delete loaded[u];no()};document.head.append(s)}));
const setStat=m=>{$('#stat').textContent=m};
const mod=(n,m)=>((n%m)+m)%m;

/* ═══════ UI ELEMENTS ═══════ */
document.title=CHANNEL.name;$('#cn').textContent=CHANNEL.name;$('#ct').textContent=CHANNEL.tagline;
const pp=$('#pp'),vb=$('#vb'),volEl=$('#vol'),liveEl=$('.live'),clockEl=$('#clock'),creditEl=$('#credit');
const XF=Math.max(0,Number(CFG.crossfadeSeconds)||3);            // crossfade length (s)
const PRE_CUE=Math.max(XF+1,Number(CFG.preCueSeconds)||6);        // pre-buffer the next song this early (s)
const MAX_SKIPS=8;

/* what the listener wants / what is running */
let want=false;          // Play pressed
let mode='radio';        // 'radio' (music) | 'kick' (live video)
let src='';              // 'music' | 'kick'
let base=+volEl.value;   // volume slider
let duck=1;              // programmatic ducking (hourly announcement)

function ui(state){      // 'idle' | 'loading' | 'playing' | 'paused'
  const on=state==='playing';
  pp.textContent=on?'⏸ Pause':'▶ Play';
  $('#eq').classList.toggle('on',on);
  vizSet(on);
  if(state==='loading')setStat('Loading live…');
  else if(on)setStat('Live');
  else if(state==='paused')setStat('Paused');
  else setStat('Ready');
  if('mediaSession' in navigator){try{navigator.mediaSession.playbackState=on?'playing':'paused'}catch(e){}}
}
function setLivePill(){liveEl.textContent=mode==='kick'?'LIVE':'24/7 RADIO'}
function setCredit(t){
  if(!t){creditEl.hidden=true;return}
  creditEl.hidden=false;creditEl.textContent='♪ via '+(t.provider||'Audius');
  if(t.link){creditEl.href=t.link}else{creditEl.removeAttribute('href')}
}
function mediaSession(title,artist,art_){
  if(!('mediaSession' in navigator))return;
  try{
    navigator.mediaSession.metadata=new MediaMetadata({title:title,artist:artist,album:CHANNEL.name,
      artwork:art_?[{src:art_,sizes:'480x480'}]:[{src:'logo.svg',sizes:'512x512',type:'image/svg+xml'}]});
    navigator.mediaSession.setActionHandler('play',()=>{if(!want)toggle()});
    navigator.mediaSession.setActionHandler('pause',()=>{if(want)toggle()});
  }catch(e){}
}
const SHOW_TRACK=!!CFG.showTrackInfo;      // song name / artist / credit are hidden unless enabled in config.js
function showTrack(t){
  vizTrack(t);                                // the bars still follow the music
  if(SHOW_TRACK){
    $('#ct').textContent=t.title+' — '+t.artist;
    setCredit(t);mediaSession(t.title,t.artist,t.art);
    document.title=t.title+' · '+CHANNEL.name;
  }else{
    mediaSession(CHANNEL.name,CHANNEL.tagline);
  }
}
function showIdleText(){
  $('#ct').textContent=CHANNEL.tagline;
  setCredit(null);document.title=CHANNEL.name;
}

/* ═══════ PLAYLIST + UTC SYNC ═══════ */
let PL=[],total=0,curIdx=-1,listSig='';
function setPlaylist(arr){
  PL=Array.isArray(arr)?arr.filter(t=>t&&t.url&&t.end>t.start):[];
  total=PL.length?PL[PL.length-1].end:0;
  listSig=PL.length+':'+total+':'+(PL[0]&&PL[0].id)+':'+(PL.length&&PL[PL.length-1].id);
}
setPlaylist(typeof RADIO_PLAYLIST!=='undefined'?RADIO_PLAYLIST:[]);

function syncSecond(){           // seconds on the shared UTC clock (ms precision)
  const d=new Date();
  const s=d.getUTCHours()*3600+d.getUTCMinutes()*60+d.getUTCSeconds()+d.getUTCMilliseconds()/1000;
  return total>0?s%total:0;
}
function rel(s,start){           // seconds since `start` on the wrapping clock; negative = not started yet
  let d=s-start;
  if(total>0){if(d<-total/2)d+=total;else if(d>total/2)d-=total}
  return d;
}
function locate(sec){let lo=0,hi=PL.length-1;while(lo<hi){const m=(lo+hi+1)>>1;if(PL[m].start<=sec)lo=m;else hi=m-1}return lo}
function offsetFor(i){const s=syncSecond(),t=PL[i];return s>=t.start&&s<t.end?s-t.start:0}

/* First deploy / empty file: build a playlist in the browser from Audius charts so music plays at once. */
async function ensurePlaylist(){
  if(PL.length)return true;
  if(!window.PlaylistCore||!CFG.audius)return false;
  setStat('Loading live…');
  try{
    const getJson=u=>fetch(u).then(r=>r.ok?r.json():Promise.reject(new Error('HTTP '+r.status)));
    const pool=PlaylistCore.dedupe(await PlaylistCore.collectAudius(CFG,getJson,{genres:(CFG.audius.genres||[]).slice(0,12),times:['allTime'],searches:[],concurrency:6}));
    if(pool.length<20)return false;
    const day=new Date().toISOString().slice(0,10);   // same seed for everyone on the same UTC day
    setPlaylist(PlaylistCore.buildSchedule(pool,{xf:XF,target:CFG.localPlaylistSeconds||36000,rng:PlaylistCore.mulberry32(PlaylistCore.seedFrom(day))}));
  }catch(e){}
  return PL.length>0;
}
async function refreshPlaylist(){   // pick up the new daily file without a reload
  try{
    const r=await fetch('radio-playlist.js?t='+Date.now(),{cache:'no-store'});if(!r.ok)return;
    const m=(await r.text()).match(/RADIO_PLAYLIST\s*=\s*(\[[\s\S]*\])\s*;?\s*$/);if(!m)return;
    const arr=JSON.parse(m[1]);if(!Array.isArray(arr)||!arr.length)return;
    const old=listSig,cur=PL[curIdx]&&PL[curIdx].id;
    setPlaylist(arr);if(listSig===old)return;
    if(want&&mode==='radio'&&src==='music'){const i=locate(syncSecond());if(PL[i].id!==cur)loadTrack(i,offsetFor(i));else curIdx=i}
  }catch(e){}
}
setInterval(refreshPlaylist,10*60*1000);

/* ═══════ MUSIC DECKS (two <audio> elements, Live-DJ crossfade on the UTC clock) ═══════ */
const decks=[new Audio(),new Audio()];
let act=0,pre=null,preSkip=0,fade=null,skips=0,wd=null,wdExt=false,retryT=null;
const canVol=(()=>{try{const a=new Audio();a.volume=.5;return a.volume===.5}catch(e){return false}})();  // iOS ignores .volume
const isIOS=/iPad|iPhone|iPod/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
const vol=v=>Math.max(0,Math.min(1,v));
const setV=(i,f)=>{try{decks[i].volume=vol(f*base*duck)}catch(e){}};   // f = 0..1 mix level of that deck

decks.forEach((d,i)=>{
  d.preload='auto';d.setAttribute('playsinline','');d._seek=0;
  d.addEventListener('loadedmetadata',()=>{if(d._seek>1){try{d.currentTime=d._seek}catch(e){}}d._seek=0});
  d.addEventListener('canplay',()=>{if(pre&&pre.i===i)pre.ready=true});
  d.addEventListener('playing',()=>{
    if(i!==act||src!=='music')return;
    clearWd();skips=0;
    if(!want){d.pause();return}
    ui('playing');
  });
  d.addEventListener('waiting',()=>{if(i===act&&want&&src==='music'&&!fade)ui('loading')});
  d.addEventListener('ended',()=>onEnded(i));
  d.addEventListener('error',()=>{
    if(!d.getAttribute('src'))return;                     // we just cleared it ourselves
    if(i===act&&src==='music')skipTrack();
    else if(pre&&pre.i===i){pre=null;preSkip++}           // unplayable next song: pre-cue the one after
  });
});

/* ═══════ BEAT BARS ═══════
   Real music analysis when the browser may read the audio (a silent, muted copy of the song feeds an analyser —
   your listening audio is never routed through it, so background play is unaffected). If that is not possible
   (blocked, iOS, data saver, Kick video) the bars follow a tempo-locked beat model instead. */
const eqEl=$('#eq'),eqBars=[...eqEl.children];eqEl.classList.add('js');
let vizOn=false,vizRaf=0,vizLast=0,vizSeed=0,vizBpm=120;const lv36=new Array(36).fill(0);
const AN={el:null,ctx:null,an:null,data:null,bad:0,off:false,okAt:0,seek:0,lastSync:0};
(function(){const C=window.AudioContext||window.webkitAudioContext,c=navigator.connection;
  AN.off=!C||isIOS||!!(c&&(c.saveData||/(^|-)[23]g$/.test(c.effectiveType||'')));})();

function vizTrack(t){let h=0;const id=String(t.id);for(let k=0;k<id.length;k++)h=(h*31+id.charCodeAt(k))|0;vizSeed=(Math.abs(h)%1000)/1000;vizBpm=92+Math.round(vizSeed*40)}
function anInit(){
  if(AN.off)return;
  if(AN.el){if(AN.ctx&&AN.ctx.state==='suspended')AN.ctx.resume();return}
  try{
    const C=window.AudioContext||window.webkitAudioContext;AN.ctx=new C();
    AN.el=new Audio();AN.el.crossOrigin='anonymous';AN.el.preload='auto';AN.el.setAttribute('playsinline','');
    const node=AN.ctx.createMediaElementSource(AN.el);AN.an=AN.ctx.createAnalyser();AN.an.fftSize=256;AN.an.smoothingTimeConstant=.55;
    AN.data=new Uint8Array(AN.an.frequencyBinCount);
    const mute=AN.ctx.createGain();mute.gain.value=0;node.connect(AN.an);AN.an.connect(mute);mute.connect(AN.ctx.destination);
    AN.el.addEventListener('loadedmetadata',()=>{if(AN.seek>1){try{AN.el.currentTime=AN.seek}catch(e){}}AN.seek=0});
    AN.el.addEventListener('playing',()=>{AN.bad=0});
    AN.el.addEventListener('error',()=>{if(AN.el.getAttribute('src')&&++AN.bad>=2)anOff()});   // CORS blocked / unreachable -> beat model
    if(AN.ctx.state==='suspended')AN.ctx.resume();
  }catch(e){anOff()}
}
function anOff(){AN.off=true;try{AN.el.pause();AN.el.removeAttribute('src')}catch(e){}}
function anStop(){try{if(AN.el){AN.el.pause();AN.okAt=0}}catch(e){}}
function anFollow(t,off){
  if(AN.off||!AN.el||!t||document.hidden)return;
  try{
    AN.el.pause();AN.seek=off||0;
    AN.el.src=t.url+(t.provider==='Audius'?'&skip_play_count=true':'');AN.el.load();
    const p=AN.el.play();if(p&&p.catch)p.catch(()=>{});
  }catch(e){}
}
function realLevels(n){                    // log-spaced bands from the analyser; null when there is no live signal
  if(AN.off||!AN.el||AN.el.paused||AN.el.readyState<3||!AN.ctx||AN.ctx.state!=='running'||src!=='music')return null;
  AN.an.getByteFrequencyData(AN.data);let sum=0;for(let k=0;k<AN.data.length;k++)sum+=AN.data[k];
  const now=Date.now();if(sum>0)AN.okAt=now;
  if(now-AN.okAt>2500)return null;
  const out=[],top=Math.min(100,AN.data.length-1);
  for(let i=0;i<n;i++){
    const lo=Math.max(1,Math.floor(Math.pow(top,i/n))),hi=Math.max(lo+1,Math.floor(Math.pow(top,(i+1)/n)));
    let a=0,c=0;for(let k=lo;k<=hi&&k<AN.data.length;k++){a+=AN.data[k];c++}
    out.push(Math.min(1,Math.pow((a/Math.max(1,c))/255,1.15)*1.3));
  }
  // keep the AN copy locked to the song you hear
  const d=decks[act];if(!d.paused&&now-AN.lastSync>4000&&Math.abs(AN.el.currentTime-d.currentTime)>.5){AN.lastSync=now;try{AN.el.currentTime=d.currentTime}catch(e){}}
  return out;
}
function simLevels(n){                    // tempo-locked beat model (same pulse for every listener: UTC clock)
  const t=Date.now()/1000,beat=t*vizBpm/60,kick=Math.exp(-(beat%1)*4.5)*(Math.floor(beat)%4===0?1:.82),hat=Math.exp(-((beat*2)%1)*7)*.7,swell=.78+.22*Math.sin(t*.21+vizSeed*6.28),out=[];
  for(let i=0;i<n;i++){
    const x=i/(n-1),wob=.5+.5*Math.sin(t*(1.3+i*.37)+i*1.7)*Math.sin(t*(.9+i*.11)+vizSeed*9),low=Math.exp(-x*4)*kick,mid=Math.exp(-Math.pow((x-.45)/.25,2))*(.45+.4*kick),high=x*hat;
    out.push(Math.max(0,Math.min(1,(.12+.55*low+.45*mid*wob+.5*high*(.4+wob)+.12*wob)*swell)));
  }
  return out;
}
function vizSet(on){vizOn=!!on;if(vizOn&&!vizRaf&&!document.hidden){vizLast=performance.now();vizRaf=requestAnimationFrame(vizFrame)}}
function vizFrame(ts){
  vizRaf=0;if(document.hidden)return;
  const dt=Math.min(.1,(ts-vizLast)/1000||.016);vizLast=ts;
  const tgt=vizOn?(realLevels(36)||simLevels(36).map(v=>Math.min(1,v*1.7))):null;let moving=false;
  for(let i=0;i<36;i++){
    const t=tgt?tgt[i]:0,a=t>lv36[i]?.5:.14;
    lv36[i]+=(t-lv36[i])*(1-Math.pow(1-a,dt*60));if(lv36[i]>.01)moving=true;else lv36[i]=0;
  }
  const g=[0,1,2,3,4].map(k=>{let s=0;for(let i=k*7;i<k*7+7;i++)s+=lv36[i];return Math.min(1,s/7*1.15)});   // 5 hero bars = 5 frequency groups
  eqBars.forEach((b,k)=>{b.style.height=(6+g[k]*20)+'px';b.style.opacity=(.4+.6*g[k]).toFixed(2)});
  if(vizOn||moving)vizRaf=requestAnimationFrame(vizFrame);
}
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&vizOn)vizSet(true)});

function prime(i,t,off){
  const d=decks[i];
  d.pause();d._seek=off||0;d.src=t.url;d.load();
}
function play(i){
  const p=decks[i].play();
  if(p&&p.catch)p.catch(err=>{
    if(err&&err.name==='NotAllowedError'){want=false;stopMusic();ui('paused');toast('Tap play to start the radio.')}
    else if(i===act&&src==='music')skipTrack();
  });
}
function clearWd(){if(wd){clearTimeout(wd);wd=null}}
function armWd(){
  clearWd();wdExt=false;
  const check=()=>{
    wd=null;
    if(!want||mode!=='radio'||src!=='music')return;
    const d=decks[act];
    if(!d.paused&&d.readyState>=3)return;                  // playing fine
    if(!wdExt&&d.readyState>=1){wdExt=true;wd=setTimeout(check,8000);return}   // slow connection: one more grace period
    skipTrack();
  };
  wd=setTimeout(check,8000);
}
function stopFade(){if(fade){clearInterval(fade.timer);fade=null}}

function loadTrack(idx,off){              // hard (re)sync: Play pressed, error skip, schedule change
  if(!PL.length)return;
  idx=mod(idx,PL.length);let t=PL[idx];
  if(off>t.end-t.start-4){idx=mod(idx+1,PL.length);t=PL[idx];off=0}
  stopFade();pre=null;preSkip=0;
  const o=1-act;try{decks[o].pause();decks[o].removeAttribute('src');decks[o].load()}catch(e){}
  curIdx=idx;src='music';ui('loading');showTrack(t);
  setV(act,1);prime(act,t,Math.floor(off));play(act);armWd();anFollow(t,Math.floor(off));
}
function startMusic(){
  const i=locate(syncSecond());loadTrack(i,offsetFor(i));
}
function skipTrack(){
  if(!want||mode!=='radio'||src!=='music'||!PL.length)return;
  skips++;clearWd();
  if(skips>MAX_SKIPS){skips=0;useBackup();return}
  const n=mod(curIdx+1,PL.length);loadTrack(n,offsetFor(n));
}
function useBackup(){             // too many songs failed in a row
  ui('loading');toast('Music is not reachable right now. Retrying…');
  retryT=setTimeout(()=>{retryT=null;if(want&&mode==='radio')startMusic()},60000);
}
function stopMusic(){
  anStop();clearWd();stopFade();pre=null;preSkip=0;
  if(retryT){clearTimeout(retryT);retryT=null}
  decks.forEach(d=>{try{d.pause()}catch(e){}});
}

/* PRE-CUE: silently buffer the next UTC-scheduled song on the standby deck */
function startPre(){
  if(pre||!PL.length)return;
  const idx=mod(curIdx+1+preSkip,PL.length),i=1-act;
  pre={idx,i,ready:false};
  setV(i,0);prime(i,PL[idx],0);
}
/* CROSSFADE: outgoing fades down while the incoming fades up (equal power) */
function startFade(out,inn,sec){
  stopFade();
  const t0=Date.now(),len=Math.max(300,sec*1000);
  fade={out,inn};
  fade.timer=setInterval(()=>{
    const p=Math.min(1,(Date.now()-t0)/len);
    setV(out,Math.cos(p*Math.PI/2));setV(inn,Math.sin(p*Math.PI/2));
    if(p>=1){stopFade();try{decks[out].pause()}catch(e){}setV(act,1)}
  },80);
}
function crossfade(s){
  if(fade||mode!=='radio'||!want||!PL.length)return;
  const cur=PL[curIdx],idx=pre?pre.idx:mod(curIdx+1+preSkip,PL.length),t=PL[idx];
  const off=Math.max(0,rel(s,t.start));                      // exact UTC position inside the incoming song
  const len=Math.min(XF,Math.max(.5,cur.end-s));
  const i=1-act,out=act;
  if(!pre||pre.i!==i)prime(i,t,off);
  else if(off>1){try{decks[i].currentTime=off}catch(e){}}
  setV(i,canVol?0:1);play(i);
  act=i;curIdx=idx;pre=null;preSkip=0;showTrack(t);armWd();anFollow(t,off);
  if(canVol)startFade(out,i,len);else decks[out].pause();   // iOS: no volume control -> clean cut
}
function onEnded(i){              // safety net if the crossfade did not run
  if(i!==act||src!=='music'||!want||!PL.length||fade)return;
  const endedId=PL[curIdx]&&PL[curIdx].id;let idx=locate(syncSecond());
  if(PL[idx].id===endedId){idx=mod(idx+1,PL.length);loadTrack(idx,0)}else loadTrack(idx,offsetFor(idx));
}
/* 5x per second: pre-cue, crossfade on the UTC clock, nudge against browser/OS pauses */
let lastNudge=0;
setInterval(()=>{
  if(!want||mode!=='radio'||src!=='music'||!PL.length)return;
  const d=decks[act];
  if(d.paused&&d.getAttribute('src')&&!fade){const n=Date.now();if(n-lastNudge>1000){lastNudge=n;d.play().catch(()=>{})}return}
  const cur=PL[curIdx];if(!cur||d.paused)return;
  const s=syncSecond(),remaining=(cur.end-cur.start)-rel(s,cur.start);
  const next=PL[mod(curIdx+1+preSkip,PL.length)];
  if(!pre&&!fade&&preSkip<5&&remaining<=PRE_CUE)startPre();
  if(!fade&&(rel(s,next.start)>=0||remaining<=XF))crossfade(s);
},200);

/* iOS only: unlock both <audio> elements inside the tap so later programmatic plays are allowed */
let SILENT='';
function silentWav(){
  if(SILENT)return SILENT;
  const sr=8000,n=sr*10,b=new ArrayBuffer(44+n*2),v=new DataView(b),w=(o,s)=>{for(let k=0;k<s.length;k++)v.setUint8(o+k,s.charCodeAt(k))};
  w(0,'RIFF');v.setUint32(4,36+n*2,true);w(8,'WAVE');w(12,'fmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);
  v.setUint32(24,sr,true);v.setUint32(28,sr*2,true);v.setUint16(32,2,true);v.setUint16(34,16,true);w(36,'data');v.setUint32(40,n*2,true);
  return SILENT=URL.createObjectURL(new Blob([b],{type:'audio/wav'}));
}
function unlockDecks(){
  if(!isIOS)return Promise.resolve();
  return Promise.all(decks.map(d=>{d.src=silentWav();d.muted=true;const p=d.play();
    return (p&&p.then?p.then(()=>{d.pause()}):Promise.resolve()).catch(()=>{}).then(()=>{d.muted=false;d.removeAttribute('src')})}));
}

function applyVol(){
  if(src==='music'&&!fade)setV(act,1);
}

/* ═══════ KICK LIVE — Kick's normal player, hidden: you only LISTEN ═══════
   Kick's own player runs inside an invisible frame (nothing is ever shown). A silent looping <audio>
   keeps the page's media session alive, so the lock-screen play/pause buttons and background playback work. */
const kickBox=$('#kick-audio');
let kickFrame=null,keeper=null;
function kickUser(v){
  v=String(v||'').trim();if(!v)return'';
  try{if(/^https?:\/\//i.test(v)||/kick\.com\//i.test(v)){const u=new URL(/^https?:/i.test(v)?v:'https://'+v);return(u.pathname.split('/').filter(Boolean)[0]||'').trim()}}catch(e){}
  return v.replace(/^@/,'').split('/')[0].trim();
}
const KICK=kickUser(CFG.kickChannel),KICK_OK=!!KICK&&KICK!=='mykickchannel';
let kickLive=false,kickWarned=false,detectOK=null,kickManual=false;   // detectOK: null = unknown, true = Kick status readable, false = blocked
const kickEmbedUrl=()=>'https://player.kick.com/'+encodeURIComponent(KICK)+'?autoplay=true&muted=false';

function keeperOn(){
  try{
    if(!keeper){keeper=new Audio(silentWav());keeper.loop=true;keeper.setAttribute('playsinline','')}
    const p=keeper.play();if(p&&p.catch)p.catch(()=>{});
  }catch(e){}
}
function keeperOff(){try{if(keeper)keeper.pause()}catch(e){}}
function stopKickFrame(){if(kickFrame){kickFrame.src='about:blank';kickFrame.remove();kickFrame=null}}
function startKick(){
  src='kick';ui('loading');mediaSession(CHANNEL.name,CHANNEL.tagline);keeperOn();
  stopKickFrame();
  kickFrame=el('iframe');kickFrame.title='Live audio';
  kickFrame.setAttribute('allow','autoplay; encrypted-media');
  kickFrame.addEventListener('load',()=>{if(want&&mode==='kick')ui('playing')});   // the player is cross-origin: "loaded" is the best signal we get
  kickFrame.src=kickEmbedUrl();kickBox.appendChild(kickFrame);
}
function showLiveBtn(on){vb.hidden=!on;vb.textContent=mode==='kick'&&kickManual?'Back to music':'Listen live'}

/* Where "is the channel live?" can come from (first that answers wins):
   1) kickStatusUrl  — your own tiny Cloudflare Worker (see README). Reliable.
   2) Kick's website API, directly or through kickApiProxies — usually blocked by Cloudflare/CORS. */
function kickUrls(){
  const target='https://kick.com/api/v2/channels/'+encodeURIComponent(KICK),urls=[target];
  (CFG.kickApiProxies||[]).forEach(p=>urls.push(p.indexOf('{url}')>-1?p.replace('{url}',encodeURIComponent(target)):p+encodeURIComponent(target)));
  return urls;
}
async function kickStatus(){
  if(CFG.kickStatusUrl){
    try{
      const u=CFG.kickStatusUrl+(CFG.kickStatusUrl.indexOf('?')>-1?'&':'?')+'slug='+encodeURIComponent(KICK);
      const r=await fetch(u,{cache:'no-store'});
      if(r.ok){const d=await r.json();if(d&&typeof d.live==='boolean')return{live:d.live}}
    }catch(e){}
  }
  for(const u of kickUrls()){
    try{
      const r=await fetch(u,{headers:{Accept:'application/json'},cache:'no-store'});if(!r.ok)continue;
      const d=await r.json();if(!d||typeof d!=='object'||!('livestream' in d))continue;
      return{live:d.livestream!==null&&d.livestream!==undefined};
    }catch(e){}
  }
  return null;
}
async function checkKick(){
  if(!KICK_OK)return;                                  // placeholder channel: nothing to check
  const s=await kickStatus();
  if(!s){                                              // blocked: keep the music going and offer a manual "Listen live"
    if(detectOK!==true){detectOK=false;showLiveBtn(true)}
    if(!kickWarned){kickWarned=true;console.warn('[radio] Kick live status is not reachable from the browser (Cloudflare/CORS). Set kickStatusUrl in config.js (see README). Until then the "Listen live" button switches to Kick by hand.')}
    return;
  }
  detectOK=true;
  if(s.live&&!kickLive){kickLive=true;if(mode==='kick'){kickManual=false;ui(want?'playing':'paused')}else enterKick()}
  else if(!s.live&&kickLive){kickLive=false;leaveKick()}
  if(!s.live&&mode==='radio')showLiveBtn(false);       // detection works: no button, the switch is automatic
}
function enterKick(manual){
  mode='kick';stopMusic();setLivePill();showIdleText();showLiveBtn(false);
  if(manual){kickManual=true;want=true;showLiveBtn(true)}   // the viewer asked for it: start now (inside their tap)
  if(want)startKick();else ui('paused');
}
function leaveKick(){
  mode='radio';kickManual=false;stopKickFrame();keeperOff();setLivePill();showIdleText();
  showLiveBtn(detectOK===false&&KICK_OK);              // status unreadable: keep offering the manual switch
  if(want){ui('loading');startCurrent()}else ui('paused');
}

/* ═══════ PLAY / PAUSE ═══════ */
async function startCurrent(){
  if(mode==='kick'){startKick();return}
  if(!PL.length)await ensurePlaylist();
  if(!want)return;
  if(PL.length){startMusic();return}
  want=false;ui('idle');toast('Couldn’t load the music right now. Please try again.');
}
async function toggle(){
  if(want){
    want=false;endDuck();
    if(mode==='kick'){stopKickFrame();keeperOff()}
    stopMusic();ui('paused');return;
  }
  want=true;ui('loading');
  anInit();                       // inside the tap: allowed to start audio analysis
  await unlockDecks();
  startCurrent();
}
pp.onclick=toggle;
vb.onclick=()=>{
  if(mode==='kick'&&kickManual){leaveKick();return}                       // back to the music
  if(mode==='radio'&&KICK_OK)enterKick(true);                            // no live detection: listen to Kick by hand
};
volEl.oninput=e=>{base=+e.target.value;applyVol()};   // music volume (Kick's own player cannot be controlled from outside)
/* keep playing in the background: if the browser pauses when the screen is hidden, resume */
document.addEventListener('visibilitychange',()=>{
  if(!want)return;
  if(mode==='kick'){keeperOn();return}
  if(src==='music'){const d=decks[act];if(d.paused&&d.getAttribute('src'))d.play().catch(()=>{})}
});

/* ═══════ HOURLY LOCAL-TIME ANNOUNCEMENT (Web Speech API) ═══════ */
let duckT=null,lastKey='';
function endDuck(){if(duckT){clearTimeout(duckT);duckT=null}duck=1;applyVol()}
function announce(now){
  if(!('speechSynthesis' in window)||typeof SpeechSynthesisUtterance==='undefined')return;
  const h=now.getHours(),text='You are listening to '+CHANNEL.name+'. The time is now '+(h%12||12)+':00 '+(h>=12?'PM':'AM')+'.';
  let done=false;const finish=()=>{if(done)return;done=true;endDuck()};
  try{
    speechSynthesis.cancel();const u=new SpeechSynthesisUtterance(text);u.lang='en-US';u.onend=finish;u.onerror=finish;
    duck=.15;applyVol();duckT=setTimeout(finish,6000);speechSynthesis.speak(u);   // 6 s safety net for mobile browsers
  }catch(e){finish()}
}
const musicPlaying=()=>src==='music'&&!decks[act].paused&&decks[act].readyState>=3;

/* ═══════ CLOCK (header) + ticks ═══════ */
function tick(){
  const n=new Date(),p=x=>('0'+x).slice(-2);
  clockEl.textContent=p(n.getHours())+':'+p(n.getMinutes())+':'+p(n.getSeconds());
  if(n.getMinutes()===0&&n.getSeconds()===0){
    const k=n.getFullYear()+'-'+n.getMonth()+'-'+n.getDate()+'-'+n.getHours();
    if(k!==lastKey&&mode==='radio'&&want&&musicPlaying()){lastKey=k;announce(n)}
  }
  if(n.getUTCDate()!==lastDay){lastDay=n.getUTCDate();refreshPlaylist()}
}
let lastDay=new Date().getUTCDate();
setInterval(tick,500);tick();

/* ═══════ INIT ═══════ */
setLivePill();showLiveBtn(false);creditEl.hidden=true;
checkKick();setInterval(checkKick,Math.max(10,Number(CFG.liveCheckIntervalSeconds)||30)*1000);
if(!PL.length)refreshPlaylist();
