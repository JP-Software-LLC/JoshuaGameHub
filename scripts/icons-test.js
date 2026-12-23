// No stock emojis anywhere on the site: only our own icons (tools/icons/icons.py -> public/assets/icons.woff2).
"use strict";
const fs=require("fs"), path=require("path"), ROOT=path.join(__dirname,"..");
const known=new Set([...fs.readFileSync(path.join(ROOT,"docs/icons.md"),"utf8").matchAll(/`\\u(F1[0-9A-F]{2})`/g)].map(m=>m[1]));
// emoji + pictograph characters; plain text marks (arrows, ★ ✓ ✕ ✗ ➜ ⌫) are allowed
const STOCK=/[\u{1F000}-\u{1FAFF}\u2600-\u2604\u2606-\u2712\u2714\u2716\u2718-\u279B\u279D-\u27BF\u2B00-\u2BFF\u23E9-\u23FF\u231A\u231B\u25B6\u25C0\u25B2\u25BC\u2328\uFE0F]/u;
const bad=[]; let n=0;
(function walk(d){ for (const e of fs.readdirSync(path.join(ROOT,d),{ withFileTypes:true })){ const f=d+"/"+e.name;
  if (e.isDirectory()){ if (!/vendor|pixel-quest|node_modules/.test(f)) walk(f); continue; }
  if (!/\.(html|js|css)$/.test(f)) continue;
  const s=fs.readFileSync(path.join(ROOT,f),"utf8");
  s.split("\n").forEach((l,i)=>{ const m=STOCK.exec(l); if (m) bad.push(`${f}:${i+1} stock emoji ${m[0]}`);
    for (const x of l.matchAll(/(?:\\u|&#x|\\)(F1[0-9A-F]{2})\b/g)){ n++; if (!known.has(x[1])) bad.push(`${f}:${i+1} unknown icon ${x[1]}`); } });
  if (f.endsWith(".html") && !s.includes("/assets/icons.css")) bad.push(`${f} doesn't load /assets/icons.css`);
  for (const m of s.matchAll(/\.font\s*=\s*["'`][^;]*?px (?!JGH Icons)["'A-Za-z][^;]{0,20}/g)) bad.push(`${f} canvas font without JGH Icons: ${m[0]}`);
} })("public");
for (const d of ["shared","server"]) for (const f of fs.readdirSync(path.join(ROOT,d))) if (f.endsWith(".js")) fs.readFileSync(path.join(ROOT,d,f),"utf8").split("\n").forEach((l,i)=>{ const m=STOCK.exec(l); if (m) bad.push(`${d}/${f}:${i+1} stock emoji ${m[0]}`); });
if (bad.length){ console.error(bad.join("\n")); process.exit(1); }
console.log(`icons ok: ${known.size} icons, used ${n} times, no stock emojis`);
// every game card on the home page has its screenshot
const ids=[...fs.readFileSync(path.join(ROOT,"public/index.html"),"utf8").matchAll(/^  \{ id:"([a-z-]+)"/gm)].map(m=>m[1]);
const none=ids.filter(id=>!fs.existsSync(path.join(ROOT,"public/assets/thumbs",id+".jpg")));
if (!ids.length||none.length){ console.error("no picture for: "+none.join(", ")); process.exit(1); }
console.log(`card pictures ok: ${ids.length} games`);
