#!/usr/bin/env python3
"""icons.py -> public/assets/icons.woff2 (COLR colour font) + docs/icons.md + a contact sheet.
   pip install fonttools brotli picosvg && python3 tools/icons/build.py"""
import os,sys
sys.path.insert(0,os.path.dirname(__file__))
from icons import ICONS
from picosvg.svg import SVG
from picosvg.svg_transform import Affine2D
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.pens.cu2quPen import Cu2QuPen
from fontTools.svgLib.path import parse_path
from fontTools.colorLib.builder import buildCOLR,buildCPAL
ROOT=os.path.join(os.path.dirname(os.path.abspath(__file__)),"..","..")
UPM,SIZE,DROP=1024,1190,200                      # icons are 1.16 em tall and hang 0.2 em under the baseline, like a big letter
k=SIZE/64; ADV=SIZE+50
def rgba(c,a):
    c=c.lstrip("#"); v=[int(c[i:i+2],16)/255 for i in (0,2,4)]; al=int(c[6:8],16)/255 if len(c)==8 else 1
    return (*v,round(al*a,3))
glyphs,order,cmap,layers,pal={},[".notdef"],{},{},[]
glyphs[".notdef"]=TTGlyphPen(None).glyph()
def add(name,ds):
    pen=TTGlyphPen(None)
    for d in ds:
        from fontTools.pens.transformPen import TransformPen
        parse_path(d,TransformPen(Cu2QuPen(pen,1.0,reverse_direction=True),(k,0,0,-k,25,SIZE-DROP)))
    glyphs[name]=pen.glyph(); order.append(name)
for name,(cp,body) in ICONS.items():
    mono="currentColor" in body
    svg=SVG.fromstring(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">{body.replace("currentColor","#000000")}</svg>').topicosvg()
    shapes=[(s.d,"mono" if mono else rgba(s.fill,s.opacity*s.fill_opacity)) for s in svg.shapes() if s.fill!="none"]
    if mono: add(name,[d for d,_ in shapes])
    else:
        ls=[]
        for i,(d,c) in enumerate(shapes):
            if c not in pal: pal.append(c)
            add(f"{name}.{i}",[d]); ls.append((f"{name}.{i}",pal.index(c)))
        add(name,[d for d,_ in shapes]); layers[name]=ls
    cmap[cp]=name
fb=FontBuilder(UPM,isTTF=True); fb.setupGlyphOrder(order); fb.setupCharacterMap(cmap); fb.setupGlyf(glyphs)
gl=fb.font["glyf"]
fb.setupHorizontalMetrics({n:(ADV if n!=".notdef" else 500,getattr(gl[n],"xMin",0) or 0) for n in order})
fb.setupHorizontalHeader(ascent=900,descent=-220); fb.setupOS2(sTypoAscender=900,sTypoDescender=-220,usWinAscent=1000,usWinDescent=230)
fb.setupNameTable({"familyName":"JGH Icons","styleName":"Regular"}); fb.setupPost(keepGlyphNames=False)
fb.font["COLR"]=buildCOLR(layers,version=0); fb.font["CPAL"]=buildCPAL([pal])
fb.font.flavor="woff2"; out=os.path.join(ROOT,"public","assets","icons.woff2"); fb.save(out)
import hashlib
ver=hashlib.md5(open(out,"rb").read()).hexdigest()[:8]
with open(os.path.join(ROOT,"public","assets","icons.css"),"w") as f:
    f.write(f'''/* Our own icons as a font (made by tools/icons/build.py). Every font stack on the site starts with "JGH Icons". */
@font-face{{font-family:"JGH Icons";src:url("/assets/icons.woff2?v={ver}") format("woff2");font-display:block;font-weight:1 1000;unicode-range:U+F100-F1FF}}
''')
with open(os.path.join(ROOT,"docs","icons.md"),"w") as f:
    f.write("# Our icons\n\nMade by `tools/icons/build.py` (don't edit by hand). In JS strings write `\\uXXXX`, in HTML `&#xXXXX;`.\n\n| Name | JS | HTML |\n|---|---|---|\n")
    for n,(cp,_) in ICONS.items(): f.write(f"| {n} | `\\u{cp:04X}` | `&#x{cp:04X};` |\n")
print(len(ICONS),"icons,",len(pal),"colours,",os.path.getsize(out)//1024,"KB")
if len(sys.argv)>1:
    open(sys.argv[1],"w").write('<meta charset=utf8><style>@font-face{font-family:J;src:url(file://%s)}body{margin:8px;font:11px sans-serif;display:grid;grid-template-columns:repeat(14,1fr);background:linear-gradient(90deg,#fff 50%%,#15122b 50%%)}div{text-align:center;color:#888;margin:4px 0}b{font:52px J;display:block;line-height:1.25;color:#3a8}</style>'%os.path.abspath(out)+"".join(f"<div><b>{chr(cp)}</b>{n}</div>" for n,(cp,_) in ICONS.items()))
