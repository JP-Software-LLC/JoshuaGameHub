// Shared bits for the /admin/ pages: nav, admin sign-in (email + password, its own token "jgh_admin"), API calls.
"use strict";
const $=id=>document.getElementById(id);
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const n=v=>Math.round(v||0).toLocaleString();
const apiBase=()=>{ const s=(window.CG_CONFIG&&CG_CONFIG.server)||""; return s?s.replace(/^ws/,"http").replace(/\/$/,""):""; };
const token=()=>{ try{ return localStorage.getItem("jgh_admin"); }catch{ return null; } };
const ago=d=>{ if (!d) return "never"; const s=(Date.now()-new Date(d))/1e3; if (s<3600) return Math.max(1,s/60|0)+" min ago"; if (s<86400) return (s/3600|0)+" h ago"; if (s<86400*30) return (s/86400|0)+" days ago"; return new Date(d).toLocaleDateString(undefined,{ year:"numeric", month:"short", day:"numeric" }); };
async function api(path,method="GET",body){
  const r=await fetch(apiBase()+path,{ method, headers:{ authorization:"Bearer "+token(), "content-type":"application/json" }, body:body?JSON.stringify(body):undefined });
  const d=await r.json().catch(()=>({}));
  if (!r.ok){ const e=new Error(d.error||"Something went wrong."); e.status=r.status; throw e; }
  return d;
}
// a page shows the admin sign-in instead of its content when the visitor isn't signed in as an admin
function gate(e){
  const out=document.getElementById("out");
  if (e&&e.status!==401&&e.status!==403&&token()){ out.innerHTML=`<div class="msg">${esc(e.message||"Couldn't reach the server.")}</div>`; return; }
  try{ localStorage.removeItem("jgh_admin"); }catch{}
  out.innerHTML=`<form class="msg alogin" id="aLogin" style="max-width:380px;margin:40px auto;display:flex;flex-direction:column;gap:10px">
    <h2 style="margin:0">Admin sign-in</h2>
    ${e&&e.message&&e.status!==401?`<p style="margin:0;color:#ffb4a8">${esc(e.message)}</p>`:""}
    <input type="email" id="aEmail" placeholder="Admin email" autocomplete="username" required style="padding:10px;border-radius:8px">
    <input type="password" id="aPw" placeholder="Password" autocomplete="current-password" required style="padding:10px;border-radius:8px">
    <button type="submit" style="padding:10px;border-radius:8px;font-weight:700;cursor:pointer">Sign in</button>
    <p id="aErr" style="margin:0;color:#ffb4a8" role="alert"></p></form>`;
  $("aEmail").focus();
  $("aLogin").onsubmit=async ev=>{ ev.preventDefault(); $("aErr").textContent="";
    try{ const d=await fetch(apiBase()+"/api/admin/login",{ method:"POST", headers:{ "content-type":"application/json" }, body:JSON.stringify({ email:$("aEmail").value.trim(), password:$("aPw").value }) });
      const j=await d.json().catch(()=>({})); if (!d.ok) throw new Error(j.error||"Wrong email or password.");
      localStorage.setItem("jgh_admin",j.token); location.reload(); }
    catch(err){ $("aErr").textContent=err.message; $("aPw").value=""; } };
}
function adminSignOut(){ const t=token(); try{ localStorage.removeItem("jgh_admin"); }catch{}
  if (t) fetch(apiBase()+"/api/auth/logout",{ method:"POST", headers:{ authorization:"Bearer "+t } }).finally(()=>location.reload()); else location.reload(); }
(function nav(){
  const here=location.pathname.replace(/index\.html$/,"");
  const tabs=[["/admin/","\uF10C Analytics"],["/admin/live/","\uF129 Live now"],["/admin/teachers/","\uF100 Teachers"],["/admin/students/","\uF13C Students"],["/admin/schools/","\uF11E Schools & tournaments"]];
  const el=document.createElement("nav"); el.className="anav"; el.setAttribute("aria-label","Admin pages");
  el.innerHTML=`<a class="brand" href="/admin/">JGH <span>Admin</span></a>${tabs.map(([h,t])=>`<a class="tab" href="${h}"${here===h?' aria-current="page"':""}>${t}</a>`).join("")}
    <span class="sp"></span><a class="out" href="#" onclick="adminSignOut();return false">Sign out</a><a class="out" href="/">← Back to the site</a>`;
  document.querySelector("main").prepend(el);
  if (here==="/admin/" && location.hash==="#teachers") location.replace("/admin/teachers/");   // old link
})();
