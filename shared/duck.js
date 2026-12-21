// Duck Attack! — shared simulation (Node: require; browser: window.DUCK for solo mode).
// Spin-off of Bear Attack!: a giant round lily pad on a duck pond, up to 40 players.
// Nobody can fall in by themselves (the pad has a raised rim). Every round one more duck joins;
// all ducks charge across the pad at the same time, and a hit boots you off the pad: no saving yourself.
// Server-authoritative online: clients only send their stick direction.
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.DUCK = factory();
})(typeof self !== "undefined" ? self : this, function () {
"use strict";

// ------------------------------------------------------------
//  TUNING (units ≈ metres, seconds)
// ------------------------------------------------------------
const T = {
  R0: 16, Rmin: 9, shrink: 0.9,       // pad radius, smallest pad, shrink per round
  pR: 0.8, duckR: 1.7,                // body radii
  hitR: 2.3,                          // a duck closer than this boots you (a hair less than duckR + pR)
  out: 2.7,                           // ducks wait in the water this far outside the rim
  maxV: 7,                            // top running speed
  accel: 3.2,                         // how fast speed eases toward your input
  glide: 2.2,                         // how fast you slow down with no input (wet leaf: a little slide)
  bump: 0.85,                         // bounciness when players bump each other
  rim: 0.35,                          // bounciness of the rim
  swim: [4, 2.4, 1.1],              // ducks paddling to their spots: first round, new round, between charges
  warn0: 2.0, warnStep: 0.2, warnMin: 0.7,   // red path warning time, shortened each round
  charges: 3, dashV: 26,
  maxDucks: 10,
  chord: 1.35,                        // how far a path may bend away from straight across (radians)
  safeR: 1.6,                         // every charge leaves at least one spot this big that no duck crosses
  bootV: 24, bootMin: 0.75,           // flying off the pad: speed, shortest flight
  shrinkT: 2.2,
};
const warnFor=round=>Math.max(T.warnMin, T.warn0-(round-1)*T.warnStep);
const ducksFor=round=>Math.min(T.maxDucks, round);

function rng(seed){ let a=seed>>>0; return ()=>{ a=a+0x6D2B79F5|0; let t=Math.imul(a^a>>>15,1|a); t=t+Math.imul(t^t>>>7,61|t)^t; return ((t^t>>>14)>>>0)/4294967296; }; }
// distance from a point to a path [sx,sy,tx,ty]
function pathDist(w,x,y){
  const dx=w[2]-w[0], dy=w[3]-w[1], L2=dx*dx+dy*dy||1, k=Math.max(0,Math.min(1,((x-w[0])*dx+(y-w[1])*dy)/L2));
  return Math.hypot(w[0]+dx*k-x, w[1]+dy*k-y);
}

// ------------------------------------------------------------
//  GAME
//  phases: (swim → warn → dash) × 3 → shrink → swim (one more duck) …  → over
//  events: duck{n}, warn{dur}, dash, boot{id}, splash{id}, shrink{R}, round{n,ducks}, over{winners}
//  player: alive (on the pad) → fly (booted, in the air) → in the pond
// ------------------------------------------------------------
class Game {
  constructor(players, seed=(Math.random()*2**31)|0){
    this.r=rng(seed); this.events=[]; this.time=0;
    this.R=T.R0; this.Rfrom=T.R0; this.Rto=T.R0;
    this.round=1; this.charge=0; this.ducks=[];
    this.players=players.map(p=>this.newPlayer(p));
    this.spawn(); this.addDuck();
    this.startSwim(T.swim[0]);
    this.solo=this.players.length===1;
  }
  newPlayer(p){ return { id:p.id, name:p.name, bot:!!p.bot, x:0, y:0, vx:0, vy:0, ix:0, iy:0, alive:true, fly:0, flyT:0, outT:null, outRound:null, hits:0 }; }
  emit(type,data){ this.events.push(Object.assign({ type },data)); }
  drainEvents(){ const e=this.events; this.events=[]; return e; }
  setPhase(p,dur){ this.phase=p; this.timer=dur; this.phaseDur=dur; }
  alive(){ return this.players.filter(p=>p.alive); }
  // random spread-out spawn over the pad
  spawn(){
    const placed=[];
    for (const p of this.players){
      let best=null, bestD=-1;
      for (let k=0;k<30;k++){
        const a=this.r()*Math.PI*2, d=Math.sqrt(this.r()*0.9)*(this.R-1.5), x=Math.cos(a)*d, y=Math.sin(a)*d;
        let m=Infinity; for (const q of placed) m=Math.min(m,Math.hypot(q.x-x,q.y-y));
        if (m>bestD){ bestD=m; best={ x, y }; } if (m>2.2) break;
      }
      p.x=best.x; p.y=best.y; placed.push(best);
    }
  }
  // late joiner: a fresh player on the current pad, off the red paths and away from everyone else
  addPlayer(pl){
    if (this.players.some(q=>q.id===pl.id) || this.phase==="over") return;
    const w=this.paths()||[]; let best={ x:0, y:0 }, bestD=-Infinity;
    for (let k=0;k<60;k++){
      const a=this.r()*Math.PI*2, d=Math.sqrt(this.r())*(this.R-1.5), x=Math.cos(a)*d, y=Math.sin(a)*d;
      let m=4; for (const p of w) m=Math.min(m,(pathDist(p,x,y)-T.hitR-0.3)*3);
      for (const q of this.alive()) m=Math.min(m,Math.hypot(q.x-x,q.y-y));
      if (m>bestD){ bestD=m; best={ x, y }; }
    }
    this.players.push(Object.assign(this.newPlayer(pl),best));
    this.solo=false;
  }
  setInput(id,ix,iy){ const p=this.players.find(q=>q.id===id); if (!p) return;
    const m=Math.hypot(ix,iy); if (m>1){ ix/=m; iy/=m; } p.ix=ix||0; p.iy=iy||0; }

  // ---- ducks
  addDuck(){
    const a=this.r()*Math.PI*2, d=this.R+T.out+9;                    // swims in from far out on the pond
    this.ducks.push({ x:Math.cos(a)*d, y:Math.sin(a)*d, face:a+Math.PI, a, d, a0:a, d0:d, a1:a, w:null, done:true });
    this.emit("duck",{ n:this.ducks.length });
  }
  paths(){ return this.phase==="warn"||this.phase==="dash"?this.ducks.map(k=>k.w):null; }
  // choose where every duck charges next. One random spot on the pad is always left safe.
  pickPaths(){
    const D=this.R+T.out, sa=this.r()*Math.PI*2, sd=Math.sqrt(this.r())*(this.R-T.pR), sx=Math.cos(sa)*sd, sy=Math.sin(sa)*sd, plan=[];
    this.safe=[sx,sy];
    for (const q of this.ducks){
      let best=null, bestM=-Infinity;
      for (let k=0;k<80;k++){
        const a=q.a+(this.r()*2-1)*(k<40?1.3:Math.PI), b=a+Math.PI+(this.r()*2-1)*T.chord;
        const w=[Math.cos(a)*D,Math.sin(a)*D,Math.cos(b)*D,Math.sin(b)*D];
        const spot=pathDist(w,sx,sy)-T.hitR-T.safeR;                            // stay clear of the safe spot…
        let gap=0; for (const p of plan) gap=Math.min(gap,Math.hypot(p.w[0]-w[0],p.w[1]-w[1])-T.duckR*1.8);   // …and don't wait on top of another duck
        const m=Math.min(0,spot)*100+gap;
        if (m>bestM){ bestM=m; best={ a, b, w }; } if (m>=0) break;
      }
      plan.push(best);
    }
    return plan;
  }
  startSwim(dur){
    const plan=this.pickPaths();
    this.ducks.forEach((k,i)=>{ k.a0=k.a; k.d0=k.d; k.a1=plan[i].a; k.b=plan[i].b; k.w=plan[i].w; });
    this.setPhase("swim",dur);
  }

  step(dt){
    if (this.phase==="over") return;
    this.time+=dt; this.timer-=dt;
    // ---- ducks / phase machine
    switch (this.phase){
      case "swim": {                                                 // paddle around the rim to the start of the next path
        const k=1-Math.max(0,this.timer)/this.phaseDur, e=Math.min(1,k/0.85), s=e*e*(3-2*e), D=this.R+T.out;
        for (const q of this.ducks){ const px=q.x, py=q.y;
          q.a=q.a0+(q.a1-q.a0)*s; q.d=q.d0+(D-q.d0)*s; q.x=Math.cos(q.a)*q.d; q.y=Math.sin(q.a)*q.d;
          const mx=q.x-px, my=q.y-py;
          if (Math.hypot(mx,my)>0.02) q.face=Math.atan2(my,mx); else if (e>=1) q.face=Math.atan2(q.w[3]-q.w[1],q.w[2]-q.w[0]); }
        if (this.timer<=0){ const dur=warnFor(this.round);
          for (const q of this.ducks) q.face=Math.atan2(q.w[3]-q.w[1],q.w[2]-q.w[0]);
          this.setPhase("warn",dur); this.emit("warn",{ dur }); }
        break; }
      case "warn": if (this.timer<=0){ for (const q of this.ducks) q.done=false; this.setPhase("dash",99); this.emit("dash",{}); } break;
      case "dash": {
        for (const q of this.ducks){ if (q.done) continue;
          const rx=q.w[2]-q.x, ry=q.w[3]-q.y, rem=Math.hypot(rx,ry), L=T.dashV*dt;
          if (rem<=L){ q.x=q.w[2]; q.y=q.w[3]; q.a=q.b; q.d=this.R+T.out; q.done=true; }
          else { q.x+=rx/rem*L; q.y+=ry/rem*L; } }
        break; }
      case "shrink": {
        const k=1-Math.max(0,this.timer)/T.shrinkT, e=k*k*(3-2*k);
        this.R=this.Rfrom+(this.Rto-this.Rfrom)*e;
        for (const q of this.ducks){ q.d=this.R+T.out; q.x=Math.cos(q.a)*q.d; q.y=Math.sin(q.a)*q.d; q.face=q.a+Math.PI; }
        if (this.timer<=0){ this.R=this.Rto; this.round++; this.charge=0;
          if (this.ducks.length<ducksFor(this.round)) this.addDuck();
          this.emit("round",{ n:this.round, ducks:this.ducks.length }); this.startSwim(T.swim[1]); }
        break; }
    }
    // ---- players on the pad: speed eases toward the stick, a little slide when you let go
    const A=this.alive();
    for (const p of A){
      const hasIn=p.ix||p.iy, k=1-Math.exp(-(hasIn?T.accel:T.glide)*dt);
      p.vx+=(p.ix*T.maxV-p.vx)*k; p.vy+=(p.iy*T.maxV-p.vy)*k;
      p.x+=p.vx*dt; p.y+=p.vy*dt;
    }
    // ---- player bumps (soft, a bit bouncy)
    for (let i=0;i<A.length;i++) for (let j=i+1;j<A.length;j++){
      const p=A[i], q=A[j], dx=q.x-p.x, dy=q.y-p.y, d=Math.hypot(dx,dy), min=T.pR*2;
      if (d>=min||d===0) continue;
      const nx=dx/d, ny=dy/d, over=(min-d)/2;
      p.x-=nx*over; p.y-=ny*over; q.x+=nx*over; q.y+=ny*over;
      const rel=(q.vx-p.vx)*nx+(q.vy-p.vy)*ny;
      if (rel<0){ const j2=-(1+T.bump)*rel/2; p.vx-=j2*nx; p.vy-=j2*ny; q.vx+=j2*nx; q.vy+=j2*ny; }
    }
    // ---- the raised rim: you can never fall in by yourself (also herds everyone inward while the pad shrinks)
    for (const p of A){ const d=Math.hypot(p.x,p.y), lim=this.R-T.pR;
      if (d>lim){ const ux=p.x/d, uy=p.y/d; p.x=ux*lim; p.y=uy*lim; const out=p.vx*ux+p.vy*uy; if (out>0){ p.vx-=out*(1+T.rim)*ux; p.vy-=out*(1+T.rim)*uy; } } }
    // ---- a charging duck boots you: straight off the side, no steering
    if (this.phase==="dash"){
      for (const q of this.ducks){ if (q.done) continue;
        for (const p of A) if (p.alive && Math.hypot(p.x-q.x,p.y-q.y)<T.hitR) this.boot(p,q); }
      if (this.ducks.every(q=>q.done)){ this.charge++; if (this.charge>=T.charges) this.startShrink(); else this.startSwim(T.swim[2]); }
    }
    // ---- booted players fly over the rim → SPLASH!
    for (const p of this.players) if (p.fly>0){
      p.x+=p.vx*dt; p.y+=p.vy*dt; p.fly=Math.max(0,p.fly-dt);
      if (!p.fly){ p.vx=p.vy=0; this.emit("splash",{ id:p.id }); }
    }
    // ---- game over: one left on the pad (or nobody), once everyone in the air has landed
    const left=this.alive();
    if (((!this.solo && left.length<=1) || !left.length) && !this.players.some(p=>p.fly>0)){
      const winners=left.length?[left[0].id]:this.lastOut();
      this.setPhase("over",0); this.emit("over",{ winners });
    }
  }
  boot(p,q){
    const ux=Math.cos(q.face), uy=Math.sin(q.face), dx=p.x-q.x, dy=p.y-q.y, d=Math.hypot(dx,dy)||1;
    let vx=ux*0.75+dx/d*0.6, vy=uy*0.75+dy/d*0.6; const m=Math.hypot(vx,vy);
    if (m<0.05){ vx=ux; vy=uy; } else { vx/=m; vy/=m; }
    const D=this.R+T.out+0.6, b=p.x*vx+p.y*vy, dist=-b+Math.sqrt(Math.max(0,b*b-(p.x*p.x+p.y*p.y)+D*D));   // to the water past the rim
    p.flyT=p.fly=Math.max(T.bootMin,dist/T.bootV); p.vx=vx*dist/p.flyT; p.vy=vy*dist/p.flyT;
    p.alive=false; p.hits++; p.outT=this.time; p.outRound=this.round; this.emit("boot",{ id:p.id });
  }
  lastOut(){ const t=Math.max(...this.players.map(p=>p.outT??-1)); return this.players.filter(p=>p.outT===t).map(p=>p.id); }
  startShrink(){
    this.Rfrom=this.R; this.Rto=Math.max(T.Rmin,this.R*T.shrink);
    this.setPhase("shrink",T.shrinkT); this.emit("shrink",{ R:this.Rto });
  }
  // final ranking: still on the pad first, then whoever stayed on longest
  ranking(){
    return [...this.players].sort((a,b)=>(b.alive-a.alive)||((b.outT??1e9)-(a.outT??1e9)))
      .map(p=>({ id:p.id, name:p.name, alive:p.alive, time:p.alive?this.time:p.outT, rounds:(p.alive?this.round:p.outRound)-1, hits:p.hits }));
  }
  // p: [id, x, y, 1 on the pad · 2 flying · 0 in the pond, how far through the flight 0–1]
  snapshot(){
    const r=v=>Math.round(v*100)/100, w=this.paths();
    return { ph:this.phase, tm:r(this.timer), pd:r(this.phaseDur), rd:this.round, dn:this.charge, R:r(this.R),
      d:this.ducks.map(q=>[r(q.x),r(q.y),r(q.face)]), w:w?w.map(p=>p.map(r)):null,
      p:this.players.map(p=>[p.id,r(p.x),r(p.y),p.alive?1:p.fly>0?2:0,p.fly>0?r(1-p.fly/p.flyT):0]) };
  }
}

// ------------------------------------------------------------
//  BOT (solo mode): run to the nearest spot no duck will cross
// ------------------------------------------------------------
function botThink(g, p, bot){
  bot.t-=1/30; if (bot.t>0) return; bot.t=bot.react*(0.6+g.r()*0.8);
  const w=g.paths(); let fx=0, fy=0;
  if (!w) bot.see=false;
  else if (!bot.see){ bot.see=true; bot.wait=g.r()<bot.blind?1:0; }            // sometimes slow to notice
  if (w && bot.wait>0){ bot.wait-=0.5; return; }
  if (w){
    const clear=(x,y)=>Math.min(...w.map(q=>pathDist(q,x,y)))-T.hitR-0.4, lim=g.R-T.pR;
    if (clear(p.x,p.y)<0){
      let best=-1e9;
      for (let i=0;i<16;i++) for (const d of [1.5,3,5]){ const a=i/16*Math.PI*2, x=p.x+Math.cos(a)*d, y=p.y+Math.sin(a)*d;
        if (Math.hypot(x,y)>lim) continue;
        const c=clear(x,y), s=(c>=0?10:c*2)-d+(g.r()-0.5)*bot.noise*4;
        if (s>best){ best=s; fx=Math.cos(a); fy=Math.sin(a); } }
    }
  } else {                                                                     // drift toward the middle: more ways out
    const d=Math.hypot(p.x,p.y); if (d>g.R*0.45){ fx=-p.x/d*0.6; fy=-p.y/d*0.6; }
    fx+=(g.r()-0.5)*bot.noise; fy+=(g.r()-0.5)*bot.noise;
  }
  g.setInput(p.id,fx,fy);
}
const makeBot=(skill)=>({ t:0, react:0.4-0.3*skill, blind:0.4*(1-skill), noise:0.3+0.9*(1-skill), see:false, wait:0 });

return { T, warnFor, ducksFor, rng, pathDist, Game, botThink, makeBot };
});
