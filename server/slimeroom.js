// Slime Quest room: a class world that stays open while anyone is in it. Up to 40 students + a teacher.
// The server keeps only what everyone must agree on: where players are, each slime's HP, who is in which battle,
// and each student's gold / XP / defense. Walking, drawing and checking answers happen on the student's computer.
//
// Client → server (all wrapped as sq{a,…} by the gateway):
//   mv{x,y} (~5/s while walking) · atk{id} (start or join a battle) · ans{ok,q,v,ms} (one answer, right or wrong, + what was asked/typed/how long)
//   run{} (leave a battle) · look{lk} (character) · buy{sl,it} (shop: buy or wear) · juice{} (shop: full defense) · prac{ok,q,v,ms} (practice range)
//   tier{tiers} (host: Low/Medium/Hard) · stats{} (teacher: question stats)
// Server → client:
//   start{seed,players,slimes,mode,digits,teacher} · ps{p:[[pid,x10,y10,battle]]} · sl{s:[[id,kind,level,hp,max,alive,n]]}
//   me{gold,xp,level,into,need,def,max,dmg,beaten} (only to you) · bt{id,hp,max,m:[[pid,name,color,def,max]]} (battle members)
//   hit{ok,hit,hp,sdmg,def,tier,step} (only to you) · won{gold,xp,level,up} · home{x,y} (defense hit 0: bounced back to the plaza)
//   gr{pid,g} (someone's gear changed) · sh{d:[ids of shields picked up]} · got{k,…} (you picked up / bought / earned something)
//   tiers{tiers} · alert{pid,name,k:"ready"|"help"} (teacher only) · stats{rows,missed} (teacher only)
"use strict";
const { RoomBase }=require("./roombase");
const db=require("./db");
const S=require("../shared/slime.js");
const HOOPS=require("../shared/hoops.js");
const { T }=S;

const MAX_PLAYERS=41;                 // 40 students + the teacher
const TICK_MS=200;
const LOOK_RE=/^h[0-4]\.[0-9a-f]{6}\.[0-9a-f]{6}$/;   // must match the page's LOOK_RE

