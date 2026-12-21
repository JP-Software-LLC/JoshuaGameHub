// Slime Quest: rules shared by the browser and the server (served at /slime.js).
// A class world: an island of grass, trees, ponds and paths; slimes sit at fixed spots and get stronger
// the farther they are from the start plaza in the middle. Battles are turn-based: each student answers a math
// question (no time limit), a right answer hits for their slingshot damage, then the slime takes its turn.
// The world is a pure function of its seed, so every screen builds the same map; the server only shares
// positions, slime HP and progress. No DOM, no text shown to players beyond names.
(function(root,factory){ if (typeof module==="object"&&module.exports) module.exports=factory(); else root.SLIME=factory(); })(this,function(){
"use strict";
const T={
  W:84, H:84,                 // world size in tiles
  plaza:5,                    // start plaza radius (safe: no slimes, defense refills fast)
  noSlime:9,                  // no slimes this close to the middle
  spacing:5,                  // one slime spot per spacing×spacing cell (jittered)
  ring:7,                     // every `ring` tiles farther out = +1 slime level
  maxLevel:8,
  speed:4.2,                  // walking speed, tiles/s
  near:2.4,                   // how close you must be to see a slime's card / attack it
  seeFar:13,                  // other players and slimes farther than this aren't drawn (and the server sends less)
  baseDef:20,                 // max defense with no armor (armor comes with the shop)
  regenEvery:4,               // +1 defense every N s outside battles (plaza: every 1 s)
  respawn:15,                 // s before a defeated slime's spot gets a new slime
  turnGap:4,
  shields:22, quorum:0.66,                 // shield pickups lying around the island (+shieldDef defense each, back after shieldBack s)
  shieldDef:10, shieldBack:45,
  refillCost:6,               // shop: juice box = full defense
  pracGap:1.4,                // practice range: one answer per this many s at most
  pracDaily:30,               // practice range: most XP a day (battles stay the main way to grow)
  upAfter:3, downAfter:2,     // adaptive math: right answers in a row to move up a step, wrong in a row to move down
  readyAfter:8,               // right answers in a row on Hard → tell the teacher the student may be ready for harder questions
  helpAfter:4,                // wrong answers in a row on Low → tell the teacher the student may need help                  // a full turn on screen (your attack + the slime's) takes ≥ ~6 s; the server refuses answers closer than 70 % of this
};
// the slimes: cute, colourful, nothing scary. Damage only makes them smaller.
const KINDS=[
  { id:"gumdrop",   name:"Gumdrop Slime",    body:"#6fd46b", dark:"#3f9a3c" },
  { id:"blueberry", name:"Blueberry Slime",  body:"#6aa8ff", dark:"#3b6fc4" },
  { id:"bubblegum", name:"Bubblegum Slime",  body:"#ff8fc8", dark:"#cf5a98" },
  { id:"lemon",     name:"Lemon Drop Slime", body:"#ffe066", dark:"#c9a72a" },
  { id:"grape",     name:"Grape Jelly Slime",body:"#b18cff", dark:"#7651c9" },
  { id:"mint",      name:"Minty Slime",      body:"#6ee7d0", dark:"#2fa892" },
  { id:"pudding",   name:"Pudding Slime",    body:"#ffb86b", dark:"#c97f2f" },
];
// slime stats by level (hp = how many hits it takes, atk = defense it knocks off you each turn)
const slimeStats=lvl=>({ hp:8+6*(lvl-1), atk:1+lvl, gold:3+2*lvl, xp:6+4*lvl });
// player progress: XP to go from level L to L+1; damage grows a little with level until the shop's slingshots arrive
const xpNeed=L=>20*L;
function levelOf(xp){ let L=1; while (xp>=xpNeed(L) && L<99){ xp-=xpNeed(L); L++; } return { level:L, into:xp, need:xpNeed(L) }; }
// ---- the shop. Everything is visible; items unlock by level and cost gold. Slingshots set damage,
// armor (a hat + something to wear) adds to max defense. Silly, everyday stuff only.
const SLINGS=[
  { id:"twig",    name:"Twig Slingshot",          lvl:1, cost:0,   dmg:3,  col:"#8a5a35" },
  { id:"oak",     name:"Sturdy Oak Slingshot",    lvl:2, cost:25,  dmg:5,  col:"#b9783f" },
  { id:"bouncy",  name:"Super Bouncy Slingshot",  lvl:3, cost:60,  dmg:7,  col:"#ff7eb6" },
  { id:"star",    name:"Star Slingshot",          lvl:5, cost:140, dmg:10, col:"#ffc531" },
  { id:"rainbow", name:"Rainbow Slingshot",       lvl:7, cost:260, dmg:14, col:"#7c5cff" },
];
const HATS=[
  { id:"none",     name:"No hat",               lvl:1, cost:0,   def:0 },
  { id:"ballcap",  name:"Baseball Helmet",      lvl:1, cost:15,  def:5 },
  { id:"bike",     name:"Bike Helmet",          lvl:3, cost:50,  def:10 },
  { id:"colander", name:"Spaghetti Colander",   lvl:5, cost:110, def:16 },
  { id:"pot",      name:"Saucepan Helmet",      lvl:7, cost:220, def:24 },
];
const SUITS=[
  { id:"none",    name:"Just my shirt",         lvl:1, cost:0,   def:0 },
  { id:"cushion", name:"Couch-Cushion Vest",    lvl:2, cost:30,  def:8 },
  { id:"turtle",  name:"Turtle Shell",          lvl:4, cost:90,  def:15 },
  { id:"pillow",  name:"Pillow Fort Armor",     lvl:6, cost:180, def:24 },
  { id:"bubble",  name:"Bubble-Wrap Suit",      lvl:8, cost:300, def:35 },
];
const SHOP={ sling:SLINGS, hat:HATS, suit:SUITS };
const item=(slot,id)=>(SHOP[slot]||[]).find(i=>i.id===id)||SHOP[slot][0];
// gear = { sling, hat, suit, own:[ "slot:id", … ] }
const newGear=()=>({ sling:"twig", hat:"none", suit:"none", own:[] });
const owns=(g,slot,id)=>item(slot,id).cost===0||g.own.includes(slot+":"+id);
const playerDamage=(level,g)=>item("sling",g&&g.sling).dmg+Math.floor((level-1)/2);
const maxDefense=g=>T.baseDef+(g?item("hat",g.hat).def+item("suit",g.suit).def:0);
// can this player buy (or wear) it? → null if yes, else the reason
function shopCheck(g,level,gold,slot,id){
  const it=(SHOP[slot]||[]).find(i=>i.id===id); if (!it) return "nope";
  if (owns(g,slot,id)) return null;
  if (level<it.lvl) return "level"; if (gold<it.cost) return "gold"; return null;
}
// ---- math steps (the teacher sets Low / Medium / Hard; each student moves along them on their own)
const TIER_NAMES=["Low","Medium","Hard"];
const defaultTiers=(mode="add")=>[[mode,"1"],[mode,"12"],[mode,"2"]];
const MODES=["add","sub","mul","div","money"];
function cleanTiers(t){ if (!Array.isArray(t)||t.length!==3) return null;
  const out=t.map(r=>Array.isArray(r)&&MODES.includes(r[0])&&["1","12","2"].includes(String(r[1]))?[r[0],String(r[1])]:null);
  return out.every(Boolean)?out:null; }
// one answer moves the student's step: returns { tier, up, down, ready, help } (and updates the streak counters on st)
function adapt(st,ok){
  const r={ tier:st.tier|0, up:false, down:false, ready:false, help:false };
  if (ok){ st.runR=(st.runR|0)+1; st.runW=0; } else { st.runW=(st.runW|0)+1; st.runR=0; }
  if (ok && st.runR>=T.upAfter && r.tier<2){ r.tier++; r.up=true; st.runR=0; }
  else if (!ok && st.runW>=T.downAfter && r.tier>0){ r.tier--; r.down=true; st.runW=0; }
  if (r.tier===2 && ok && st.runR>=T.readyAfter){ r.ready=true; st.runR=0; }
  if (r.tier===0 && !ok && st.runW>=T.helpAfter){ r.help=true; st.runW=0; }
  st.tier=r.tier; return r;
}
// days in a row: dayNum = whole days since 1970 (server clock)
const dayNum=ms=>Math.floor(ms/86400000);
const streakBonus=n=>5*Math.min(n,5);                         // XP for showing up: 5, 10 … 25 a day

// ---- seeded randomness
function rng(seed){ let s=(seed>>>0)||1; return ()=>{ s^=s<<13; s>>>=0; s^=s>>>17; s^=s<<5; s>>>=0; return s/4294967296; }; }
function hash2(x,y,seed){ let h=(x*374761393+y*668265263+seed*2246822519)>>>0; h=Math.imul(h^(h>>>13),1274126177)>>>0; return ((h^(h>>>16))>>>0)/4294967296; }
function noise(x,y,seed,scale){                                     // smooth value noise, 0..1
  const fx=x/scale, fy=y/scale, x0=Math.floor(fx), y0=Math.floor(fy), tx=fx-x0, ty=fy-y0;
  const s=t=>t*t*(3-2*t), a=hash2(x0,y0,seed), b=hash2(x0+1,y0,seed), c=hash2(x0,y0+1,seed), d=hash2(x0+1,y0+1,seed);
  return (a+(b-a)*s(tx))+((c+(d-c)*s(tx))-(a+(b-a)*s(tx)))*s(ty);
}

// ---- the world. Tiles: 0 grass · 1 path · 2 plaza · 3 water · 4 tree · 5 rock · 6 flowers · 7 sand · 8 fountain
const BLOCK=new Set([3,4,5,8]);
function makeWorld(seed){
  const { W,H }=T, cx=W/2, cy=H/2, tiles=new Uint8Array(W*H);
  for (let y=0;y<H;y++) for (let x=0;x<W;x++){
    const d=Math.hypot(x+0.5-cx,y+0.5-cy), edge=Math.min(x,y,W-1-x,H-1-y);
    let t=0;
    const wet=noise(x,y,seed,9)*0.75+noise(x,y,seed+7,4)*0.25, wood=noise(x,y,seed+3,6);
    if (edge<2) t=3;                                                  // the island is surrounded by water
    else if (edge<3) t=7;
    else if (wet>0.72 && d>T.noSlime) t=3;
    else if (wet>0.68 && d>T.noSlime) t=7;
    else if (wood>0.66 && d>T.plaza+2) t=hash2(x,y,seed+11)<0.85?4:5;
    else if (hash2(x,y,seed+5)<0.035 && d>T.plaza+2) t=5;
    else if (noise(x,y,seed+9,5)>0.7) t=6;
    tiles[y*W+x]=t;
  }
  // paths: a cross and a ring road, so every area can be reached; then the plaza on top
  const put=(x,y,t)=>{ if (x>=3&&y>=3&&x<W-3&&y<H-3) tiles[y*W+x]=t; };
  for (let i=3;i<W-3;i++){ put(i,cy|0,1); put(i,(cy|0)-1,1); put(cx|0,i,1); put((cx|0)-1,i,1); }
  for (let a=0;a<Math.PI*2;a+=0.005){ for (const r of [17,30]){ const x=Math.floor(cx+Math.cos(a)*r), y=Math.floor(cy+Math.sin(a)*r); put(x,y,1); put(x+1,y,1); put(x,y+1,1); } }   // 2 wide: reads as one road
  for (let y=0;y<H;y++) for (let x=0;x<W;x++) if (Math.hypot(x+0.5-cx,y+0.5-cy)<=T.plaza) tiles[y*W+x]=2;
  for (const [dx,dy] of [[-1,-1],[0,-1],[-1,0],[0,0]]) tiles[((cy|0)+dy)*W+(cx|0)+dx]=8;                 // the fountain
  // what you can walk to from the plaza (slime spots must be reachable)
  const reach=new Uint8Array(W*H), q=[[(cx|0)+2,cy|0]]; reach[(cy|0)*W+(cx|0)+2]=1;   // flood from just beside the fountain
  while (q.length){ const [x,y]=q.pop(); for (const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]]){ const nx=x+dx, ny=y+dy, i=ny*W+nx;
    if (nx>=0&&ny>=0&&nx<W&&ny<H&&!reach[i]&&!BLOCK.has(tiles[i])){ reach[i]=1; q.push([nx,ny]); } } }
  // slime spots: one per cell, jittered, on open ground you can reach, never in the middle
  const spots=[], r=rng(seed*31+17);
  for (let gy=0;gy<H;gy+=T.spacing) for (let gx=0;gx<W;gx+=T.spacing){
    for (let k=0;k<6;k++){
      const x=gx+1+(r()*(T.spacing-2)|0), y=gy+1+(r()*(T.spacing-2)|0);
      if (x<3||y<3||x>=W-3||y>=H-3) continue;
      const t=tiles[y*W+x], d=Math.hypot(x+0.5-cx,y+0.5-cy);
      if (BLOCK.has(t) || !reach[y*W+x] || d<T.noSlime) continue;
      spots.push({ id:spots.length+1, x:x+0.5, y:y+0.5, level:Math.min(T.maxLevel,1+Math.floor((d-T.noSlime)/T.ring)) });
      break;
    }
  }
  // shield pickups: on open ground you can reach, away from slime spots and the plaza
  const shields=[], r2=rng(seed*7+3);
  for (let k=0;k<4000 && shields.length<T.shields;k++){
    const x=3+(r2()*(W-6)|0), y=3+(r2()*(H-6)|0), i=y*W+x, d=Math.hypot(x+0.5-cx,y+0.5-cy);
    if (BLOCK.has(tiles[i])||!reach[i]||d<T.plaza+3) continue;
    if (spots.some(s=>Math.hypot(s.x-x-0.5,s.y-y-0.5)<2.5)||shields.some(s=>Math.hypot(s.x-x-0.5,s.y-y-0.5)<9)) continue;
    shields.push({ id:shields.length+1, x:x+0.5, y:y+0.5 });
  }
  // the plaza's shop stall and practice range (walk up to them; they don't block)
  const shop={ x:cx+0.5, y:cy-3.6 }, range={ x:cx-3.6, y:cy+0.5 };
  return { seed, W, H, cx, cy, tiles, spots, shields, shop, range };
}
const tileAt=(w,x,y)=>{ x=Math.floor(x); y=Math.floor(y); return x<0||y<0||x>=w.W||y>=w.H?3:w.tiles[y*w.W+x]; };
const walkable=(w,x,y)=>!BLOCK.has(tileAt(w,x,y));
// move from (x,y) by (dx,dy), sliding along walls. Feet are a small circle so you can't clip corners.
function move(w,x,y,dx,dy){
  const R=0.25, ok=(px,py)=>walkable(w,px-R,py-R)&&walkable(w,px+R,py-R)&&walkable(w,px-R,py+R)&&walkable(w,px+R,py+R);
  if (ok(x+dx,y+dy)) return [x+dx,y+dy];
  if (dx && ok(x+dx,y)) return [x+dx,y];
  if (dy && ok(x,y+dy)) return [x,y+dy];
  return [x,y];
}
const inPlaza=(w,x,y)=>Math.hypot(x-w.cx,y-w.cy)<=T.plaza;
// a fresh slime for a spot (same level, a kind picked by the spot + how many times it has respawned)
function spawnSlime(spot,gen,seed){
  const k=KINDS[(hash2(spot.id,gen,seed)*KINDS.length)|0], st=slimeStats(spot.level);
  return { id:spot.id, x:spot.x, y:spot.y, kind:k.id, level:spot.level, hp:st.hp, max:st.hp, atk:st.atk, gold:st.gold, xp:st.xp, alive:true, gen };
}
const kindOf=id=>KINDS.find(k=>k.id===id)||KINDS[0];

