// Kid-safe names, Teacher Mode "remove a player", and the reconnect/length analytics.
//  - rude nicknames become "Player"; normal names (Cassie, Dickens…) are kept
//  - only the teacher can remove a player; the removed device gets `kicked` and can't rejoin that room
//  - drops, reconnects, removals, finished games and seconds played are counted per game
"use strict";
const { spawn }=require("child_process");
const path=require("path");
const WebSocket=require("ws");
const { isRude }=require("../server/names");
const PORT=22400+(Math.random()*200|0), BASE=`http://127.0.0.1:${PORT}`;
const fail=m=>{ console.error("FAIL:",m); srv&&srv.kill(); process.exit(1); };
const sleep=ms=>new Promise(r=>setTimeout(r,ms));

for (const n of ["Cassie","Dickens","Hello","Diego","Peacock","Grapes","Assassin","Hancock","Shiitake","Titan","Matilda","Kyson","Rocket"]) if (isRude(n)) fail("normal name refused: "+n);
for (const n of ["xXfuckXx","f.u.c.k","5h1t","big ass","poop","b1tch","D1E","fuuuuck","Sexy Sam"]) if (!isRude(n)) fail("rude name allowed: "+n);
console.log("OK: name filter (rude names refused, real names kept)");

const srv=spawn(process.execPath,[path.join(__dirname,"..","server","index.js")],{ env:{ ...process.env, PORT, DATABASE_URL:"", ALLOW_DEV_LINKS:"1",
  STATS_FLUSH_MS:200, ADMIN_EMAILS:"boss@school.test", MATH_COUNTDOWN_MS:200, MATH_ROUND_MS:300, MATH_RESULTS_MS:200, CLASS_CLOSE_MS:200 }, stdio:["ignore","pipe","inherit"] });
async function api(method,p,body,token){
  const r=await fetch(BASE+p,{ method, headers:{ "content-type":"application/json", ...(token?{ authorization:"Bearer "+token }:{}) }, body:body?JSON.stringify(body):undefined });
  return { status:r.status, ...(await r.json().catch(()=>({}))) };
}
function client(name,token){
  const ws=new WebSocket(`ws://127.0.0.1:${PORT}`), c={ ws, msgs:[] };
  c.send=m=>ws.readyState===1&&ws.send(JSON.stringify(m));
  c.wait=(pred,ms=8000)=>new Promise((res,rej)=>{ const t0=Date.now(); (function p(){ const h=c.msgs.find(pred); if (h) return res(h); if (Date.now()-t0>ms) return rej(new Error(name+" timeout")); setTimeout(p,15); })(); });
  ws.on("message",raw=>c.msgs.push(JSON.parse(raw)));
  c.ready=new Promise(r=>ws.on("open",()=>{ c.send({ t:"hello", name, token }); r(); }));
  return c;
}
srv.stdout.on("data",async d=>{
  if (!/listening/.test(d)) return;
  try{
    const T=client("Teacher"); await T.ready; await T.wait(m=>m.t==="welcome");
    T.send({ t:"create", game:"math" }); const j=await T.wait(m=>m.t==="joined"); T.send({ t:"teacher" });
    const rude=client("xXfuckXx"); await rude.ready; const w=await rude.wait(m=>m.t==="welcome");
    if (w.name!=="Player") fail("rude hello name kept: "+w.name);
    rude.send({ t:"join", code:j.code }); const rj=await rude.wait(m=>m.t==="joined");
    const A=client("Ann"); await A.ready; await A.wait(m=>m.t==="welcome"); A.send({ t:"join", code:j.code }); const aj=await A.wait(m=>m.t==="joined");
    A.send({ t:"iam", first:"ann", last:"b", nick:"poop" });
    const ok=await A.wait(m=>m.t==="iamok"); if (ok.student.nick!=="Ann") fail("rude nickname kept: "+ok.student.nick);
    // a student can't remove anyone; the teacher can
    A.send({ t:"kick", pid:rj.pid }); await sleep(300);
    if (rude.msgs.some(m=>m.t==="kicked")) fail("a student removed a player");
    T.send({ t:"kick", pid:rj.pid }); await rude.wait(m=>m.t==="kicked");
    await sleep(200);
    const L=[...T.msgs].reverse().find(m=>m.t==="lobby");
    if (L.players.some(p=>p.pid===rj.pid)) fail("removed player still in the lobby");
    // same device comes back: refused
    const token=rude.msgs.find(m=>m.t==="welcome").token; rude.ws.close();
    const again=client("Nice Name",token); await again.ready; await again.wait(m=>m.t==="welcome");
    again.send({ t:"join", code:j.code }); await again.wait(m=>m.t==="kicked");
    if (again.msgs.some(m=>m.t==="joined"&&m.code===j.code)) fail("removed device rejoined");
    console.log("OK: teacher removes a player (students can't); that device can't rejoin");
    // drop + reconnect mid-game, then the game finishes
    T.send({ t:"start" }); T.send({ t:"start" }); await A.wait(m=>m.t==="round");
    const aTok=A.msgs.find(m=>m.t==="welcome").token; A.ws.terminate(); await sleep(150);
    const A2=client("Ann",aTok); await A2.ready; await A2.wait(m=>m.t==="joined");
    await T.wait(m=>m.t==="final",15000); await sleep(5600);              // register() runs every 5 s
    const s=await api("POST","/api/auth/email",{ email:"boss@school.test" });
    const tok=(await api("POST","/api/auth/email/verify",{ token:new URL(s.devLink).searchParams.get("login") })).token;
    const st=await api("GET","/api/admin/stats?days=2",null,tok);
    const sum={}; for (const r of st.rows||[]) sum[r.metric]=(sum[r.metric]||0)+r.n;
    for (const k of ["kick:math","rejoin:math","done:math"]) if (sum[k]!==1) fail(`${k} = ${sum[k]} · ${JSON.stringify(sum)}`);
    if (!(sum["drop:math"]>=2)) fail("drops not counted "+JSON.stringify(sum));
    if (!(sum["secs:math"]>=1)) fail("game length not counted "+JSON.stringify(sum));
    console.log("OK: analytics — drops, reconnects, removals, finished games, seconds played");
    srv.kill(); setTimeout(()=>process.exit(0),200);
  }catch(e){ fail(e.message); }
});
setTimeout(()=>fail("overall timeout"),40000);
