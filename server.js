// QUEEN'S CASTLE - game server. Hands out index.html, checks and passes on every move, and plays the computer queens.
// The rules are read out of index.html, so there is only one copy of them.
const http=require('http'),fs=require('fs'),path=require('path'),crypto=require('crypto'),zlib=require('zlib');
const PORT=process.env.PORT||3000,AWAY=+process.env.AWAY_MS||120000;   // how long someone is gone before a computer queen plays for them
const PAGE=fs.readFileSync(path.join(__dirname,'index.html')),PAGEZ=zlib.gzipSync(PAGE),ETAG='"'+crypto.createHash('md5').update(PAGE).digest('hex')+'"';
const F=(()=>{const s=PAGE.toString('utf8'),a=s.indexOf('const F = (() => {'),b=s.indexOf("if (typeof module !== 'undefined')");return new Function(s.slice(a,b)+';return F')()})();
const QUEENS=9,HUES=10,MOST=6,LEVELS=['easy','medium','hard'],DAY=864e5;
const rooms=new Map();
const rid=()=>crypto.randomBytes(12).toString('hex');
const int=(v,a,b)=>Number.isInteger(v)&&v>=a&&v<=b;
const named=(x,i)=>(typeof x==='string'?x:'').slice(0,60).toUpperCase().replace(/[^\p{L}\p{N} .'-]/gu,'').replace(/\s+/g,' ').trim().slice(0,10).trim()||'PLAYER '+(i+1);

/* ---------- a game ---------- */
function newCode(){
 if(rooms.size>4000){const old=[...rooms.values()].filter(r=>!r.seats.some(s=>s.live)).sort((a,b)=>a.used-b.used)[0];if(old)drop(old)}
 let c;do c=String(crypto.randomInt(1000,10000));while(rooms.has(c));return c;
}
function drop(r){clearTimeout(r.timer);rooms.delete(r.code)}
/* a seat is open, a person (taken, and ready once a queen is picked) or a computer queen (comp = how hard) */
const seat=()=>({token:'',taken:false,ready:false,face:-1,hue:-1,name:'',comp:null,again:false,live:null,seen:0,gone:Date.now()});
const isIn=s=>s.taken&&s.ready;
/* r.sides says who sits at each place on the board: a seat number, or (number of seats + n) for the extra computer queens */
const level=(r,w)=>w<r.seats.length?r.seats[w].comp:r.comps[w-r.seats.length];
const people=r=>r.sides.filter(w=>!level(r,w)).map(w=>r.seats[w]);
const allOut=r=>r.S.winner>=0||!r.sides.some((w,s)=>!level(r,w)&&r.S.alive[s]);
const mix=a=>{for(let i=a.length-1;i>0;i--){const j=crypto.randomInt(i+1);[a[i],a[j]]=[a[j],a[i]]}return a};
/* the places that keep m people farthest from each other (two people: always opposite sides) */
function spread(corners,m){
 const gap=(a,b)=>{const d=Math.abs(a-b);return Math.min(d,9-d)};let best=[],top=-1;
 for(let bits=0;bits<1<<corners.length;bits++){
  const set=corners.map((_,i)=>i).filter(i=>bits>>i&1);if(set.length!==m)continue;
  let least=9,sum=0;set.forEach((a,x)=>set.slice(x+1).forEach(b=>{const g=gap(corners[a],corners[b]);least=Math.min(least,g);sum+=g}));
  const v=least*1000+sum;if(v>top){top=v;best=[set]}else if(v===top)best.push(set)}
 return best[crypto.randomInt(best.length)];
}
function begin(r){
 // seats still open are left out. turns go round the star; the places are turned round at random, so who goes first is random
 const P=r.seats.length,real=[],comp=[];
 r.seats.forEach((s,i)=>{if(s.comp)comp.push(i);else if(isIn(s))real.push(i);else if(s.taken){if(s.live){s.live.end('event: gone\ndata: 1\n\n')}r.seats[i]=seat()}});
 r.comps.forEach((_,j)=>comp.push(P+j));
 const n=real.length+comp.length;let corners=n===3&&real.length===2?[0,4,6]:F.cornersFor(n);
 const k=crypto.randomInt(n);corners=corners.slice(k).concat(corners.slice(0,k));
 const spots=spread(corners,real.length);mix(real);mix(comp);
 r.sides=corners.map((_,i)=>spots.includes(i)?real.pop():comp.pop());
 const pick=(key,most)=>{const got=r.sides.map(w=>level(r,w)?-1:r.seats[w][key]),free=[];for(let i=0;i<most;i++)if(!got.includes(i))free.push(i);return got.map(x=>x<0?free.shift():x)};
 r.face=pick('face',QUEENS);r.hue=pick('hue',HUES);
 r.S=F.newGame({version:r.version,players:n,queen:r.version==='generals'?5:3,run:'free',tower:r.tower,corners});
 r.ev=[];r.last=[];r.phase='play';r.n++;r.seats.forEach(s=>s.again=false);
}
function turn(r,mv){
 let e=null;
 if(mv){e=F.apply(r.S,mv);r.last=[mv.from,mv.to];if(e.fled!==undefined)r.last.push(e.fled)}
 const nx=F.next(r.S);r.ev.push({e,nx});r.ev=r.ev.slice(-30);r.n++;
}
/* computer queens, at the same pace as the one-player game; they wait while nobody is looking.
   with three or more people, one also plays for anybody who has been gone for 2 minutes */
function run(r){
 clearTimeout(r.timer);r.timer=null;
 if(r.phase!=='play'||r.S.winner>=0||!r.seats.some(s=>s.live))return;
 const w=r.sides[r.S.turn],pace=allOut(r)?250:650;let lv=level(r,w),wait=pace;
 if(!lv){const s=r.seats[w];if(s.live||people(r).length<3)return;lv='medium';wait=Math.max(pace,AWAY-(Date.now()-s.gone))}
 r.timer=setTimeout(()=>{turn(r,F.think(r.S,lv));tell(r)},wait);
}
/* a rematch starts when everyone still here has pressed (two people: when both have) */
function rematch(r){
 if(r.phase!=='play'||!allOut(r))return false;
 const all=people(r),here=all.filter(s=>s.live);
 if(!(all.length<3?all.every(s=>s.again):here.length>1&&here.every(s=>s.again)))return false;
 begin(r);return true;
}
function save(r){return{id:r.id,code:r.code,n:r.n,phase:r.phase,version:r.version,tower:r.tower,comps:r.comps,S:r.S,sides:r.sides,face:r.face,hue:r.hue,ev:r.ev,last:r.last,
 seats:r.seats.map(s=>({taken:s.taken,ready:s.ready,face:s.face,hue:s.hue,name:s.name,comp:s.comp,again:s.again}))}}
function tell(r){
 const v=save(r);v.seats.forEach((s,i)=>s.on=!!r.seats[i].live);
 const m='data: '+JSON.stringify(v)+'\n\n';for(const s of r.seats)if(s.live)s.live.write(m);
 run(r);
}

/* ---------- a game brought back from a player's own copy, if the server was restarted ---------- */
function restore(code,v){
 const arr=(a,n,lo,hi)=>Array.isArray(a)&&a.length===n&&a.every(x=>int(x,lo,hi));
 if(!v||v.code!==code||typeof v.id!=='string'||!/^[0-9a-f]{24}$/.test(v.id)||!int(v.n,0,1e7)||!['wait','play'].includes(v.phase)||!['pawns','generals'].includes(v.version)||![0,5,10].includes(v.tower))return null;
 if(!Array.isArray(v.seats)||!int(v.seats.length,2,MOST)||!Array.isArray(v.comps)||v.comps.length+v.seats.length>QUEENS||!v.comps.every(l=>LEVELS.includes(l)))return null;
 const P=v.seats.length,r={id:v.id,code,n:v.n,phase:v.phase,version:v.version,tower:v.tower,comps:v.comps,S:null,sides:null,face:null,hue:null,ev:[],last:[],used:Date.now(),timer:null,seats:[]};
 for(const s of v.seats){if(!s||!int(s.face,-1,QUEENS-1)||!int(s.hue,-1,HUES-1)||(s.comp&&!LEVELS.includes(s.comp)))return null;
  const taken=!!s.taken&&!s.comp;if(taken&&s.ready&&(s.face<0||s.hue<0))return null;
  r.seats.push(Object.assign(seat(),{token:taken?null:'',taken,ready:taken&&!!s.ready,face:s.face,hue:s.hue,name:taken?named(s.name,r.seats.length):'',comp:s.comp||null,again:!!s.again}))}
 if(v.phase==='play'){
  const S=v.S,N=F.N,n=Array.isArray(v.sides)?v.sides.length:0;
  if(!int(n,2,QUEENS)||!arr(v.sides,n,0,P+v.comps.length-1)||new Set(v.sides).size!==n||!v.sides.every(w=>level(r,w)||isIn(r.seats[w]))||people(Object.assign(r,{sides:v.sides})).length<2)return null;
  if(!S||!arr(S.own,N,-1,n-1)||!arr(S.p,N,0,9999)||!arr(S.g,N,0,99)||!arr(S.q,N,0,1)||!Array.isArray(S.alive)||S.alive.length!==n||!int(S.turn,0,n-1)||!int(S.round,1,1e6)||!int(S.winner,-1,n-1)||!arr(S.tw,n,0,1e6))return null;
  if(!arr(v.face,n,0,QUEENS-1)||!arr(v.hue,n,0,HUES-1)||!Array.isArray(v.last)||!v.last.every(x=>int(x,0,N-1)))return null;
  r.S=F.newGame({version:v.version,players:n,queen:v.version==='generals'?5:3,run:'free',tower:v.tower});
  for(const k of['own','p','g','q','turn','round','winner','tw'])r.S[k]=S[k];r.S.alive=S.alive.map(Boolean);
  r.face=v.face;r.hue=v.hue;r.last=v.last.slice(0,3);
  r.ev=(Array.isArray(v.ev)?v.ev:[]).slice(-30).filter(x=>x&&typeof x==='object');
 }
 return r;
}

/* ---------- what a player can ask for ---------- */
const no=m=>({err:m});
const api={
 create(b){
  if(!['pawns','generals'].includes(b.version)||![0,5,10].includes(b.tower)||!int(b.face,0,QUEENS-1)||!int(b.hue,0,HUES-1)||!int(b.people,2,MOST)||!Array.isArray(b.comps)||b.comps.length+b.people>QUEENS||!b.comps.every(l=>LEVELS.includes(l)))return no('THAT DID NOT WORK. TRY AGAIN.');
  const code=newCode(),r={id:rid(),code,n:0,phase:'wait',version:b.version,tower:b.tower,comps:b.comps,S:null,sides:null,face:null,hue:null,ev:[],last:[],used:Date.now(),timer:null,seats:Array.from({length:b.people},seat)};
  Object.assign(r.seats[0],{token:rid(),taken:true,ready:true,face:b.face,hue:b.hue,name:named(b.name,0)});rooms.set(code,r);
  return{code,seat:0,token:r.seats[0].token,id:r.id};
 },
 /* b.tab = the pass this very tab was using; b.mine = passes this browser has kept for this code; b.pick = the answer to "which one are you?" */
 join(b){
  const code=String(b.code||'');let r=rooms.get(code);
  if(b.save){const v=restore(code,b.save);
   if(v&&(!r||(r.id===v.id&&v.n>r.n&&r.seats.length===v.seats.length&&r.seats.some(s=>s.token===null)))){if(r){v.seats.forEach((s,i)=>{if(r.seats[i].token&&s.taken){s.token=r.seats[i].token;s.live=r.seats[i].live;s.seen=r.seats[i].seen}});clearTimeout(r.timer)}rooms.set(code,r=v)}}
  if(!r)return no('NO GAME WITH THAT CODE. CHECK THE NUMBERS WITH YOUR FRIEND.');
  r.used=Date.now();
  const all=r.seats.map((_,i)=>i),wait=r.phase==='wait',at=i=>r.seats[i];
  const has=(k,i)=>k&&k.id===r.id&&k.seat===i&&typeof k.token==='string'&&/^[0-9a-f]{24}$/.test(k.token)&&at(i).taken&&(at(i).token===k.token||at(i).token===null);
  const give=(i,k)=>{const s=at(i);if(k)s.token=k.token;else if(!isIn(s)||!s.token)s.token=rid();if(!s.taken){s.taken=true;s.gone=Date.now()}return{code,seat:i,token:s.token,id:r.id}};
  const mine=Array.isArray(b.mine)?b.mine.slice(0,MOST):[],key=i=>mine.find(k=>has(k,i));
  for(const i of all)if(has(b.tab,i))return give(i,b.tab);
  const known=all.filter(key),off=known.filter(i=>!at(i).live),free=wait?all.filter(i=>!at(i).comp&&(!at(i).taken||(!at(i).ready&&!at(i).live&&Date.now()-at(i).gone>15000))).slice(0,1):[],away=all.filter(i=>isIn(at(i))&&!at(i).live);
  const can=off.length?off:free.length?[...known,...free]:away.length?away:known;
  if(!can.length)return no(wait?'THAT GAME IS FULL.':'THAT GAME HAS ALREADY STARTED.');
  if(can.length===1&&(key(can[0])||free.length))return give(can[0],key(can[0]));
  if(can.includes(b.pick))return give(b.pick,key(b.pick));
  return{which:can.map(i=>({seat:i,face:at(i).face,name:at(i).name,free:!isIn(at(i))}))};
 },
 ready(b,r,i){
  const s=r.seats[i];if(r.phase!=='wait'||i===0||s.ready)return{};
  const others=r.seats.filter((o,x)=>x!==i&&isIn(o));
  if(!int(b.face,0,QUEENS-1)||!int(b.hue,0,HUES-1)||others.some(o=>o.face===b.face||o.hue===b.hue))return no('SOMEONE JUST TOOK THAT ONE. PICK ANOTHER.');
  const name=named(b.name,i);if(others.some(o=>o.name===name))return no('SOMEONE HAS THAT NAME. TYPE ANOTHER.');
  s.face=b.face;s.hue=b.hue;s.name=name;s.ready=true;r.n++;tell(r);return{};
 },
 /* the one who made the game can give an open seat to a computer queen, or open it again */
 seat(b,r,i){
  if(r.phase!=='wait'||i!==0||!int(b.seat,1,r.seats.length-1)||(b.comp!==null&&!LEVELS.includes(b.comp)))return{};
  const s=r.seats[b.seat];if(s.taken)return no('SOMEONE JUST TOOK THAT SEAT.');
  s.comp=b.comp;r.n++;tell(r);return{};
 },
 start(b,r,i){
  if(r.phase!=='wait'||i!==0)return{};
  if(r.seats.some(s=>s.taken&&!s.ready&&s.live))return no('SOMEONE IS STILL PICKING A QUEEN.');
  if(r.seats.filter(s=>isIn(s)&&s.live).length<2)return no('IT TAKES AT LEAST TWO PEOPLE.');
  begin(r);tell(r);return{};
 },
 /* leaving the waiting room opens the seat again; leaving a game keeps it */
 leave(b,r,i){
  if(r.phase!=='wait'||i===0)return{};
  const s=r.seats[i];r.seats[i]=seat();if(s.live)s.live.end();r.n++;tell(r);return{};
 },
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
  if(r.phase!=='play'||!allOut(r))return{};
  r.seats[i].again=true;r.n++;rematch(r);tell(r);return{};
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
  res.on('close',()=>{if(s.live===res)lost(r,s)});tell(r);return}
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
/* somebody's window closed or lost its connection */
function lost(r,s){s.live=null;s.gone=Date.now();if(rooms.get(r.code)!==r||!r.seats.includes(s))return;rematch(r);tell(r)}
/* keep the lines open, notice dead ones, and clear away games nobody has touched for 30 days */
setInterval(()=>{const now=Date.now();for(const r of rooms.values()){
 for(const s of r.seats)if(s.live){if(now-s.seen>150000){const l=s.live;lost(r,s);l.end()}else s.live.write(': \n\n')}
 if(now-r.used>30*DAY&&!r.seats.some(s=>s.live))drop(r)}},20000);
server.listen(PORT,()=>console.log("QUEEN'S CASTLE on port "+PORT));
