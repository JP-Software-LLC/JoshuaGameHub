# Home page pictures
Every card on the home page shows a real screenshot: `public/assets/thumbs/<game id>.jpg` (810x570).

    PORT=8099 node server/index.js
    node tools/thumbs/shoot.js /some/folder hurdle-dash     # several candidates per game (leave the name off for all)
    # look at them, put the best one + its crop in the PICK list in crop.py, then
    python3 tools/thumbs/crop.py /some/folder hurdle-dash   # needs Pillow

If cdnjs is blocked, set THREE_R128 to a local copy of three.js r128 for Rush Hour.
Not taken by this tool: bumbling-stumbling-math.jpg and pixel-quest.jpg (older real screenshots).
