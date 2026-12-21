# Slime Quest art baker

Turns 3D models into the sprite atlases Slime Quest draws (`public/slime-quest/heroes/`, `public/slime-quest/slimes/`).
Each bake renders in headless Chromium with three.js, from the game's 2:1 isometric camera.

    npm install            # three + playwright-core (uses the Chromium in ~/.cache/ms-playwright, or $CHROME)
    node bake.js heroes    # all five heroes (or: node bake.js heroes knight)
    node bake.js slime     # the slime
    node bake.js info      # swatch cells of each hero texture, to choose "accent"/"skin" in heroes.json

- Heroes: KayKit Character Pack: Adventurers 1.0 (CC0, Kay Lousberg), from
  https://github.com/KayKit-Game-Assets/KayKit-Character-Pack-Adventures-1.0 — unzip into
  `assets-src/kaykit/` (git-ignored). `heroes.json` lists each hero, its tintable swatch cells and the animations.
- Slime: modelled in `bake-slime.html` (our own). Four faces: open, blink, dizzy, happy.
- Every atlas has a mask image: red = tint with the player's/kind's colour, green = skin, blue = slingshot wood.
