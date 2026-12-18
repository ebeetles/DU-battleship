# Booth Battleship — game design

Dec 17, 2026 · @ebeetles

## Pitch

A crew of 1 to 3 visitors runs a warship’s twin deck gun and shells a toy fleet on a giant Battleship board, in about 2.5 minutes. The projector screen is the gun turret’s view, just above the waves. Outside are huge glossy plastic toy ships on realistic water, with the board’s grid printed under the waves and big white and red pegs for misses and hits.

Core loop: **sonar shows roughly where a ship is → traverse and elevate the gun → load a shell → fire → the shell arcs onto a cell → red or white peg → repeat until it sinks.** Because a shell lands on a specific cell, every shot is a real Battleship call. Loading the shell by hand is the booth’s signature moment.

Working style test (drag to look, WASD to move): [Booth Battleship style test](https://claude.ai/artifact/WsjmgKvjMiMBp36HDjURhA)

## Crew stations

Four physical actions across three stations. A family of three each gets a job; a solo player does everything, and loading naturally paces the shots.

| Station | Physical control | What it does in game | Keyboard/mouse stand-in |
| --- | --- | --- | --- |
| Gunner | Wheel (traverse) + crank or lever (elevation) | Turns the gun left/right and raises/lowers the barrels. More elevation = longer range | A / D traverse, W / S elevate, or drag |
| Loader | Shell pushed into the breech | Loads one shell; a shell must be loaded to fire | L |
| Captain | Big red button | Fires | Space or click |

The cockpit does not move. All motion is on screen.

## A round

Target is 2:30 from “next crew” to “thanks for playing”, which moves roughly 20 crews an hour.

1. **Briefing (0:00–0:20).** Attract screen becomes a 15-second animated briefing: “Enemy fleet spotted. Helm steers, loaders load, captain fires.” The parts light up on the physical stations as they are named.
2. **Hunt (0:20–2:05).** Sonar pings every \~8 seconds and briefly shows ghost outlines of nearby ships. The crew steers, loads and fires. Hits plant red pegs; misses leave floating white pegs.
3. **Final 15 seconds.** Music speeds up, a countdown appears, any ship with a hit starts smoking (cartoon puffs, not fire).
4. **Debrief (2:05–2:30).** Fleet reveal from above with every peg shown, crew rank, then back to attract mode.

If a crew sinks the whole fleet early, the round ends early with a bigger celebration. That keeps the line moving.

## Rules (proposed, tune in playtests)

- **Board:** 10×10 grid, A–J by 1–10, cells 3 units wide. The player’s gun sits just off the board’s south edge.
- **Enemy fleet:** carrier (5 cells), battleship (4), cruiser (3) and destroyer (2). They cruise slowly so long shots need a little lead, but never fast enough to frustrate a 7-year-old.
- **Sonar:** automatic. No button. It is the hint system: pings get more frequent if the crew goes 20 seconds without a hit.
- **Shells:** 3 ready racks and about 12 shells a round. Plain projectile physics; maximum range (45°) is just past the far edge of the board. Flight time 1–2.5 s.
- **Aim guide:** a yellow landing marker (and a dotted arc) shows where the shell will land and names the target cell. It is the difficulty knob: full guide for kids, marker only or off for adults.
- **Hits and misses:** a shell that strikes a ship plants a red peg in that ship’s nearest empty hole. A shell that lands in water drops a white peg on that exact cell.
- **Sinking:** when every hole has a peg, the ship pops apart into plastic pieces and its tiny crew bob away in life rings.
- **Scoring:** points for hits and sinks plus a time bonus. Ranks are always positive (Cadet, Lieutenant, Captain, Admiral).
- **Daily leaderboard:** by crew name, shown in attract mode. Optional; decide later.

## Input contract

The game only ever listens for these four signals. Keyboard and mouse produce them now; the physical controls produce the same signals later, so the game code doesn’t change when the hardware arrives.

| Signal | Type | Keyboard/mouse now | Hardware later |
| --- | --- | --- | --- |
| traverse | number from −1 to 1 (rate) | A / D, arrows, mouse drag | Wheel on a rotary encoder |
| elevate | number from −1 to 1 (rate), or an absolute angle | W / S, mouse drag | Crank on an encoder, or a lever on a potentiometer |
| load | event | L | Switch or IR sensor in the breech |
| fire | event | Space, click | Arcade button |
| start | event | Enter | Same arcade button in attract mode |

Bridge plan: an Arduino reads the controls and sends short text lines over USB (`T:0.42, E:-0.1, L`, `F`). The game runs in Chrome, which reads them through the Web Serial API. No extra server needed.

## Art direction

The rule: **the toys are plastic, the world is real.** Every object a kid could hold is a glossy toy; light, water and sky are physically real.

- **Ships:** chunky toy proportions, soft bevels on every edge, a visible mold seam, peg holes in the deck aligned to grid cells. Blue-gray hull, lighter superstructure, teak-tan deck, red below the waterline. Clearcoat gloss, no rust, no grime.
- **Stickers, not paint:** hull numbers and insignia are printed sticker decals with a white border.
- **Water:** real waves, foam, reflections and sun glints. The board’s grid and A–J / 1–10 labels show through it, bent by the waves.
- **Pegs:** oversized. White misses float on a little ring; red hits stand in the deck holes.
- **Destruction is cartoon:** ships pop apart into plastic pieces, crew float off in life rings, smoke is soft puffs. No fire, no explosions with debris, nobody hurt.
- **Camera:** periscope just above the waterline, so ships tower over you and distant ones fade into haze. The miniature (tilt-shift) blur is saved for the overhead end-of-round view, where the camera pulls up and reveals the whole thing as a toy board.
- **Palette:** saturated turquoise sea, clear blue sky, warm sun. Toy colors stay bright; nothing muddy.
- **HUD:** rounded, chunky, toy-like. Yellow accent (#ffcf3f) on navy. Large enough to read from the back of the line.
- **Original art only:** we use the board-game mechanic and the theme, not Hasbro’s box art, logo or ship designs.

## Projector and booth

The projector will change how the game looks more than any shader, so test on the real one early.

- **Contrast drops.** Projectors wash out darks, especially with any light in the booth. The art already avoids depending on deep shadows; keep the booth interior as dark as possible.
- **Brightness:** aim for a projector of 3,000+ lumens if the booth gets daylight through the door.
- **Resolution:** design for 1920×1080. Text and HUD sizes are set for reading from about 3–4 m away.
- **Computer:** the game needs a laptop with a real graphics card (not just integrated graphics) to hold 60 fps at 1080p. Confirm which machine we’re using and test it by February.
- **Sound:** needs speakers, and the carnival midway is loud. Hits, sinks and the countdown must work with sound off too.

## Build plan

The game runs in Chrome on Three.js, so anyone can open it from a link and other Claude agents can work on it in parallel.

1. **Style test** — built: full toy fleet at huge scale, wakes, artillery with elevation, aim guide, hits, misses, ships popping apart, crew in life rings, overhead board reveal. Open the [style test](https://claude.ai/artifact/WsjmgKvjMiMBp36HDjURhA).
2. **Hand off to Claude Code agents** — the project ships with a CLAUDE.md that explains the architecture, the art rules and how to check renders.
3. **Playable round** — hidden fleet, sonar, round timer, shell count, score, debrief.
4. **Juice** — sound, music, crew voice lines, better smoke and splash, a shell-cam option.
5. **Attract mode and briefing** — what the line watches while waiting.
6. **Hardware bridge** — Arduino + Web Serial behind the input contract.
7. **Booth tuning** — on the real projector with real crews: difficulty, timing, brightness.

## Open questions

- [ ] Is the toy-diorama look in the style test the direction, or should it lean more toy or more real?
- [ ] The cockpit is now a gun turret, not a submarine. Does the booth’s physical build change with it?
- [ ] Flat shots (raise the gun to shoot farther) or high lobbing arcs (more spectacle, but raise the gun to land closer)? The style test uses flat shots.
- [ ] Who on the team builds the wheel, elevation crank, breech and button, and when can we test one?
- [ ] Which laptop and projector will run the booth?
- [ ] Do shells need to be physically returned to a rack between crews, and who resets them?
- [ ] Daily leaderboard: yes or no?
- [ ] Sound: speakers in the booth, and how loud can we go?
