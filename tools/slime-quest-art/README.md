# Slime Quest art baker

Turns 3D models into the sprite atlases Slime Quest draws (`public/slime-quest/heroes/`, `public/slime-quest/slimes/`).
Each bake renders in headless Chromium with three.js, from the game's 2:1 isometric camera.

    npm install            # three + playwright-core (uses the Chromium in ~/.cache/ms-playwright, or $CHROME)
    node bake.js heroes    # all five heroes (or: node bake.js heroes knight)
    node bake.js slime     # the slime
    node bake.js icons     # the shop pictures (one 160px cell per item) → public/slime-quest/gear/
    node bake.js info      # swatch cells of each hero texture, to choose "accent"/"skin" in heroes.json

- Heroes: KayKit Character Pack: Adventurers 1.0 (CC0, Kay Lousberg), from
  https://github.com/KayKit-Game-Assets/KayKit-Character-Pack-Adventures-1.0 — unzip into
  `assets-src/kaykit/` (git-ignored). `heroes.json` lists each hero, its tintable swatch cells and the animations.
- Slime: modelled in `bake-slime.html` (our own). Four faces: open, blink, dizzy, happy.
- Every atlas has a mask image: red = tint with the player's/kind's colour, green = skin.
- Gear (`gear.js`, our own models from three.js shapes): 5 slingshots, 4 hats, 4 suits — the shop items in `shared/slime.js`.
  Each hero bake also writes one layer atlas per item to `public/slime-quest/heroes/gear/<hero>-<item>.webp` (same grid as
  the hero, worn on the right bone so it follows every animation, with whatever the body hides already cut out), plus the
  hero's own hat as `<hero>-own.webp` + `-own-mask.png` (the base atlas has no hat and no slingshot). Hats are sized from the
  head mesh, suits from the body mesh; per-hero nudges go in `heroes.json` as `"fit": { "hatY", "hatZ", "hatS", "suitY", "suitS" }`.
  Adding an item = a builder in `gear.js` with the same id as in `shared/slime.js`, then re-bake heroes + icons.
- Chromium: `CHROME=/path/to/chrome node bake.js …` if it isn't in ~/.cache/ms-playwright.
