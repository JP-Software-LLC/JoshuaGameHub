// Slime Quest end to end: the world opens, students walk (walls and teleports refused), see slimes, fight them
// turn by turn, join a classmate's battle, the slime can't be beaten until 66% of the battle has answered,
// rewards go to everyone who answered, a slime comes back after it's beaten, 0 defense bounces you home,
// late joiners walk straight in, the teacher never plays, and progress is saved to the class and loaded again.
"use strict";
const { spawn }=require("child_process");
const path=require("path");
const WebSocket=require("ws");
const S=require("../shared/slime.js");
const PORT=22600+(Math.random()*200|0), BASE=`http://127.0.0.1:${PORT}`;
let srv=null;
const fail=m=>{ console.error("FAIL:",m); srv&&srv.kill(); process.exit(1); };
const sleep=ms=>new Promise(r=>setTimeout(r,ms));

// ---- the world generator on its own
for (const seed of [1,42,999,123456]){
  const w=S.makeWorld(seed), w2=S.makeWorld(seed);
  if (w.tiles.join()!==w2.tiles.join() || w.spots.length!==w2.spots.length) fail("world is not a pure function of its seed");
  if (w.spots.length<120) fail("too few slimes: "+w.spots.length);
  if (!S.walkable(w,w.cx+2,w.cy) || S.walkable(w,w.cx,w.cy)) fail("plaza should be walkable around a solid fountain");
  if (w.spots.some(s=>Math.hypot(s.x-w.cx,s.y-w.cy)<S.T.noSlime)) fail("slime too close to the start");
  const near=w.spots.filter(s=>Math.hypot(s.x-w.cx,s.y-w.cy)<20), far=w.spots.filter(s=>Math.hypot(s.x-w.cx,s.y-w.cy)>32);
  if (Math.max(...near.map(s=>s.level))>=Math.min(...far.map(s=>s.level))+1 && Math.max(...near.map(s=>s.level))>2) fail("slimes don't get stronger farther out");
}
console.log("OK: world — same seed same map, slimes reachable, none near the start, stronger farther out");
{ // shop + armor + adaptive steps, on their own
  const g=S.newGear(), w=S.makeWorld(7);
  if (S.maxDefense(g)!==S.T.baseDef || S.playerDamage(1,g)!==3) fail("starting gear wrong");
  if (S.shopCheck(g,1,100,"hat","bike")!=="level" || S.shopCheck(g,3,10,"hat","bike")!=="gold" || S.shopCheck(g,3,50,"hat","bike")!==null) fail("shop rules wrong");
  g.hat="colander"; g.suit="turtle"; if (S.maxDefense(g)!==S.T.baseDef+16+15) fail("armor doesn't add defense");
  if (S.playerDamage(1,{ ...g, sling:"rainbow" })<=S.playerDamage(1,{ ...g, sling:"oak" })) fail("better slingshot should hit harder");
  const st={ tier:0 }; for (let i=0;i<S.T.upAfter;i++) S.adapt(st,true); if (st.tier!==1) fail("right answers in a row should move up");
  for (let i=0;i<S.T.downAfter;i++) S.adapt(st,false); if (st.tier!==0) fail("misses in a row should move down");
  const hard={ tier:2 }; let ready=false; for (let i=0;i<S.T.readyAfter;i++) ready=S.adapt(hard,true).ready||ready; if (!ready) fail("no 'ready for harder' alert");
  const low={ tier:0 }; let help=false; for (let i=0;i<S.T.helpAfter;i++) help=S.adapt(low,false).help||help; if (!help) fail("no 'needs a hand' alert");
  if (S.cleanTiers([["add","1"],["mul","2"],["bad","1"]])||!S.cleanTiers([["add","1"],["mul","2"],["money","12"]])) fail("tier settings not checked");
  if (w.shields.length<15 || w.shields.some(sh=>!S.walkable(w,sh.x,sh.y)||S.inPlaza(w,sh.x,sh.y))) fail("shields misplaced");
}
{ // 66% rule: the slime can pop once two thirds of the fighters have answered, not before
  const fight=(n,tried)=>{ const b={ members:new Map() }; for (let i=1;i<=n;i++) b.members.set(i,{ tried:i<=tried&&i>1, answers:0, right:0 }); const sl={ hp:1 }; return S.battleHit(sl,b,1,true,5).beaten; };
  if (fight(3,1)) fail("popped with 1 of 3 answered"); if (!fight(3,2)) fail("2 of 3 answered should pop");
  if (fight(40,26)) fail("26 of 40 (65%) should hold"); if (!fight(40,27)) fail("27 of 40 should pop"); if (!fight(1,1)) fail("solo should pop");
  console.log("OK: 66% rule — 2 of 3, 27 of 40 can pop the slime; fewer holds it at 1 HP");
}
console.log("OK: shop rules, armor adds defense, slingshots add damage, adaptive steps + teacher alerts, shields on open ground");

