// QUEEN'S CASTLE - game server. Hands out index.html, checks and passes on every move, and plays the computer queens.
// The rules are read out of index.html, so there is only one copy of them.
const http=require('http'),fs=require('fs'),path=require('path'),crypto=require('crypto'),zlib=require('zlib');
const PORT=process.env.PORT||3000;
const PAGE=fs.readFileSync(path.join(__dirname,'index.html')),PAGEZ=zlib.gzipSync(PAGE),ETAG='"'+crypto.createHash('md5').update(PAGE).digest('hex')+'"';
const F=(()=>{const s=PAGE.toString('utf8'),a=s.indexOf('const F = (() => {'),b=s.indexOf("if (typeof module !== 'undefined')");return new Function(s.slice(a,b)+';return F')()})();
const QUEENS=9,HUES=10,LEVELS=['easy','medium','hard'],DAY=864e5;
const rooms=new Map();
const rid=()=>crypto.randomBytes(12).toString('hex');
const int=(v,a,b)=>Number.isInteger(v)&&v>=a&&v<=b;

/* ---------- a game ---------- */
function newCode(){
 if(rooms.size>4000){const old=[...rooms.values()].filter(r=>!r.seats.some(s=>s.live)).sort((a,b)=>a.used-b.used)[0];if(old)drop(old)}
 let c;do c=String(crypto.randomInt(1000,10000));while(rooms.has(c));return c;
}
function drop(r){clearTimeout(r.timer);rooms.delete(r.code)}
const seat=()=>({token:'',taken:false,ready:false,face:-1,hue:-1,again:false,live:null,seen:0});
function begin(r){
 // the two friends always start on opposite sides (4 points of the star apart, the most there is), computer queens fill the rest.
 // the first place always starts, and the places are turned round at random, so who goes first is random
 const n=2+r.comps.length,mix=a=>{for(let i=a.length-1;i>0;i--){const j=crypto.randomInt(i+1);[a[i],a[j]]=[a[j],a[i]]}return a};
 let corners=n===3?[0,4,6]:F.cornersFor(n);const k=crypto.randomInt(n);corners=corners.slice(k).concat(corners.slice(0,k));
 const pairs=[];corners.forEach((a,i)=>corners.forEach((b,j)=>{if((b-a+9)%9===4)pairs.push([i,j])}));
 const two=mix(pairs[crypto.randomInt(pairs.length)]),others=mix(r.comps.map((_,i)=>i+2)),sides=corners.map((_,i)=>i===two[0]?0:i===two[1]?1:others.pop());
 const f=r.seats.map(s=>s.face),h=r.seats.map(s=>s.hue);
 for(let i=0;f.length<n;i++)if(!f.includes(i))f.push(i);
 for(let i=0;h.length<n;i++)if(!h.includes(i))h.push(i);
 r.sides=sides;r.face=sides.map(x=>f[x]);r.hue=sides.map(x=>h[x]);
 r.S=F.newGame({version:r.version,players:n,queen:r.version==='generals'?5:3,run:'free',tower:r.tower,corners});
 r.ev=[];r.last=[];r.phase='play';r.n++;r.seats.forEach(s=>s.again=false);
}
function turn(r,mv){
 let e=null;
 if(mv){e=F.apply(r.S,mv);r.last=[mv.from,mv.to];if(e.fled!==undefined)r.last.push(e.fled)}
 const nx=F.next(r.S);r.ev.push({e,nx});r.ev=r.ev.slice(-30);r.n++;
}
/* computer queens, at the same pace as the one-player game; they wait while nobody is looking */
function run(r){
 clearTimeout(r.timer);r.timer=null;
 if(r.phase!=='play'||r.S.winner>=0||r.sides[r.S.turn]<2||!r.seats.some(s=>s.live))return;
 r.timer=setTimeout(()=>{turn(r,F.think(r.S,r.comps[r.sides[r.S.turn]-2]));tell(r)},r.seats.some((_,i)=>r.S.alive[r.sides.indexOf(i)])?650:250);
}
function save(r){return{id:r.id,code:r.code,n:r.n,phase:r.phase,version:r.version,tower:r.tower,comps:r.comps,S:r.S,sides:r.sides,face:r.face,hue:r.hue,ev:r.ev,last:r.last,
 seats:r.seats.map(s=>({taken:s.taken,ready:s.ready,face:s.face,hue:s.hue,again:s.again}))}}
function tell(r){
 const v=save(r);v.seats.forEach((s,i)=>s.on=!!r.seats[i].live);
 const m='data: '+JSON.stringify(v)+'\n\n';for(const s of r.seats)if(s.live)s.live.write(m);
 run(r);
}

