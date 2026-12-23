// Takes real gameplay screenshots for the home page cards (see README.md).
//   node server/index.js   (PORT=8099)   then   node tools/thumbs/shoot.js <out dir> [game,game…]
// Each game gives several candidates <game>_<n>.png (1920x1352); pick one and crop it with crop.py.
"use strict";
const { chromium }=require("playwright"), path=require("path"), fs=require("fs");
const OUT=process.argv[2]||".", ONLY=process.argv[3]&&process.argv[3].split(","), BASE=process.env.BASE||"http://localhost:8099";
const demo=(...secs)=>({ url:"?demo=1", play:async(p,w,shot)=>{ let t=0; for (const s of secs){ await w((s-t)*1000); t=s; await shot(s); } } });
const click=(p,id)=>p.evaluate(i=>document.getElementById(i).click(),id);
const GAMES={
  "clean-getaway":demo(9,12,24,30), "math-race":demo(4,5,6,7.5), "rush-hour":demo(14,19,23,27), "bear-attack":demo(10,12,15,27),
  "duck-attack":demo(27,40,43,46), "arrow-blitz":demo(9,10,12,14), "memory-tiles":demo(6,19,28,32), "typing-cowboys":demo(9,12,14,16),
  // a class-sized team (12 bots), run ahead (at least 60 s) to a moment when the sky is full
  "star-cannons":{ url:"?demo=1", play:async(p,w,shot)=>{ await w(1500); await p.evaluate(()=>{
      const names=["You","Nova","Comet","Zip","Luna","Milo","Pip","Ziggy","Roo","Kit","Ace","Juno"], players=names.map((name,i)=>({ pid:i+1, name, color:i }));
      G.local=new CANNONS.Game(names.map((name,i)=>({ id:i+1, name, bot:true }))); beginGame({ players, me:1, inMs:300, mode:"solo" });
      const full=()=>G.local.time>60&&G.local.rocks.filter(r=>r.y>8&&!r.enter).length>=5;
      for (let i=0;i<240/0.025&&!full()&&!G.local.over;i++) G.local.step(0.025); G.local.drainEvents(); });
    for (let i=0;i<5;i++){ await w(500); await shot(i); } } }, "dart-party":demo(16,19,24,30), "sky-climb":demo(14,19,24,28), "word-rush":demo(27,32,38,45),
  "hurdle-dash":demo(8,9,10,11,12,13,14,15), "mathsketball":demo(8,10,11,12,13,14,15,16),
  "softball-smarts":{ url:"", play:async(p,w,shot)=>{ await click(p,"bSolo"); await w(5500); for (let i=0;i<4;i++){ await shot(i); await w(900); } } },
  "marble-munch":demo(2.4,2.8,3.2,3.6,4),
  "crossword":{ url:"", play:async(p,w,shot)=>{ await click(p,"bSolo"); await w(4500);
    await p.evaluate(()=>{ L.placed.forEach((x,i)=>{ if (i%3!==2) for (const c of wordCells(x)) c.v=c.sol; }); paint(); const x=L.placed.find((_,i)=>i%3===2); select(x); }); await w(700); await shot(0); } },
  "odds-evens":{ url:"", play:async(p,w,shot)=>{ await click(p,"bTry"); await w(1500);
    await p.evaluate(()=>[...document.querySelectorAll("button")].find(b=>/EVEN/i.test(b.textContent)&&b.offsetParent).click()); await w(2300);
    for (let i=0;i<16;i++){ const q=await p.evaluate(()=>{ const z=G.balls.filter(o=>o.y>150&&o.y<520); return z.length>1?[z[0].x,z[0].y]:null; });
      if (!q){ await w(250); continue; }
      await p.mouse.move(q[0]-150,q[1]+90); await p.mouse.down(); await p.mouse.move(q[0]+140,q[1]-80,{ steps:6 }); await shot(i); await p.mouse.up(); } } },
  "slime-quest":{ url:"", play:async(p,w,shot)=>{ await p.fill('input[placeholder="Type a name"]',"Zed");
    await p.evaluate(()=>[...document.querySelectorAll("button")].find(b=>/Make a world/.test(b.textContent)).click()); await w(1800);
    await click(p,"bStart"); await w(3500); await click(p,"mkSave"); await w(1500); await shot(0);
    for (let i=0;i<45;i++){ if (await p.evaluate(()=>{ if (G.near) return true;                       // walk to the nearest slime, then battle it
        const m=G.me, s=[...G.slimes.values()].sort((a,b)=>Math.hypot(a.x-m.x,a.y-m.y)-Math.hypot(b.x-m.x,b.y-m.y))[0]; G.target=[s.x,s.y]; return false; })) break; await w(700); }
    await w(500); await shot(1); await p.evaluate(()=>attack()); await w(3500); await shot(2); await w(1500); await shot(3); } },
};
(async()=>{
  const b=await chromium.launch({ args:["--use-gl=swiftshader","--enable-webgl","--ignore-gpu-blocklist"] });
  const q=Object.keys(GAMES).filter(g=>!ONLY||ONLY.includes(g));
  const one=async g=>{
    const c=await b.newContext({ viewport:{ width:960, height:676 }, deviceScaleFactor:2, userAgent:"Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/130.0 Safari/537.36" });
    const p=await c.newPage(); p.on("pageerror",e=>console.log(g,"page error:",e.message.slice(0,150)));
    if (process.env.THREE_R128) await p.route("**/r128/three.min.js",r=>r.fulfill({ contentType:"text/javascript", body:fs.readFileSync(process.env.THREE_R128,"utf8") }));   // when cdnjs is blocked
    try{ await p.goto(`${BASE}/${g}/${GAMES[g].url}`,{ waitUntil:"domcontentloaded" });
      await p.addStyleTag({ content:"#exitBtn,#hint,#touchHint,#jgh-bar,.toast{display:none!important}" }); await p.waitForTimeout(1500);
      await GAMES[g].play(p,ms=>p.waitForTimeout(ms),n=>p.screenshot({ path:path.join(OUT,`${g}_${n}.png`), timeout:20000 }));
    }catch(e){ console.log(g,"failed:",e.message.slice(0,200)); } await c.close(); };
  await Promise.all([0,1,2,3].map(async()=>{ while (q.length) await one(q.shift()); })); await b.close();
})();