srv=spawn(process.execPath,[path.join(__dirname,"..","server","index.js")],{ env:{ ...process.env, PORT, DATABASE_URL:"", ALLOW_DEV_LINKS:"1", CLASS_CLOSE_MS:100 }, stdio:["ignore","pipe","inherit"] });
async function api(method,p,body,token){
  const r=await fetch(BASE+p,{ method, headers:{ "content-type":"application/json", ...(token?{ authorization:"Bearer "+token }:{}) }, body:body?JSON.stringify(body):undefined });
  return { status:r.status, ...(await r.json().catch(()=>({}))) };
}
function client(name,auth){
  const ws=new WebSocket(`ws://127.0.0.1:${PORT}`), c={ ws, msgs:[] };
  c.send=m=>ws.readyState===1&&ws.send(JSON.stringify(m));
  c.wait=(pred,ms=8000)=>new Promise((res,rej)=>{ const t0=Date.now(); (function p(){ const h=c.msgs.find(pred); if (h) return res(h); if (Date.now()-t0>ms) return rej(new Error(name+" timeout")); setTimeout(p,15); })(); });
  c.last=t=>[...c.msgs].reverse().find(m=>m.t===t);
  c.clear=()=>{ c.msgs.length=0; };
  ws.on("message",raw=>{ const m=JSON.parse(raw); c.msgs.push(m); if (m.t==="me"||m.t==="home"||m.t==="pos") c.pos={ x:m.x, y:m.y }; });
  c.ready=new Promise(r=>ws.on("open",()=>{ c.send({ t:"hello", name, auth }); r(); }));
  return c;
}
// walk along a tile path (BFS) to stand next to a target, sending mv like a real client
function pathTo(w,sx,sy,tx,ty){
  const key=(x,y)=>y*w.W+x, start=[Math.floor(sx),Math.floor(sy)], prev=new Map([[key(...start),null]]), q=[start];
  while (q.length){ const [x,y]=q.shift(); if (Math.hypot(x+0.5-tx,y+0.5-ty)<1.6) { const out=[]; let k=key(x,y); while (k!=null){ out.unshift([k%w.W+0.5,Math.floor(k/w.W)+0.5]); k=prev.get(k); } return out; }
    for (const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]]){ const nx=x+dx, ny=y+dy; if (!S.walkable(w,nx,ny)||prev.has(key(nx,ny))) continue; prev.set(key(nx,ny),key(x,y)); q.push([nx,ny]); } }
  return null;
}
async function walk(c,w,tx,ty){
  const me=c.pos; const route=pathTo(w,me.x,me.y,tx,ty); if (!route) fail("no path to the slime");
  for (const [x,y] of route.slice(1)){ c.send({ t:"sq", a:"mv", x, y }); c.pos={ x, y }; await sleep(260); }
  return route[route.length-1];
}
srv.stdout.on("data",async d=>{
  if (!/listening/.test(d)) return;
  try{
    // a signed-in teacher with a class, so progress is saved
    const s=await api("POST","/api/auth/email",{ email:"teach@school.test" });
    const tok=(await api("POST","/api/auth/email/verify",{ token:new URL(s.devLink).searchParams.get("login") })).token;
    const cls=await api("POST","/api/classes",{ name:"Room 9" },tok); const classId=(cls.class||cls).id;
    const T=client("Teacher",tok); await T.ready; await T.wait(m=>m.t==="welcome");
    T.send({ t:"create", game:"slime" }); const j=await T.wait(m=>m.t==="joined"); T.send({ t:"teacher", classId });
    await T.wait(m=>m.t==="lobby"&&m.teacher===j.pid);
    const A=client("Ann"), B=client("Ben");
    for (const [c,first] of [[A,"Ann"],[B,"Ben"]]){ await c.ready; await c.wait(m=>m.t==="welcome"); c.send({ t:"join", code:j.code }); await c.wait(m=>m.t==="whoareyou"); c.send({ t:"iam", first, last:"Q", nick:first }); await c.wait(m=>m.t==="iamok"); }
    T.send({ t:"start" }); await sleep(300);
    const st=await A.wait(m=>m.t==="start"); await A.wait(m=>m.t==="me"); await B.wait(m=>m.t==="me");
    const ts=await T.wait(m=>m.t==="start");
    if (ts.players.some(p=>p.pid===j.pid)) fail("teacher is in the world");
    if (T.msgs.some(m=>m.t==="me")) fail("teacher got a player state");
    const w=S.makeWorld(st.seed);
    if (st.slimes.length!==w.spots.length) fail("slime list doesn't match the world");
    // walls and teleports are refused
    const meA=A.last("me"); A.clear();
    A.send({ t:"sq", a:"mv", x:meA.x+20, y:meA.y }); const snap=await A.wait(m=>m.t==="pos"); if (Math.abs(snap.x-meA.x)>0.01) fail("teleport allowed");
    console.log("OK: world opens for the class, teacher only watches, teleports snapped back");
    // pick the nearest level-1 slime, walk both students there
    const slimeOf=id=>st.slimes.find(r=>r[0]===id);
    const target=w.spots.filter(sp=>sp.level===1).sort((a,b)=>Math.hypot(a.x-w.cx,a.y-w.cy)-Math.hypot(b.x-w.cx,b.y-w.cy))[0];
    // attacking from far away does nothing
    A.send({ t:"sq", a:"atk", id:target.id }); await sleep(250); if (A.msgs.some(m=>m.t==="bt")) fail("attacked from far away");
    await Promise.all([walk(A,w,target.x,target.y),walk(B,w,target.x,target.y)]);
    A.send({ t:"sq", a:"atk", id:target.id }); const bt=await A.wait(m=>m.t==="bt");
    if (bt.m.length!==1||bt.hp!==slimeOf(target.id)[4]) fail("battle didn't start right "+JSON.stringify(bt));
    // A answers right until the slime would be beaten: B hasn't answered yet, so it stays at 1 HP. B joins.
    B.send({ t:"sq", a:"atk", id:target.id }); await B.wait(m=>m.t==="bt"&&m.m.length===2);
    const hp0=bt.hp; let hp=hp0;
    for (let i=0;i<10&&hp>1;i++){ A.clear(); await sleep(S.T.turnGap*1000); A.send({ t:"sq", a:"ans", ok:true }); hp=(await A.wait(m=>m.t==="hit")).hp; }
    if (hp!==1) fail("slime should hold at 1 HP until 66% answered, got "+hp);
    // a wrong answer: no damage, the slime still bonks back
    B.clear(); B.send({ t:"sq", a:"ans", ok:false }); const h=await B.wait(m=>m.t==="hit");
    if (h.ok||h.hit!==0||h.hp!==1||!(h.def<S.T.baseDef)) fail("wrong answer handled wrong "+JSON.stringify(h));
    console.log("OK: battles — turns, right hits, wrong misses + the slime bonks back, joining a classmate, 66% fail-safe");
    // spamming answers faster than a turn is ignored
    A.clear(); await sleep(S.T.turnGap*1000); A.send({ t:"sq", a:"ans", ok:true }); A.send({ t:"sq", a:"ans", ok:true });
    const wonA=await A.wait(m=>m.t==="won"), wonB=await B.wait(m=>m.t==="won");
    if (A.msgs.filter(m=>m.t==="hit").length!==1) fail("answered twice in one turn");
    const st1=S.slimeStats(1);
    if (wonA.gold!==st1.gold||wonA.xp!==st1.xp||wonB.xp!==st1.xp+2) fail("rewards wrong "+JSON.stringify([wonA,wonB]));
    await A.wait(m=>m.t==="sl"&&m.s.some(r=>r[0]===target.id&&r[5]===0));
    const meWon=await A.wait(m=>m.t==="me"&&m.beaten===1); if (meWon.gold!==st1.gold) fail("gold not added");
    console.log("OK: beaten slime — gold + XP to both, +2 XP for joining, slime gone");
    await A.wait(m=>m.t==="sl"&&m.s.some(r=>r[0]===target.id&&r[5]===1),(S.T.respawn+3)*1000);
    console.log("OK: a new slime appears at the same spot");
    // run away, then lose all defense: bounced home with full defense
    const strong=w.spots.filter(sp=>sp.level>=3).sort((a,b)=>Math.hypot(a.x-target.x,a.y-target.y)-Math.hypot(b.x-target.x,b.y-target.y))[0];
    await walk(B,w,strong.x,strong.y); B.clear();
    B.send({ t:"sq", a:"atk", id:strong.id }); await B.wait(m=>m.t==="bt");
    for (let i=0;i<20&&!B.msgs.some(m=>m.t==="home");i++){ await sleep(S.T.turnGap*1000); B.send({ t:"sq", a:"ans", ok:false }); await B.wait(m=>m.t==="hit"||m.t==="home"); }
    const home=await B.wait(m=>m.t==="home");
    if (Math.hypot(home.x-w.cx,home.y-w.cy)>S.T.plaza) fail("not bounced to the plaza");
    const meB=await B.wait(m=>m.t==="me"&&m.def===S.T.baseDef); if (!meB) fail("defense not refilled");
    await B.wait(m=>m.t==="sl"&&m.s.some(r=>r[0]===strong.id&&r[3]===r[4]));
    console.log("OK: 0 defense → bounced home with full defense, the slime puffs back up");
    // late joiner walks straight into the running world
    const C=client("Cat"); await C.ready; await C.wait(m=>m.t==="welcome"); C.send({ t:"join", code:j.code });
    await C.wait(m=>m.t==="whoareyou"); C.send({ t:"iam", first:"Cat", last:"Z", nick:"Cat" });
    await C.wait(m=>m.t==="start"); await A.wait(m=>m.t==="addp");
    console.log("OK: late joiner walks straight into the world");
    const LOOK="h2.4aa8ff.c98e62"; A.send({ t:"sq", a:"look", lk:LOOK }); A.send({ t:"sq", a:"look", lk:"9.bad" }); await A.wait(m=>m.t==="lk"&&m.lk===LOOK);
    // progress saved: Ann leaves; a new device for "ann Q" in the same class gets her gold back
    A.send({ t:"leave" }); await sleep(600);
    const A2=client("Annie"); await A2.ready; await A2.wait(m=>m.t==="welcome"); A2.send({ t:"join", code:j.code });
    await A2.wait(m=>m.t==="whoareyou"); A2.send({ t:"iam", first:"ann", last:"q", nick:"Annie" });
    await A2.wait(m=>m.t==="me"&&m.gold===st1.gold&&m.beaten===1,4000);
    await A2.wait(m=>m.t==="lk"&&m.lk===LOOK,4000);
    if (A2.msgs.some(m=>m.t==="lk"&&m.lk==="9.bad")) fail("bad look accepted");
    console.log("OK: progress + character saved to the class and loaded on another device (first name + last initial)");
    if (A2.last("me").streak!==1 || A2.msgs.some(m=>m.t==="got"&&m.k==="streak")) fail("daily streak wrong (day 1, welcomed once a day, not once per device)");
    // teacher changes the steps: every student hears it
    const tiers=[["sub","1"],["sub","12"],["mul","2"]];
    T.send({ t:"sq", a:"tier", tiers }); const tm=await A2.wait(m=>m.t==="tiers");
    if (JSON.stringify(tm.tiers)!==JSON.stringify(tiers)) fail("tiers not sent");
    B.send({ t:"sq", a:"tier", tiers:[["add","1"],["add","1"],["add","1"]] }); await sleep(300);
    if (A2.msgs.filter(m=>m.t==="tiers").length!==1) fail("a student changed the teacher's steps");
    console.log("OK: teacher's Low / Medium / Hard reach everyone; students can't change them");
    // the shop: only at the stall; not enough gold / locked items refused
    { const wS=S.makeWorld(st.seed), me2=A2.pos||A2.last("me"), far=Math.hypot(me2.x-wS.shop.x,me2.y-wS.shop.y)>S.T.near+1;   // spawn spots near the stall can buy
      A2.send({ t:"sq", a:"buy", sl:"hat", it:"ballcap" }); await sleep(300); if (far && A2.msgs.some(m=>m.t==="got"&&m.k!=="streak")) fail("bought away from the shop"); }
    await walk(A2,w,w.shop.x,w.shop.y); A2.clear();
    A2.send({ t:"sq", a:"buy", sl:"hat", it:"ballcap" }); if ((await A2.wait(m=>m.t==="got")).k!=="poor") fail("bought without enough gold");
    A2.clear(); A2.send({ t:"sq", a:"buy", sl:"suit", it:"bubble" }); if ((await A2.wait(m=>m.t==="got")).k!=="locked") fail("bought a locked item");
    console.log("OK: shop — only at the stall, not enough gold and locked items refused");
    // practice range: +1 XP for a right answer, rate limited, logged for the teacher's stats
    await walk(A2,w,w.range.x,w.range.y); A2.clear();
    A2.send({ t:"sq", a:"prac", ok:true, q:"3 + 4", v:"7", ms:2100 }); const pr=await A2.wait(m=>m.t==="prac");
    if (pr.xp!==1 || pr.left!==S.T.pracDaily-1) fail("practice XP wrong "+JSON.stringify(pr));
    A2.send({ t:"sq", a:"prac", ok:true, q:"3 + 5", v:"8", ms:500 }); await sleep(300); if (A2.msgs.filter(m=>m.t==="prac").length!==1) fail("practice not rate limited");
    await sleep(S.T.pracGap*1000); A2.send({ t:"sq", a:"prac", ok:false, q:"9 − 4", v:"6", ms:3000 }); await A2.wait(m=>m.t==="prac"&&!m.ok);
    T.send({ t:"sq", a:"stat" }); const ss=await T.wait(m=>m.t==="stats");
    const rowA=ss.rows.find(r=>r.name==="Annie"); if (!rowA || rowA.recent.length<2 || !ss.missed.some(q=>q.q==="9 − 4")) fail("stats wrong "+JSON.stringify(ss));
    A2.send({ t:"sq", a:"stat" }); await sleep(250); if (A2.msgs.some(m=>m.t==="stats")) fail("a student got the class stats");
    console.log("OK: practice range XP (+ daily cap, rate limit), question stats for the teacher only");
    // a student who keeps missing on Low: the teacher gets a heads-up
    for (let i=0;i<S.T.helpAfter+S.T.downAfter*2;i++){ await sleep(S.T.pracGap*1000+50); A2.send({ t:"sq", a:"prac", ok:false, q:"2 + 2", v:"5", ms:900 }); }
    const al=await T.wait(m=>m.t==="alert"&&m.name==="Annie",8000); if (al.k!=="help") fail("alert wrong "+JSON.stringify(al));
    if (!T.msgs.some(m=>m.t==="alert"&&m.name==="Ben")) fail("Ben kept missing in battle but the teacher wasn't told");
    console.log("OK: teacher alert when a student keeps missing");
    srv.kill(); setTimeout(()=>process.exit(0),200);
  }catch(e){ fail(e.stack||e.message); }
});
setTimeout(()=>fail("overall timeout"),180000);
