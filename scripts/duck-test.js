// Duck Attack!: rules (can't fall in by yourself, one more duck every round, a hit always boots you out,
// every charge leaves a safe spot) + end-to-end online: running into the rim keeps you on, games finish with one winner.
"use strict";
const { spawn }=require("child_process");
const path=require("path");
const WebSocket=require("ws");
const DUCK=require("../shared/duck.js"), { T }=DUCK;
const bad=m=>{ console.error("FAIL:",m); process.exit(1); };
const mk=(n,seed)=>new DUCK.Game(Array.from({length:n},(_,i)=>({ id:i+1, name:"P"+i })),seed);
// ---- rules
for (let seed=1;seed<=12;seed++){
  const g=mk(12,seed), out=new Map(); g.addPlayer({ id:99, name:"Late" });
  while (g.phase!=="over" && g.time<400){
    for (const p of g.players){ const d=Math.hypot(p.x,p.y)||1; g.setInput(p.id,p.x/d,p.y/d); }        // everyone always pushes outward, even while flying
    const before=new Map(g.players.map(p=>[p.id,p.alive]));
    g.step(1/40);
    if (g.ducks.length!==Math.min(T.maxDucks,g.round)) bad(`round ${g.round} has ${g.ducks.length} ducks`);
    for (const p of g.players){
      if (p.alive && Math.hypot(p.x,p.y)>g.R-T.pR+1e-6) bad("a player on the pad got past the rim");
      if (before.get(p.id) && !p.alive && g.phase!=="dash" && g.phase!=="swim" && g.phase!=="shrink") bad("someone went out while no duck was charging: "+g.phase);
    }
    for (const e of g.drainEvents()){
      if (e.type==="warn"){ const s=Math.min(...g.paths().map(w=>DUCK.pathDist(w,...g.safe))); if (s<T.hitR+T.pR) bad("no safe spot in round "+g.round); }
      if (e.type==="boot") out.set(e.id,g.time);
      if (e.type==="splash"){ const p=g.players.find(q=>q.id===e.id); if (!out.has(e.id)) bad("splash without a hit"); if (Math.hypot(p.x,p.y)<g.R+0.5) bad("booted player landed on the pad"); out.set(e.id,-1); }
    }
  }
  if (g.phase!=="over") bad("game never ended");
  if ([...out.values()].some(v=>v!==-1)) bad("someone was hit but never landed in the pond");
}
{ // no ducks charging: pushing at the rim for a minute never gets you out
  const g=mk(6,5); g.setPhase("swim",1e9);
  for (let i=0;i<2400;i++){ for (const p of g.players) g.setInput(p.id,1,0); g.step(1/40); }
  if (g.alive().length!==6) bad("players fell in without a duck"); }
// ---- online
const PORT=20900+(Math.random()*300|0);
const srv=spawn(process.execPath,[path.join(__dirname,"..","server","index.js")],{ env:{ ...process.env, PORT, BEAR_COUNTDOWN_MS:100 }, stdio:["ignore","pipe","inherit"] });
const fail=m=>{ console.error("FAIL:",m); srv.kill(); process.exit(1); };
function client(name){
  const ws=new WebSocket(`ws://127.0.0.1:${PORT}`), c={ ws, msgs:[], name };
  c.send=m=>ws.send(JSON.stringify(m));
  c.wait=(pred,ms=8000)=>new Promise((res,rej)=>{ const t0=Date.now(); (function p(){ const h=c.msgs.find(pred); if (h) return res(h); if (Date.now()-t0>ms) return rej(new Error(name+" timeout")); setTimeout(p,10); })(); });
  ws.on("message",raw=>c.msgs.push(JSON.parse(raw)));
  c.ready=new Promise(r=>ws.on("open",()=>{ c.send({ t:"hello", name }); r(); }));
  return c;
}
srv.stdout.on("data",async d=>{
  if (!/listening/.test(d)) return;
  try {
    const all=[]; let code;
    for (let i=0;i<4;i++){ const c=client("P"+i); await c.ready; await c.wait(m=>m.t==="welcome"); c.send(i?{ t:"join", code }:{ t:"create", game:"duck" });
      const j=await c.wait(m=>m.t==="joined"); if (j.game!=="duck") fail("game should be duck"); code=j.code; c.pid=j.pid; all.push(c); }
    all[0].send({ t:"start" });
    await Promise.all(all.map(c=>c.wait(m=>m.t==="start")));
    all.forEach((c,i)=>c.send({ t:"in", x:Math.cos(i*1.57), y:Math.sin(i*1.57) }));                    // hold a direction into the rim
    const w=await all[0].wait(m=>m.t==="s"&&m.s.ph==="warn",9000);
    if (w.s.p.some(p=>p[3]!==1)) fail("someone went out before the first charge");
    if (w.s.d.length!==1||w.s.w.length!==1) fail("round 1 should have one duck");
    await all[0].wait(m=>m.t==="results"||(m.t==="s"&&m.s.rd===2&&m.s.ph==="warn"),40000);
    const s2=all[0].msgs.find(m=>m.t==="s"&&m.s.rd===2&&m.s.ph==="warn"); if (s2 && s2.s.d.length!==2) fail("round 2 should have two ducks");
    all.slice(1).forEach(c=>c.send({ t:"leave" }));                                                       // speed up the ending: everyone else leaves
    const res=await all[0].wait(m=>m.t==="results",8000);
    if (res.rank.length!==4||res.rank.some((r,i)=>i&&r.time>res.rank[i-1].time)) fail("ranking wrong: "+JSON.stringify(res.rank));
    await all[0].wait(m=>m.t==="lobby"&&m.state==="lobby");
    console.log("OK: duck attack — the rim keeps you on, +1 duck per round, a hit always boots you into the pond, always a safe spot, ranking by time on the pad");
    srv.kill(); setTimeout(()=>process.exit(0),200);
  } catch(e){ fail(e.message); }
});
setTimeout(()=>fail("overall timeout"),70000);
