# Slime World (working name): plan

An always-open class world. Students walk around a cute isometric map, find slime monsters and fight them in turn-based battles. Every attack is a math question with **no time limit**. Up to 40 players, Teacher Mode, join at any time.

Original game: our own name, art, monsters and UI. The only borrowed ideas are the turn-based battle genre.

## Core rules (from the design brief)

- **World:** top-down isometric map with a safe start area (spawn, shop, practice range) in the middle. Slimes are placed at fixed spots and never move; they get stronger farther from the start. A defeated slime is replaced at the same spot by a similar one after a short delay.
- **Looking at a slime:** walking close shows its name, level, HP, attack and any special power, plus an **Attack** button.
- **Battle:** each student runs their own loop with the slime: question → hit or miss → the slime's turn → next question. There's no timer on questions. A right answer does the slingshot's damage. A wrong answer shakes, shows "Not quite" with the right answer, and the student taps **Continue** before their avatar misses.
- **Group battles:** anyone can join a battle in progress. The slime hits everyone in it. **Failsafe (66% rule):** the slime can't be defeated until at least 66% of the students in the battle have made an answer attempt; its HP stops at 1 until then. Students never see this hold (a held hit still looks like a hit). Anyone who joined but never answered sees "Your team won!" with no reward.
- **Slime look:** slimes shrink as they take damage. There's no blood, gore or scary content. A defeated slime goes "poof" into sparkles and coins.
- **Defense:** max defense comes from the armor you wear. It refills slowly over time, from shields found around the world, from the shop, and to full when you respawn. At 0 defense you're "Bounced home!" back to the start area, with no penalty wording.
- **Progress:** defeating a slime gives gold and XP. Students also earn XP for joining battles, for days in a row played, and a little from the practice range. Levels unlock shop items.
- **Shop:** every item is visible and locked by level. Slingshots set damage. Armor is silly, everyday things: baseball helmet, turtle shell, couch-cushion vest, bike-helmet and colander, and so on. You can also buy a defense refill.
- **Character:** choose an avatar, any skin color, and cosmetics later.

## Teachers

- **Math settings:** Low, Medium and Hard levels, each set by the teacher (operation, digits). Each student moves along that curve on their own. A run of right answers moves them up and misses move them down, so everyone progresses at their own pace.
- **Alerts:** when a student keeps beating Hard questions, the teacher sees "Maria L. may be ready for harder questions."
- **Smart board mode:** a wide bird's-eye view of the whole map showing every student.
- **Watch mode:** follow one student or one battle.
- **Stats:** every question answered, per student (question, answer, right or wrong, time taken, level), feeding the usual class results and the Students board.
- **Share link:** a class link (for example `/play/?class=XXXX`) that teachers can post in Google Classroom. Students click it, sign in as usual and land in that class's world.

## Joining

1. **One class:** straight in (expected for most students).
2. **Several classes:** pick a world.
3. **Not in a class yet:** "Ask to join". Pick a teacher from your school's list; the teacher approves on their dashboard.

## Performance

- The server runs a world only while a student is in it, and only the area near players (by map chunk).
- Each student's computer does walking, drawing and checking its own answers. The server keeps the shared facts: positions (sent ~5 times a second), slime HP and spawns, battle membership, gold, XP and gear.
- Progress is saved to Postgres, so it survives between days.

## Build phases (each one ships and can be played)

1. **Walk and fight (solo, then shared):** isometric map, avatars moving together in one class world, slimes with info cards, a full battle loop, shrinking slimes, bounce-home, gold and XP. Progress saved.
2. **Group battles and progress (built Dec 8, 2026):** join a battle in progress, the every-student-answers failsafe, the shop (slingshots, armor, defense), levels and unlocks, daily streaks, defense refill and shields, practice range.
3. **Teacher tools (built Dec 8, 2026, except watching a student's battle and feeding the class results / Students board):** Low/Medium/Hard settings, per-student adaptive difficulty with alerts, smart board view, watch mode, question stats and results.
4. **Always-open access:** class share link, picking among several classes, "Ask to join" with teacher approval.
5. **Polish:** avatar and skin picker, cosmetics, special slime powers, sounds and juice.