class SlimeRoom extends RoomBase {
  constructor(code, isPublic, bus, instanceId, onClose){
    super(code, isPublic, bus, instanceId, onClose, "slime", MAX_PLAYERS);
    this.players=new Map(); this.nextPid=1; this.host=0; this.mode="add"; this.tiers=S.defaultTiers("add"); this.shieldsDown=new Map();
    this.seed=1+(Math.random()*1e9|0); this.world=null; this.slimes=new Map(); this.battles=new Map(); this.timer=null;
    this.game={ ranking:()=>this.ranking() };                     // for the teacher's live board
  }
  humanCount(){ return this.players.size; }
  connectedCount(){ let n=0; for (const p of this.players.values()) if (p.connected) n++; return n; }
  canReconnect(){ for (const p of this.players.values()) if (!p.connected) return true; return false; }
  cleanup(){ clearInterval(this.timer); for (const p of this.players.values()) this.save(p,true); }
  byCid(cid){ for (const p of this.players.values()) if (p.cid===cid) return p; return null; }
  freeColor(){ const used=new Set([...this.players.values()].map(p=>p.color)); for (let i=0;i<MAX_PLAYERS;i++) if (!used.has(i)) return i; return 0; }
  roster(){ return [...this.players.values()].map(p=>({ pid:p.pid, name:p.name, color:p.color, connected:p.connected })); }
  lobby(){
    return this.send({ t:"lobby", game:"slime", code:this.code, pub:this.isPublic, state:this.state, max:MAX_PLAYERS,
      host:this.host, teacher:this.teacher, mode:this.mode, tiers:this.tiers, players:this.roster() });
  }
  handle(msg){
    const p=this.byCid(msg.cid);
    switch (msg.t){
      case "join": return this.join(msg);
      case "start": if (p && p.pid===this.host && this.state==="lobby") this.startGame(); return;
      case "teacher": return this.makeTeacher(p,msg.acct);
      case "iam": this.handleIam(p,msg); if (p && p.student) this.load(p); return;
      case "mode": if (p && p.pid===this.host && HOOPS.MODES.includes(msg.mode)){ this.mode=msg.mode; this.tiers=this.tiers.map(r=>[msg.mode,r[1]]); this.lobby(); this.settings(); } return;
      case "sq": return this.act(p,msg);
      case "leave": case "drop":
        if (!p) return;
        this.leaveBattle(p); this.save(p,true);
        if (msg.t==="drop") p.connected=false; else this.players.delete(p.pid);
        if (p.pid===this.teacher && msg.t==="leave") this.teacher=0;
        if (p.pid===this.host) this.pickHost();
        this.register(); this.lobby(); this.checkEmpty(); return;
    }
  }
  freshProg(){ return { gold:0, xp:0, def:S.maxDefense(), beaten:0, answers:0, right:0, gear:S.newGear(), tier:0, runR:0, runW:0, streak:0, day:0, pracDay:0, pracXp:0, ms:0 }; }
  maxDef(p){ return S.maxDefense(p.prog.gear); }
  gearStr(p){ const g=p.prog.gear; return `${g.sling}.${g.hat}.${g.suit}`; }
  pickHost(){ const n=[...this.players.values()].find(q=>q.connected); this.host=n?n.pid:0; }
  // the teacher can change Low / Medium / Hard while the world is running
  settings(){ if (this.state==="playing") this.send({ t:"tiers", tiers:this.tiers }); }
  join({cid,name,token}){
    let p=token?[...this.players.values()].find(q=>q.token===token):null;
    if (p) Object.assign(p,{ cid,name,connected:true });
    else {
      if (this.players.size>=MAX_PLAYERS) return this.send({ t:"error", code:"full", msg:"This world is full (40 players)." },cid);
      p={ pid:this.nextPid++, cid, name, token, connected:true, color:this.freeColor(), x:0, y:0, moved:0, battle:0, lastAns:0,
        prog:this.freshProg(), regen:0, log:[] };
      this.players.set(p.pid,p);
      if (this.world) this.placeAtPlaza(p);
      if (this.state==="playing") this.send({ t:"addp", p:this.pubPlayer(p) });
    }
    if (!this.host || !this.players.get(this.host)?.connected) this.host=p.pid;
    this.emptySince=0; this.saveSession(token);
    this.send({ t:"joined", code:this.code, game:"slime", pid:p.pid },cid);
    this.register(); this.lobby();
    if (this.teacher && p.pid!==this.teacher) this.askIdentity(p);
    if (this.state==="playing") this.welcome(p);                    // anyone can walk into a running world
  }
  // ---- the world opens
  startGame(){
    if (this.state!=="lobby") return;
    this.world=S.makeWorld(this.seed);
    for (const sp of this.world.spots) this.slimes.set(sp.id,S.spawnSlime(sp,0,this.seed));
    for (const p of this.players.values()) this.placeAtPlaza(p);
    this.state="playing"; this.register(); this.lobby();
    for (const p of this.players.values()) if (p.connected) this.welcome(p);
    this.timer=setInterval(()=>this.tick(),TICK_MS);
  }
  placeAtPlaza(p){ const a=Math.random()*Math.PI*2, r=2.2+Math.random()*(T.plaza-3); p.x=this.world.cx+Math.cos(a)*r; p.y=this.world.cy+Math.sin(a)*r; p.moved=Date.now(); }   // around the fountain
  pubPlayer(p){ const L=S.levelOf(p.prog.xp); return { pid:p.pid, name:p.name, color:p.color, x:p.x, y:p.y, level:L.level, connected:p.connected, look:p.look||null, gear:this.gearStr(p) }; }
  slimeRow(s){ const b=this.battles.get(s.id); return [s.id,s.kind,s.level,s.hp,s.max,s.alive?1:0,b?b.members.size:0]; }
  welcome(p){
    this.send({ t:"start", seed:this.seed, teacher:this.teacher, mode:this.mode, tiers:this.tiers, sh:[...this.shieldsDown.keys()],
      players:[...this.players.values()].filter(q=>q.pid!==this.teacher).map(q=>this.pubPlayer(q)),
      slimes:[...this.slimes.values()].map(s=>this.slimeRow(s)) },p.cid);
    if (p.pid!==this.teacher){ this.sendMe(p); if (p.battle) this.sendBattle(p.battle); }
  }
  sendMe(p){
    const L=S.levelOf(p.prog.xp), g=p.prog;
    this.send({ t:"me", gold:g.gold, xp:g.xp, level:L.level, into:L.into, need:L.need, def:g.def, max:this.maxDef(p), dmg:S.playerDamage(L.level,g.gear), beaten:g.beaten,
      gear:g.gear, tier:g.tier, streak:g.streak, pracLeft:Math.max(0,T.pracDaily-(g.pracDay===S.dayNum(Date.now())?g.pracXp:0)), x:p.x, y:p.y },p.cid);
  }
  // ---- player actions
  act(p,m){
    if (p && m.a==="tier" && p.pid===this.host){ const t=S.cleanTiers(m.tiers); if (t){ this.tiers=t; this.mode=t[0][0]; this.lobby(); this.settings(); } return; }
    if (p && m.a==="stat" && p.pid===this.teacher) return this.send({ t:"stats", ...this.stats() },p.cid);
    if (!p || this.state!=="playing" || p.pid===this.teacher || !this.world) return;
    const now=Date.now();
    if (m.a==="mv"){
      if (p.battle) return;                                                    // you stand still while fighting
      const x=+m.x, y=+m.y; if (!isFinite(x)||!isFinite(y)) return;
      const far=Math.hypot(x-p.x,y-p.y), allowed=T.speed*Math.max(0.2,(now-p.moved)/1000)*1.6+0.6;
      if (far>allowed || !S.walkable(this.world,x,y)) return this.send({ t:"pos", x:p.x, y:p.y },p.cid);   // too far / into a wall: snap back
      p.x=x; p.y=y; p.moved=now; p.dirty=true; return;
    }
    if (m.a==="atk"){
      const s=this.slimes.get(m.id|0);
      if (!s || !s.alive || p.battle || p.prog.def<=0) return;
      if (Math.hypot(s.x-p.x,s.y-p.y)>T.near+0.8) return;
      let b=this.battles.get(s.id);
      if (!b){ b={ id:s.id, members:new Map(), starter:p.pid }; this.battles.set(s.id,b); }
      b.members.set(p.pid,{ pid:p.pid, tried:false, answers:0, right:0 });
      p.battle=s.id; p.lastAns=now; p.dirty=true;
      this.sendBattle(s.id); this.send({ t:"sl", s:[this.slimeRow(s)] }); return;
    }
    if (m.a==="ans"){
      const b=p.battle&&this.battles.get(p.battle), s=b&&this.slimes.get(b.id);
      if (!b || !s || !s.alive) return;
      if (now-p.lastAns<T.turnGap*700) return;                                // one answer per turn
      p.lastAns=now;
      const ok=!!m.ok, L=S.levelOf(p.prog.xp).level;
      const step=this.answered(p,m,ok,"battle");
      const r=S.battleHit(s,b,p.pid,ok,S.playerDamage(L,p.prog.gear));
      if (r.beaten) return this.win(s,b,p,r.hit);
      p.prog.def=Math.max(0,p.prog.def-s.atk);                                 // the slime's turn: it bonks you back
      this.send({ t:"hit", ok, hit:r.hit, hp:s.hp, sdmg:s.atk, def:p.prog.def, tier:p.prog.tier, step },p.cid);
      this.markSave(p);
      if (p.prog.def<=0) this.bounceHome(p);
      this.sendBattle(s.id,{ pid:p.pid, ok }); this.send({ t:"sl", s:[this.slimeRow(s)] }); return;
    }
    if (m.a==="run"){ this.leaveBattle(p); this.sendMe(p); }
    if (m.a==="buy") return this.buy(p,m.sl,m.it);
    if (m.a==="juic"){                                                          // juice box: full defense, at the shop
      if (p.battle || !this.atShop(p) || p.prog.def>=this.maxDef(p)) return;
      if (p.prog.gold<T.refillCost) return this.send({ t:"got", k:"poor" },p.cid);
      p.prog.gold-=T.refillCost; p.prog.def=this.maxDef(p); this.send({ t:"got", k:"juice" },p.cid); this.sendMe(p); this.markSave(p); return;
    }
    if (m.a==="prac"){                                                          // practice range: a little XP, no slime, daily cap
      if (p.battle || Math.hypot(p.x-this.world.range.x,p.y-this.world.range.y)>T.near+1) return;
      if (now-(p.lastPrac||0)<T.pracGap*1000) return; p.lastPrac=now;
      const ok=!!m.ok, g=p.prog, today=S.dayNum(now);
      const step=this.answered(p,m,ok,"practice");
      if (g.pracDay!==today){ g.pracDay=today; g.pracXp=0; }
      let xp=0; if (ok && g.pracXp<T.pracDaily){ xp=1; g.pracXp++; const before=S.levelOf(g.xp).level; g.xp++; if (S.levelOf(g.xp).level>before) this.send({ t:"got", k:"level", level:before+1 },p.cid); }
      this.send({ t:"prac", ok, xp, left:T.pracDaily-g.pracXp, tier:g.tier, step },p.cid); this.sendMe(p); this.markSave(p); return;
    }
    if (m.a==="look" && LOOK_RE.test(m.lk) && m.lk!==p.look){ p.look=m.lk; this.send({ t:"lk", pid:p.pid, lk:p.look }); this.markSave(p); }   // character: base.hair.skin.hair colour.shirt
  }
  // every answer (battle or practice): counts, adaptive step, the teacher's alerts and the question log
  answered(p,m,ok,where){
    const g=p.prog; g.answers++; if (ok) g.right++;
    const ms=Math.max(0,Math.min(600000,+m.ms||0)); g.ms+=ms;
    const was=g.tier, r=S.adapt(g,ok), tiers=this.tiers[was];
    const q=String(m.q||"").replace(/[^0-9+\-×÷\u2212$. =]/g,"").slice(0,20), v=String(m.v||"").replace(/[^0-9$.]/g,"").slice(0,8);
    const row={ q, v, ok, ms, tier:was, at:Date.now() };
    p.log.push(row); if (p.log.length>200) p.log.shift();
    if (this.teacher && (r.ready||r.help)){ const t=this.players.get(this.teacher);
      if (t&&t.connected) this.send({ t:"alert", pid:p.pid, name:p.name, k:r.ready?"ready":"help" },t.cid); }
    const k=this.key(p);
    if (k && q) db.q("insert into slime_answers(class_id,who,q,v,ok,ms,tier,mode,digits,kind) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)",
      [k.c,k.who,q,v,ok,ms,was,tiers[0],tiers[1],where]).catch(e=>console.error("[slime] answer",e.message));
    return r.up?"up":r.down?"down":"";
  }
  atShop(p){ return Math.hypot(p.x-this.world.shop.x,p.y-this.world.shop.y)<=T.near+1; }
  buy(p,slot,id){
    if (p.battle || !this.atShop(p)) return;
    const g=p.prog, L=S.levelOf(g.xp).level, why=S.shopCheck(g.gear,L,g.gold,slot,id);
    if (why) return this.send({ t:"got", k:why==="level"?"locked":why==="gold"?"poor":"nope" },p.cid);
    const it=S.item(slot,id), bought=!S.owns(g.gear,slot,id);
    if (bought){ g.gold-=it.cost; g.gear.own.push(slot+":"+id); }
    const oldMax=this.maxDef(p); g.gear[slot]=id;
    const newMax=this.maxDef(p); if (newMax>oldMax) g.def+=newMax-oldMax; g.def=Math.min(g.def,newMax);   // new armor comes with its defense already full
    this.send({ t:"got", k:bought?"bought":"wear", sl:slot, it:id },p.cid);
    this.send({ t:"gr", pid:p.pid, g:this.gearStr(p) });
    this.sendMe(p); this.markSave(p);
  }
  // teacher: how each student is doing, and which questions the class misses most
  stats(){
    const rows=[...this.players.values()].filter(p=>p.pid!==this.teacher).map(p=>{ const g=p.prog, L=S.levelOf(g.xp).level;
      return { pid:p.pid, name:p.name, level:L, tier:g.tier, answers:g.answers, right:g.right, avg:g.answers?Math.round(g.ms/g.answers/100)/10:0, beaten:g.beaten,
        recent:p.log.slice(-12).map(r=>[r.q,r.v,r.ok?1:0,Math.round(r.ms/100)/10,r.tier]) }; });
    const miss=new Map();
    for (const p of this.players.values()) for (const r of p.log){ if (!r.q) continue; const m=miss.get(r.q)||{ q:r.q, n:0, wrong:0 }; m.n++; if (!r.ok) m.wrong++; miss.set(r.q,m); }
    return { rows, missed:[...miss.values()].filter(m=>m.wrong).sort((a,b)=>b.wrong-a.wrong||b.n-a.n).slice(0,10), tiers:this.tiers };
  }
  sendBattle(id,shot){                                                         // shot = who just fired (pid, ok), so classmates see it
    const b=this.battles.get(id), s=this.slimes.get(id); if (!b||!s) return;
    const msg={ t:"bt", id, hp:s.hp, max:s.max, m:[...b.members.keys()].map(pid=>{ const q=this.players.get(pid); return [pid,q?q.name:"?",q?q.color:0,q?q.prog.def:0,q?this.maxDef(q):20]; }) };
    if (shot) msg.by=[shot.pid,shot.ok?1:0];
    for (const pid of b.members.keys()){ const q=this.players.get(pid); if (q&&q.connected) this.send(msg,q.cid); }
  }
  leaveBattle(p){
    const b=p.battle&&this.battles.get(p.battle); p.battle=0; p.dirty=true;
    if (!b) return;
    b.members.delete(p.pid);
    const s=this.slimes.get(b.id);
    if (!b.members.size){ this.battles.delete(b.id); if (s&&s.alive) s.hp=s.max; }   // nobody left fighting: the slime puffs back up
    else this.sendBattle(b.id);
    if (s) this.send({ t:"sl", s:[this.slimeRow(s)] });
  }
  bounceHome(p){
    this.leaveBattle(p);
    p.prog.def=this.maxDef(p); this.placeAtPlaza(p); p.dirty=true;
    this.send({ t:"home", x:p.x, y:p.y },p.cid); this.sendMe(p); this.markSave(p);
  }
  win(s,b,p,hit){
    s.alive=false; s.hp=0; s.respawnAt=Date.now()+T.respawn*1000;
    this.send({ t:"hit", ok:true, hit, hp:0, sdmg:0, def:p.prog.def },p.cid);
    for (const [pid,m] of b.members){
      const q=this.players.get(pid); if (!q) continue;
      q.battle=0; q.dirty=true;
      if (!m.tried){ if (q.connected) this.send({ t:"won", id:s.id, gold:0, xp:0, level:S.levelOf(q.prog.xp).level, up:false, none:true },q.cid); continue; }   // popped before they answered: no reward
      const before=S.levelOf(q.prog.xp).level, xp=s.xp+(pid!==b.starter?2:0);             // +2 XP for joining a classmate's battle
      q.prog.gold+=s.gold; q.prog.xp+=xp; q.prog.beaten++;
      const L=S.levelOf(q.prog.xp).level;
      if (q.connected){ this.send({ t:"won", id:s.id, gold:s.gold, xp, level:L, up:L>before },q.cid); this.sendMe(q); }
      this.markSave(q);
    }
    this.battles.delete(s.id);
    this.send({ t:"sl", s:[this.slimeRow(s)] });
  }
  // ---- the world's clock: positions out ~5/s, defense refills, slimes come back. Nothing runs with nobody here.
  tick(){
    if (!this.connectedCount()) return;
    const now=Date.now();
    this.ticks=(this.ticks||0)+1;
    let moved=this.ticks%10===0;
    for (const p of this.players.values()) if (p.dirty){ moved=true; p.dirty=false; }
    if (moved) this.send({ t:"ps", p:[...this.players.values()].filter(q=>q.pid!==this.teacher&&q.connected).map(q=>[q.pid,Math.round(q.x*10),Math.round(q.y*10),q.battle]) });
    if (this.ticks%5===0) for (const p of this.players.values()){                              // once a second
      if (p.pid===this.teacher || !p.connected || p.battle || p.prog.def>=this.maxDef(p)) continue;
      const every=S.inPlaza(this.world,p.x,p.y)?1:T.regenEvery;
      if (++p.regen>=every){ p.regen=0; p.prog.def++; this.sendMe(p); }
    }
    // shields: walk over one (not in a battle, defense not full) → +shieldDef; it comes back later
    const gone=[], up=[];
    for (const [id,at] of this.shieldsDown) if (at<=now){ this.shieldsDown.delete(id); up.push(id); }
    for (const p of this.players.values()){
      if (p.pid===this.teacher || !p.connected || p.battle || p.prog.def>=this.maxDef(p)) continue;
      for (const sh of this.world.shields){ if (this.shieldsDown.has(sh.id) || Math.hypot(sh.x-p.x,sh.y-p.y)>0.8) continue;
        this.shieldsDown.set(sh.id,now+T.shieldBack*1000); gone.push(sh.id);
        p.prog.def=Math.min(this.maxDef(p),p.prog.def+T.shieldDef); this.send({ t:"got", k:"shield", n:T.shieldDef },p.cid); this.sendMe(p); this.markSave(p); break; }
    }
    if (gone.length||up.length) this.send({ t:"sh", d:[...this.shieldsDown.keys()] });
    const back=[];
    for (const s of this.slimes.values()) if (!s.alive && s.respawnAt<=now){
      const sp=this.world.spots.find(q=>q.id===s.id); const n=S.spawnSlime(sp,s.gen+1,this.seed); this.slimes.set(s.id,n); back.push(this.slimeRow(n)); }
    if (back.length) this.send({ t:"sl", s:back });
  }
  // ---- teacher's live board: students by slimes beaten, then level
  ranking(){ return [...this.players.values()].filter(p=>p.pid!==this.teacher).map(p=>({ id:p.pid, name:p.name, beaten:p.prog.beaten, level:S.levelOf(p.prog.xp).level }))
    .sort((a,b)=>b.beaten-a.beaten||b.level-a.level); }
  liveRows(){ return this.ranking().map(r=>({ pid:r.id, name:r.name, v:`Lv ${r.level} · ${r.beaten} slime${r.beaten===1?"":"s"}` })); }
  // days in a row: the first visit of a new day gives a little XP (bigger for longer streaks)
  dayCheck(p){
    const g=p.prog, today=S.dayNum(Date.now()); if (g.day===today) return;
    g.streak=g.day===today-1?g.streak+1:1; g.day=today;
    const xp=S.streakBonus(g.streak); g.xp+=xp;
    if (p.connected) this.send({ t:"got", k:"streak", n:g.streak, xp },p.cid);
    this.markSave(p);
  }
  // ---- saved progress (Teacher Mode rooms linked to a class; student = first name + last initial)
  key(p){ const c=this.teacherAcct&&this.teacherAcct.classId; return c&&p.student?{ c, who:p.student.first.toLowerCase()+"|"+(p.student.last||"") }:null; }
  async load(p){
    const k=this.key(p); if (!k || p.loaded || p.loading) return; p.loading=true;     // nothing is saved until the old row is read
    try{
      const row=await db.one("select gold,xp,data from slime_progress where class_id=$1 and who=$2",[k.c,k.who]);
      if (row){ const g=p.prog, d=row.data||{};                                                 // keep anything earned before we knew who they were
        const gear=Object.assign(S.newGear(),d.gear&&typeof d.gear==="object"?d.gear:{});
        gear.own=Array.isArray(gear.own)?gear.own.filter(x=>typeof x==="string").slice(0,40):[];
        for (const sl of ["sling","hat","suit"]) if (!S.owns(gear,sl,gear[sl])) gear[sl]=S.newGear()[sl];
        const max=S.maxDefense(gear);
        p.prog={ gold:row.gold+g.gold, xp:row.xp+g.xp, def:d.def>0?Math.min(max,d.def):max, beaten:(d.beaten|0)+g.beaten, answers:(d.answers|0)+g.answers, right:(d.right|0)+g.right,
          gear, tier:Math.max(0,Math.min(2,d.tier|0)), runR:0, runW:0, streak:d.streak|0, day:d.day|0, pracDay:d.pracDay|0, pracXp:d.pracXp|0, ms:(d.ms|0)+g.ms };
        if (this.gearStr(p)!=="twig.none.none") this.send({ t:"gr", pid:p.pid, g:this.gearStr(p) });
        if (LOOK_RE.test(d.look||"") && d.look!==p.look){ p.look=d.look; this.send({ t:"lk", pid:p.pid, lk:p.look }); } }   // the class's saved character wins over this device's
      p.loaded=true; this.dayCheck(p);
      if (this.state==="playing" && p.connected) this.sendMe(p);
      if (p.look && !(row&&row.data&&row.data.look===p.look)) this.markSave(p);   // a look picked on this device before we knew who they were
    }catch(e){ console.error("[slime] load",e.message); }
    p.loading=false;
  }
  markSave(p){ if (!p.saveT) p.saveT=setTimeout(()=>this.save(p),5000); }
  save(p,now){
    clearTimeout(p.saveT); p.saveT=0;
    const k=this.key(p); if (!k || !p.loaded) return;
    const g=p.prog;
    db.q(`insert into slime_progress(class_id,who,gold,xp,data,updated_at) values($1,$2,$3,$4,$5,now())
      on conflict(class_id,who) do update set gold=excluded.gold, xp=excluded.xp, data=excluded.data, updated_at=now()`,
      [k.c,k.who,g.gold,g.xp,{ def:g.def, beaten:g.beaten, answers:g.answers, right:g.right, look:p.look||null, gear:g.gear, tier:g.tier, streak:g.streak, day:g.day, pracDay:g.pracDay, pracXp:g.pracXp, ms:g.ms }]).catch(e=>console.error("[slime] save",e.message));
  }
}
module.exports={ SlimeRoom, MAX_PLAYERS };
