// Shared room plumbing for every game type.
// A room is owned by exactly one game-server instance. It listens on cg:room:<CODE>:in
// (joins, inputs, drops from any instance) and publishes cg:room:<CODE>:out
// (`to` = a single connection, otherwise everyone in the room).
"use strict";
const crypto=require("crypto");
const CD=require("./classdata");
const db=require("./db");
const STATS=require("./stats");

const ROOM_TTL=60;              // registry key expiry, refreshed while the room lives
const EMPTY_GRACE_MS=45000;     // keep a mid-game room with nobody connected this long (reconnects)
const CLOSE_MS=+process.env.CLASS_CLOSE_MS||10000;   // Teacher Mode: "Start" counts down this long, so students can finish their names
const BOARD_MS=1000;            // Teacher Mode: live leaderboard rate
const K={
  room:c=>`cg:room:${c}`, open:kind=>`cg:open:${kind}`,
  in:c=>`cg:room:${c}:in`, out:c=>`cg:room:${c}:out`, sess:t=>`cg:sess:${t}`,
  move:c=>`cg:move:${c}`, moveBy:t=>`cg:movet:${t}`,      // Teacher Mode "move lobby to another game": same code, new game
};

class RoomBase {
  constructor(code, isPublic, bus, instanceId, onClose, kind, max){
    Object.assign(this,{ code, isPublic, bus, instanceId, onClose, kind, max });
    this.state="lobby"; this.emptySince=Date.now(); this.closed=false; this.openedAt=Date.now();
    this.teacher=0;          // Teacher Mode: pid of a private room's host who runs it without playing
    this.closeAt=0;          // Teacher Mode: when the start countdown ends
    this.kicked=new Set();   // Teacher Mode: device tokens the teacher removed (they can't come back into this room)
    this.onIn=m=>{ try{ if (!this.kickCheck(m) && !this.classStart(m)) this.handle(m); }catch(e){ console.error(`[${kind}:${code}]`,e); } };
  }
  // subclasses implement: handle(msg), humanCount(), connectedCount(), canReconnect(), cleanup()
  async open(){
    STATS.add(`room:${this.kind}:${this.isPublic?"public":"private"}`);
    await this.bus.subscribe(K.in(this.code), this.onIn);
    await this.register();
    this.keepAlive=setInterval(()=>{ this.register(); this.checkEmpty(); }, 5000);
    this.boardTimer=setInterval(()=>this.sendBoard(), BOARD_MS);
  }
  // ---- Teacher Mode start: the first press starts a 10 s countdown (shown on every screen), a second press starts now.
  classStart(m){
    if ((m.t==="close"||m.t==="move") && this.teacher){ this.classLobbyCmd(m); return true; }
    if (m.t!=="start" || m.force || !this.teacher || this.state!=="lobby") return false;
    const p=this.players.get(this.teacher); if (!p || p.cid!==m.cid) return true;
    const go=()=>{ clearTimeout(this.closeTimer); this.closeAt=0; const t=this.players.get(this.teacher); if (t) this.handle({ t:"start", cid:t.cid, force:true }); if (this.state==="lobby") this.lobby(); };
    if (this.closeAt) go();
    else { this.closeAt=Date.now()+CLOSE_MS; this.closeTimer=setTimeout(go,CLOSE_MS); this.lobby(); }
    return true;
  }
  // ---- Teacher Mode: the teacher removes a player (rude name, wrong class…). Works in every game through the room's
  // own "leave" handling; the player's device can't rejoin this room.
  kickCheck(m){
    if (m.t==="join" && m.token && this.kicked.has(m.token)){ this.send({ t:"kicked" },m.cid); return true; }
    if (m.t!=="kick") return false;
    const t=this.players&&this.players.get(this.teacher);
    if (!this.teacher || !t || t.cid!==m.cid || m.pid===this.teacher) return true;
    const p=this.roster4admin().find(q=>q.pid===m.pid); if (!p) return true;
    if (p.token){ this.kicked.add(p.token); this.bus.del(K.sess(p.token)); }
    STATS.add("kick:"+this.kind);
    if (p.cid) this.send({ t:"kicked" },p.cid);
    if (p.cid) this.handle({ t:"leave", cid:p.cid });
    if (this.state==="lobby") this.lobby();
    return true;
  }
  // ---- Teacher Mode: close the lobby (everyone is sent away) or move it to another game (everyone follows, same code)
  async classLobbyCmd(m){
    const t=this.players.get(this.teacher); if (!t || t.cid!==m.cid || this.closed) return;
    if (m.t==="move"){
      if (this.state!=="lobby" || !m.game || m.game===this.kind) return;
      const rec={ code:this.code, kind:m.game, classId:this.teacherAcct&&this.teacherAcct.classId||null };
      await this.bus.set(K.move(this.code),rec,90);
      if (t.token) await this.bus.set(K.moveBy(t.token),rec,90);
      this.send({ t:"moved", game:m.game, code:this.code });
    } else this.send({ t:"closed" });
    for (const p of this.players.values()) if (p.token) this.bus.del(K.sess(p.token));
    setTimeout(()=>this.close(),300);
  }
  // ---- Teacher Mode live leaderboard: rows in rank order { pid, name, v } (clients show only the top names + "you")
  liveRows(){
    const g=this.game; if (!g || typeof g.ranking!=="function") return null;
    return g.ranking().map(r=>({ pid:r.id, name:this.players.get(r.id)?.name||r.name,
      v:r.score!=null?`${Math.round(r.score)} pts`:r.percent!=null?(r.time!=null?"finished":`${r.percent}%`):r.alive!=null?(r.alive?"still in":"out"):"" }));
  }
  sendBoard(){
    if (!this.teacher || this.state!=="playing") return;
    let rows=null; try{ rows=this.liveRows(); }catch(e){ console.error("[board]",e.message); }
    if (rows) this.send({ t:"board", code:this.code, rows:rows.filter(r=>r.pid!==this.teacher).slice(0,40) });
  }
  async register(){
    if (this.closed) return;
    if (this.state==="playing" && this.statState!=="playing"){ STATS.add("play:"+this.kind); this.logActivity("play",this.roster4admin()); this.playAt=Date.now(); }
    if (this.state!=="playing" && this.statState==="playing") this.gameOver("done");
    this.statState=this.state;
    const humans=this.humanCount();
    await this.bus.set(K.room(this.code),{ owner:this.instanceId, kind:this.kind, pub:this.isPublic, state:this.state, humans, max:this.max }, ROOM_TTL);
    if (this.isPublic && this.state==="lobby" && humans<this.max) await this.bus.sadd(K.open(this.kind),this.code);
    else await this.bus.srem(K.open(this.kind),this.code);
  }
  // Teacher Mode (all 40-player games): the host of a private room can run it without playing.
  // The teacher is left out of the game, the rankings and the player counts, and auto-start is off.
  makeTeacher(p,acct){
    if (!p || p.pid!==this.host || this.state!=="lobby" || this.isPublic) return;
    STATS.add("teach:"+this.kind);
    this.teacher=p.pid; clearTimeout(this.autoTimer); this.autoAt=0;
    this.teacherAcct={ teacherId:acct&&acct.teacherId||null, classId:acct&&acct.classId||null };   // signed-in teacher + class, if any
    this.startedAt=Date.now();
    for (const q of this.players.values()) if (q.pid!==this.teacher && !q.student) this.askIdentity(q);
    this.lobby();
  }
  // ---- students in a teacher's room: first name + last initial + nickname (classmates only see the nickname)
  async askIdentity(p){
    if (!this.teacher || p.pid===this.teacher || p.student) return;
    let known=null;
    try{ known=await CD.knownStudent(this.teacherAcct&&this.teacherAcct.classId, p.token); }catch(e){ console.error("[identity]",e.message); }
    // the teacher's school is pre-selected in the student's school picker
    let school=null;
    try{ if (this.teacherAcct&&this.teacherAcct.teacherId){ const t=await db.one("select school_id from teachers where id=$1",[this.teacherAcct.teacherId]); school=t&&t.school_id||null; } }catch(e){ console.error("[identity]",e.message); }
    this.send({ t:"whoareyou", known, school },p.cid);
  }
  handleIam(p,msg){
    if (!p || !this.teacher || p.pid===this.teacher) return;
    const st=CD.cleanStudent(msg); if (!st) return this.send({ t:"whoareyou", known:null, error:"Please type your first name." },p.cid);
    p.student=st; p.name=st.nick;
    this.send({ t:"iamok", student:st },p.cid);
    if (!this.joinLogged) this.joinLogged=new Set();                      // once per student per room
    const key=st.first.toLowerCase()+"|"+st.last;
    if (!this.joinLogged.has(key)){ this.joinLogged.add(key); this.logActivity("join",[p]); }
    if (this.state==="playing") this.logActivity("play",[p]);             // joined a game that's already running
    this.lobby();
  }
  // admin Students board: who joined / played (named students in teacher rooms only). Never blocks or breaks a game.
  logActivity(kind,players){
    if (!this.teacher) return;
    const rows=(players||[]).filter(p=>p && p.student && p.pid!==this.teacher);
    if (!rows.length) return;
    const tid=this.teacherAcct&&this.teacherAcct.teacherId||null, vals=[], args=[];
    rows.forEach((p,i)=>{ const st=p.student, b=i*8;
      vals.push("("+[1,2,3,4,5,6,7,8].map(k=>"$"+(b+k)).join(",")+")");
      args.push(kind,st.first,st.last||"",st.nick||"",st.school||null,this.kind,this.code,tid); });
    db.q("insert into student_activity(kind,first_name,last_initial,nickname,school_id,game,room_code,teacher_id) values "+vals.join(","),args)
      .catch(e=>console.error("[activity]",e.message));
  }
  // rows: [{ pid, place, score, stats, log }] → saved to the teacher's class, or held 24 h for "See class results"
  async recordSession(mode,rows,summary={}){
    if (!this.teacher) return;
    const teacher=this.players.get(this.teacher);
    const rec={ game:this.kind, mode:mode||null, code:this.code, startedAt:this.startedAt||Date.now(), endedAt:Date.now(), summary,
      results:rows.map(r=>{ const p=this.players.get(r.pid)||{}; return { student:p.student||{ first:p.name||"Student", last:"", nick:p.name||"" },
        device:p.token||null, place:r.place, score:r.score, stats:r.stats||{}, log:Array.isArray(r.log)?r.log.slice(0,400):[] }; }) };
    if (!rec.results.length || !teacher) return;
    try{
      const a=this.teacherAcct||{};
      if (a.teacherId && a.classId){ const r=await CD.saveSession(a.classId,a.teacherId,rec); this.send({ t:"classresults", sessionId:r.id, bricks:r.bricks, won:r.won&&r.won.tournament||null },teacher.cid); return; }
      const claim=crypto.randomBytes(18).toString("base64url");
      await this.bus.set(`cg:pending:${claim}`,rec,24*3600);
      this.send({ t:"classresults", claim },teacher.cid);
    }catch(e){ console.error("[results]",e); }
    this.startedAt=Date.now();
  }
  send(m,to){
    if (m.t==="lobby" && this.teacher){
      m={ ...m, closeIn:this.closeAt?Math.max(0,this.closeAt-Date.now()):0 };
      if (this.closeAt) m.autoIn=m.closeIn;
      if (Array.isArray(m.players)) m.players=m.players.map(q=>{ const pl=this.players.get(q.pid); return pl&&q.pid!==this.teacher&&!pl.student?{ ...q, pending:true, name:"\uF12A Joining…" }:q; });
    }
    return this.bus.publish(K.out(this.code), to?{to,m}:{m});
  }
  // ---- admin "Live now" page (read only): who is in this room and how they're doing
  roster4admin(){
    if (this.players instanceof Map) return [...this.players.values()];
    return (this.slots||[]).map((s,i)=>s&&{ ...s, pid:i }).filter(Boolean);    // Clean Getaway seats
  }
  adminInfo(){
    let rows=null; try{ rows=this.state==="playing"?this.liveRows():null; }catch{ rows=null; }
    const prog=new Map((rows||[]).map((r,i)=>[r.pid,{ v:r.v, rank:i+1 }]));
    return { code:this.code, kind:this.kind, pub:this.isPublic, state:this.state, teacher:this.teacher||0, host:this.host||0,
      teacherAcct:this.teacherAcct||null, openedAt:this.openedAt, startedAt:this.startedAt||null,
      mode:this.mode||null, digits:this.digits||null, goal:this.dist||null,
      players:this.roster4admin().map(p=>({ pid:p.pid, name:p.name, student:p.student||null, connected:p.connected!==false,
        teacher:!!this.teacher&&p.pid===this.teacher, progress:prog.get(p.pid)||null })) };
  }
  // spectator: the connection id of a player, so a watcher sees exactly what that player's screen gets
  cidOf(pid){ const p=this.roster4admin().find(q=>String(q.pid)===String(pid)); return p&&p.connected!==false?p.cid:null; }
  saveSession(token){ if (token) this.bus.set(K.sess(token),{ code:this.code },3*3600); }
  // Close as soon as nobody is connected, unless someone only DROPPED (lost connection) mid-game
  // and may reconnect: then wait EMPTY_GRACE_MS. Explicit leaves never hold a room open.
  checkEmpty(){
    if (this.connectedCount()){ this.emptySince=0; return; }
    if (!this.emptySince) this.emptySince=Date.now();
    if (this.state==="lobby" || !this.canReconnect() || Date.now()-this.emptySince>EMPTY_GRACE_MS) this.close();
  }
  // analytics: a game ended ("done") or its room closed mid-game ("quit"); minutes played are added up per game
  gameOver(how){
    if (!this.playAt) return;
    STATS.add(how+":"+this.kind); STATS.add("secs:"+this.kind,Math.round((Date.now()-this.playAt)/1000)); this.playAt=0;
  }
  async close(){
    if (this.closed) return; this.closed=true;
    if (this.state==="playing") this.gameOver("quit"); else if (this.statState==="playing") this.gameOver("done");
    clearInterval(this.keepAlive); clearInterval(this.boardTimer); clearTimeout(this.closeTimer); this.cleanup();
    await this.bus.unsubscribe(K.in(this.code),this.onIn);
    await this.bus.srem(K.open(this.kind),this.code); await this.bus.del(K.room(this.code));
    this.onClose(this.code);
  }
}
module.exports={ RoomBase, K };