// ---- battles (server side). Each student has their OWN turn loop with the slime: answer → hit or miss → the slime
// bonks them back. Everyone in the battle fights the same slime at once. Fail-safe: the slime can't be beaten
// until at least T.quorum (66%) of the students in the battle have made an answer attempt (its HP stays at 1 until then).
// Students never see this hold: their hit plays out like any other, so nobody is told to wait for a classmate.
function battleHit(slime,battle,pid,ok,dmg){
  const m=battle.members.get(pid); if (!m) return null;
  m.tried=true; m.answers++; if (ok) m.right++;
  let hit=0;
  if (ok){ hit=Math.min(dmg,slime.hp); slime.hp-=hit;
    const all=[...battle.members.values()], enough=all.filter(q=>q.tried).length>=Math.ceil(all.length*T.quorum-1e-9);
    if (slime.hp<=0 && !enough){ slime.hp=1; hit=Math.max(0,hit-1); } }
  return { hit, beaten:slime.hp<=0 };
}

return { T, KINDS, BLOCK, slimeStats, xpNeed, levelOf, playerDamage, maxDefense, SLINGS, HATS, SUITS, SHOP, item, newGear, owns, shopCheck, TIER_NAMES, defaultTiers, cleanTiers, adapt, dayNum, streakBonus, rng, hash2, makeWorld, tileAt, walkable, move, inPlaza, spawnSlime, kindOf, battleHit };
});