/* ---------- a game brought back from a player's own copy, if the server was restarted ---------- */
function restore(code,v){
 const arr=(a,n,lo,hi)=>Array.isArray(a)&&a.length===n&&a.every(x=>int(x,lo,hi));
 if(!v||v.code!==code||typeof v.id!=='string'||!/^[0-9a-f]{24}$/.test(v.id)||!int(v.n,0,1e7)||!['wait','play'].includes(v.phase)||!['pawns','generals'].includes(v.version)||![0,5,10].includes(v.tower))return null;
 if(!Array.isArray(v.comps)||v.comps.length>7||!v.comps.every(l=>LEVELS.includes(l))||!Array.isArray(v.seats)||v.seats.length!==2)return null;
 const n=2+v.comps.length,r={id:v.id,code,n:v.n,phase:v.phase,version:v.version,tower:v.tower,comps:v.comps,S:null,sides:null,face:null,hue:null,ev:[],last:[],used:Date.now(),timer:null,seats:[]};
 for(const s of v.seats){if(!s||!int(s.face,-1,QUEENS-1)||!int(s.hue,-1,HUES-1))return null;r.seats.push(Object.assign(seat(),{token:s.taken?null:'',taken:!!s.taken,ready:!!s.ready,face:s.face,hue:s.hue,again:!!s.again}))}
 if(v.phase==='play'){
  const S=v.S,N=F.N;
  if(!S||!arr(S.own,N,-1,n-1)||!arr(S.p,N,0,9999)||!arr(S.g,N,0,99)||!arr(S.q,N,0,1)||!Array.isArray(S.alive)||S.alive.length!==n||!int(S.turn,0,n-1)||!int(S.round,1,1e6)||!int(S.winner,-1,n-1)||!arr(S.tw,n,0,1e6))return null;
  if(!arr(v.sides,n,0,n-1)||new Set(v.sides).size!==n||!arr(v.face,n,0,QUEENS-1)||!arr(v.hue,n,0,HUES-1)||!Array.isArray(v.last)||!v.last.every(x=>int(x,0,N-1)))return null;
  r.S=F.newGame({version:v.version,players:n,queen:v.version==='generals'?5:3,run:'free',tower:v.tower});
  for(const k of['own','p','g','q','turn','round','winner','tw'])r.S[k]=S[k];r.S.alive=S.alive.map(Boolean);
  r.sides=v.sides;r.face=v.face;r.hue=v.hue;r.last=v.last.slice(0,3);
  r.ev=(Array.isArray(v.ev)?v.ev:[]).slice(-30).filter(x=>x&&typeof x==='object');
 }
 return r;
}

/* ---------- what a player can ask for ---------- */
const no=m=>({err:m});
const api={
 create(b){
  if(!['pawns','generals'].includes(b.version)||![0,5,10].includes(b.tower)||!int(b.face,0,QUEENS-1)||!int(b.hue,0,HUES-1)||!Array.isArray(b.comps)||b.comps.length>7||!b.comps.every(l=>LEVELS.includes(l)))return no('THAT DID NOT WORK. TRY AGAIN.');
  const code=newCode(),r={id:rid(),code,n:0,phase:'wait',version:b.version,tower:b.tower,comps:b.comps,S:null,sides:null,face:null,hue:null,ev:[],last:[],used:Date.now(),timer:null,seats:[seat(),seat()]};
  Object.assign(r.seats[0],{token:rid(),taken:true,ready:true,face:b.face,hue:b.hue});rooms.set(code,r);
  return{code,seat:0,token:r.seats[0].token,id:r.id};
 },
 /* b.tab = the pass this very tab was using; b.mine = passes this browser has kept for this code; b.pick = the answer to "which one are you?" */
 join(b){
  const code=String(b.code||'');let r=rooms.get(code);
  if(b.save){const v=restore(code,b.save);
   if(v&&(!r||(r.id===v.id&&v.n>r.n&&r.seats.some(s=>s.token===null)))){if(r){v.seats.forEach((s,i)=>{if(r.seats[i].token){s.token=r.seats[i].token;s.live=r.seats[i].live;s.seen=r.seats[i].seen}});clearTimeout(r.timer)}rooms.set(code,r=v)}}
  if(!r)return no('NO GAME WITH THAT CODE. CHECK THE NUMBERS WITH YOUR FRIEND.');
  r.used=Date.now();
  const has=(k,i)=>k&&k.id===r.id&&k.seat===i&&typeof k.token==='string'&&/^[0-9a-f]{24}$/.test(k.token)&&(r.seats[i].token===k.token||(r.seats[i].taken&&r.seats[i].token===null));
  const give=(i,k)=>{const s=r.seats[i];if(k)s.token=k.token;else if(!s.token)s.token=rid();s.taken=true;return{code,seat:i,token:s.token,id:r.id}};
  const mine=Array.isArray(b.mine)?b.mine.slice(0,4):[],key=i=>mine.find(k=>has(k,i));
  for(const i of[0,1])if(has(b.tab,i))return give(i,b.tab);
  const known=[0,1].filter(key),off=known.filter(i=>!r.seats[i].live),free=[0,1].filter(i=>!r.seats[i].taken),away=[0,1].filter(i=>r.seats[i].taken&&!r.seats[i].live);
  let can;
  if(off.length)can=off;
  else if(free.length)can=[...known,...free];
  else can=away.length?away:known;
  if(!can.length)return no('THAT GAME ALREADY HAS TWO PLAYERS.');
  if(can.length===1)return give(can[0],key(can[0]));
  if(can.includes(b.pick))return give(b.pick,key(b.pick));
  return{which:can.map(i=>({seat:i,face:r.seats[i].face,free:!r.seats[i].taken}))};
 },
 ready(b,r,i){
  const o=r.seats[1-i],s=r.seats[i];if(r.phase!=='wait'||i!==1)return{};
  if(!int(b.face,0,QUEENS-1)||!int(b.hue,0,HUES-1)||b.face===o.face||b.hue===o.hue)return no('YOUR FRIEND HAS THAT ONE. PICK ANOTHER.');
  s.face=b.face;s.hue=b.hue;s.ready=true;r.n++;tell(r);return{};
 },
 start(b,r,i){if(r.phase==='wait'&&i===0&&r.seats[1].ready){begin(r);tell(r)}return{}},
 move(b,r,i){
  const S=r.S,me=r.phase==='play'?r.sides.indexOf(i):-1;
  if(me<0||b.n!==r.n||S.winner>=0||S.turn!==me||!S.alive[me])return{};
  let mv=null;
  if(b.mv){const{from,to,p,g,q}=b.mv;
   if(!int(from,0,F.N-1)||S.own[from]!==me||!int(p,0,S.p[from])||!int(g,0,S.g[from])||!int(q,0,S.q[from])||!(p+g+q))return no('THAT MOVE IS NOT ALLOWED.');
   const R=F.reach(S,from);if(!R.step.includes(to)&&!R.hop.includes(to))return no('THAT MOVE IS NOT ALLOWED.');
   mv={from,to,p,g,q}}
  turn(r,mv);tell(r);return{};
 },
 again(b,r,i){
  if(r.phase!=='play'||(r.S.winner<0&&[0,1].some(x=>r.S.alive[r.sides.indexOf(x)])))return{};
  r.seats[i].again=true;r.n++;if(r.seats.every(s=>s.again))begin(r);tell(r);return{};
 },
 ping(){return{}}
};

