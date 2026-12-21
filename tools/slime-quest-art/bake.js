// Runs a bake page in headless Chromium (WebGL via SwiftShader) and writes the sprites into public/slime-quest/.
//   node bake.js heroes [id]   KayKit heroes  → public/slime-quest/heroes/
//   node bake.js slime         the slime      → public/slime-quest/slimes/
//   node bake.js icons         the shop pictures (gear.js items) → public/slime-quest/gear/
//   node bake.js info          print the swatch cells of each hero texture (to pick "accent"/"skin" in heroes.json)
const { chromium }=require("playwright-core"), fs=require("fs"), http=require("http"), path=require("path");
const HERE=__dirname, REPO=path.resolve(HERE,"../.."), OUT=REPO+"/public/slime-quest/";
const K="/src/kaykit/KayKit-Character-Pack-Adventures-1.0-main/addons/kaykit_character_pack_adventures/";
function chrome(){ if (process.env.CHROME) return process.env.CHROME; const d=process.env.HOME+"/.cache/ms-playwright/";
  const c=fs.readdirSync(d).filter(x=>x.startsWith("chromium-")).sort().pop(); const sub=fs.readdirSync(d+c).find(x=>x.startsWith("chrome-")); return d+c+"/"+sub+"/chrome"; }
const TYPES={ ".mjs":"text/javascript", ".js":"text/javascript", ".html":"text/html", ".png":"image/png", ".json":"application/json" };
const srv=http.createServer((q,r)=>{ let u=decodeURIComponent(q.url.split("?")[0]);
  const f=u.startsWith("/src/")?path.join(REPO,"assets-src",u.slice(5)):path.join(HERE,u);
  fs.readFile(f,(e,b)=>{ if (e){ r.writeHead(404); return r.end(); } r.writeHead(200,{ "content-type":TYPES[path.extname(f)]||"application/octet-stream" }); r.end(b); }); }).listen(0,"127.0.0.1");
const save=(file,dataUrl)=>fs.writeFileSync(file,Buffer.from(dataUrl.split(",")[1],"base64"));
(async()=>{ await new Promise(r=>srv.listening?r():srv.once("listening",r)); const port=srv.address().port, mode=process.argv[2]||"heroes";
  const br=await chromium.launch({ executablePath:chrome(), args:["--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader"] }); const p=await br.newPage();
  p.on("pageerror",e=>console.log("page error:",e.message)); p.on("console",m=>{ if (m.type()==="error") console.log("console:",m.text()); });
  if (mode==="icons"){
    await p.goto(`http://127.0.0.1:${port}/bake-heroes.html`); await p.waitForFunction(()=>window.ready);
    const r=await p.evaluate(()=>icons()); fs.mkdirSync(OUT+"gear",{ recursive:true });
    save(OUT+"gear/items.webp",r.png); fs.writeFileSync(OUT+"gear/items.json",JSON.stringify(r.meta)); console.log("icons baked:",r.meta.items.length);
  } else if (mode==="slime"){
    await p.goto(`http://127.0.0.1:${port}/bake-slime.html`); await p.waitForFunction(()=>window.ready);
    const r=await p.evaluate(()=>bake()); fs.mkdirSync(OUT+"slimes",{ recursive:true });
    save(OUT+"slimes/slime.webp",r.png); save(OUT+"slimes/slime-mask.png",r.mask); fs.writeFileSync(OUT+"slimes/slime.json",JSON.stringify(r.meta)); console.log("slime baked");
  } else {
    const cfg=JSON.parse(fs.readFileSync(HERE+"/heroes.json","utf8"));
    await p.goto(`http://127.0.0.1:${port}/bake-heroes.html`); await p.waitForFunction(()=>window.ready);
    if (mode==="info"){ for (const h of cfg.heroes){ const info=await p.evaluate(u=>texInfo(u),K+"Textures/"+h.tex); console.log(h.id,info.map(c=>`${c.id}:h${c.h}s${c.s}l${c.l}`).join(" ")); } }
    else for (const h of cfg.heroes.filter(h=>!process.argv[3]||h.id===process.argv[3])){ const t0=Date.now();
      const r=await p.evaluate(([u,t,a,s,an,pre,fit])=>bake(u,t,a,s,an,pre,fit),[K+"Characters/gltf/"+h.glb,K+"Textures/"+h.tex,h.accent,h.skin,cfg.anims,h.prefix,h.fit||{}]);
      save(`${OUT}heroes/${h.id}.webp`,r.png); save(`${OUT}heroes/${h.id}-mask.png`,r.mask); delete r.meta.texInfo;
      fs.mkdirSync(`${OUT}heroes/gear`,{ recursive:true }); for (const [n,u] of Object.entries(r.layers)) save(`${OUT}heroes/gear/${h.id}-${n}.${n.endsWith("-mask")?"png":"webp"}`,u);
      fs.writeFileSync(`${OUT}heroes/${h.id}.json`,JSON.stringify(r.meta)); console.log(h.id,"baked in",((Date.now()-t0)/1000).toFixed(1)+"s"); }
  }
  await br.close(); srv.close(); })().catch(e=>{ console.error(e); process.exit(1); });
