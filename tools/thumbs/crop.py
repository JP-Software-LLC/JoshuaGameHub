#!/usr/bin/env python3
"""Crops the chosen screenshots into the home page pictures: python3 tools/thumbs/crop.py <dir from shoot.js> [game ...]
Each line: game, chosen candidate, left, top, width of the crop in the 960x676 page (height follows from 27:19)."""
import os,sys
from PIL import Image
PICK="""
clean-getaway 24 170 230 480
math-race 4 140 130 640
rush-hour 19 60 110 800
bear-attack 27 230 80 600
duck-attack 43 180 60 720
mathsketball 16 150 90 740
marble-munch 3.6 0 0 960
softball-smarts 3 0 0 960
hurdle-dash 8 90 200 640
arrow-blitz 10 30 20 900
memory-tiles 19 100 45 820
slime-quest 3 0 0 960
crossword 0 0 0 960
odds-evens 13 280 100 480
typing-cowboys 14 0 0 960
star-cannons 3 0 0 960
dart-party 16 200 150 560
sky-climb 19 100 180 560
word-rush 32 5 125 620
"""
src,only=sys.argv[1],sys.argv[2:]
out=os.path.join(os.path.dirname(os.path.abspath(__file__)),"..","..","public","assets","thumbs")
for line in PICK.split("\n"):
    if not line.strip(): continue
    g,n,x,y,w=line.split(); x,y,w=int(x),int(y),int(w)
    if only and g not in only: continue
    im=Image.open(os.path.join(src,f"{g}_{n}.png")).convert("RGB"); k=im.width/960; h=min(w*19/27,676-y)
    im.crop((round(x*k),round(y*k),round((x+w)*k),round((y+h)*k))).resize((810,570),Image.LANCZOS).save(os.path.join(out,g+".jpg"),quality=84,optimize=True,progressive=True)