/* ---------- web ---------- */
const send=(res,o,c=200)=>{res.writeHead(c,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(o))};
const server=http.createServer((req,res)=>{
 const u=req.url.split('?')[0];
 if(req.method==='GET'&&u==='/live'){                      // the open line that every move comes down
  const q=new URLSearchParams(req.url.split('?')[1]),r=rooms.get(q.get('code')),i=r?r.seats.findIndex(s=>s.token&&s.token===q.get('token')):-1;
  res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-store','X-Accel-Buffering':'no'});
  if(i<0){res.end('event: gone\ndata: 1\n\n');return}
  const s=r.seats[i];if(s.live&&s.live!==res){if(s.key!==q.get('key'))s.live.write('event: moved\ndata: 1\n\n');s.live.end()}
  s.live=res;s.key=q.get('key');s.seen=r.used=Date.now();
  res.on('close',()=>{if(s.live===res){s.live=null;if(rooms.get(r.code)===r)tell(r)}});tell(r);return}
 if(req.method==='GET'||req.method==='HEAD'){
  if(u==='/health'){res.end('ok');return}
  if(u!=='/'&&u!=='/index.html'){res.writeHead(404);res.end();return}
  const h={'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-cache',ETag:ETAG,Vary:'Accept-Encoding'};
  if(req.headers['if-none-match']===ETAG){res.writeHead(304,h);res.end();return}
  const gz=/\bgzip\b/.test(req.headers['accept-encoding']||'');if(gz)h['Content-Encoding']='gzip';
  res.writeHead(200,h);res.end(req.method==='HEAD'?undefined:gz?PAGEZ:PAGE);return}
 if(req.method!=='POST'){res.writeHead(405);res.end();return}
 let t='';req.setEncoding('utf8');req.on('data',d=>{t+=d;if(t.length>60000)req.destroy()});
 req.on('end',()=>{
  try{
   const b=JSON.parse(t),k=u.slice(1);if(!b||typeof b!=='object'||!Object.hasOwn(api,k))return send(res,no('?'),404);
   if(k==='create'||k==='join')return send(res,api[k](b));
   const r=rooms.get(String(b.code)),i=r?r.seats.findIndex(s=>s.token&&s.token===b.token):-1;
   if(i<0)return send(res,{gone:true});
   r.used=r.seats[i].seen=Date.now();send(res,api[k](b,r,i));
  }catch(e){console.error(e);if(!res.headersSent)send(res,no('THAT DID NOT WORK. TRY AGAIN.'),400)}
 });
});
/* keep the lines open, notice dead ones, and clear away games nobody has touched for 30 days */
setInterval(()=>{const now=Date.now();for(const r of rooms.values()){
 for(const s of r.seats)if(s.live){if(now-s.seen>150000){s.live.end();s.live=null;tell(r)}else s.live.write(': \n\n')}
 if(now-r.used>30*DAY&&!r.seats.some(s=>s.live))drop(r)}},20000);
server.listen(PORT,()=>console.log("QUEEN'S CASTLE on port "+PORT));
