# Booth Battleship

A Battleship-themed game for Delta Upsilon's booth at CMU Spring Carnival. It runs in Chrome on a laptop and is shown on one big projector. A crew of 1–3 visitors aims a twin deck gun at a toy fleet on a giant Battleship board. A round is about 2.5 minutes. Physical controls (wheel, elevation crank, shell breech, fire button) come later. Keyboard and mouse stand in for them now.

Full game design: `docs/design.md`. Target look: `docs/reference/*.jpg`. (`ref5_overhead.jpg` was re-shot on 2026-12-17 with the reframed overhead camera: the whole board, rows A–J and all labels, panned slightly left to leave room for the mission report. The old reference cropped rows I–J.)

**Visual quality is the top priority.** People in line judge the booth by how it looks. Any change that makes it look worse is a regression, even if it adds a feature.

## Run it

No build step. Plain ES modules with an import map; three.js r187 is vendored in `vendor/`.

```
python3 -m http.server 8000      # then open http://localhost:8000
```

Controls: Enter (or fire) start · A/D traverse · W/S elevate · drag to aim · Space or click fire · L load · G aim guide · V overhead view · H hide HUD · R reset.

The page boots into attract mode. A round: attract → briefing (15 s) → play (1:45, `SHELLS_PER_ROUND` = 18 shells in `game.js`, racks start empty) → over (2.5 s callout; 4 s if the whole fleet sank) → debrief (25 s, overhead view, mission report; fire skips it after 5 s) → attract. A navy wipe covers each board reset. `?state=sandbox` is the old free-play style test (full racks, endless shells, help chip).

## Files

| File | What it holds |
| --- | --- |
| `index.html` | Page, import map, all HUD markup and CSS |
| `src/main.js` | Wiring: renderer, lighting, haze, water, post, camera (gun view ↔ overhead), still-mode test hooks, `step`/`draw` loop. Owns the shared `world` object (`scene`, `camera`, `fx`, `cam`, `ov`, `shake`…) |
| `src/fleet.js` | Ships on the board: the demo fleet, the round spawner (`planFleet`: random lanes on rows/columns A–H only, no overlap or touching, all in reach; ships cruise their lane and stop), motion, wave riding, red/white pegs, peg-drop anims, sinking/breakup, sailors, water uniforms for hulls and pegs. Board helpers (`cellOf`, `cellCentre`) |
| `src/artillery.js` | Twin deck gun: ballistics, shells in flight, hit/miss detection (reports through `hooks.onHit/onMiss`), aim preview, gun recoil/flash |
| `src/game.js` | Rules and the round state machine (attract/briefing/play/over/debrief/sandbox), shell racks + reserve, stats, rank, screen wipe, `view()` for the HUD. All timing on simulation time |
| `src/hud.js` | DOM HUD driven by `game.view()`: gun readouts, timer, fleet tracker, briefing cards, mission report, wipe. In still mode it freezes CSS animations at the right moment |
| `src/input.js` | The input contract: `signals` (`traverse`, `elevate`, `elevateAbs`), `events` (`load`/`fire`/`start`), and a separate `ops` channel for operator toggles (view/aim/HUD/reset). Keyboard and mouse map onto it; hardware adapters call `set()`/`push()`. Nothing else reads raw keys |
| `src/ships.js` | Procedural toy models: hulls, turrets, battleship/cruiser/destroyer/carrier, pegs, sailors in life rings, shells, player gun. Plastic material helper |
| `src/water.js` | Ocean shader: waves, reflections, the printed board under the water, foam around hulls and pegs, wakes, haze. Board canvas texture |
| `src/waves.js` | The wave model, in JS **and** GLSL. Floating objects use the JS copy; the shader uses the GLSL copy. Change both or neither |
| `src/sky.js` | One `skyColor()` function used by the sky dome, the environment map and water reflections, so the horizon always matches |
| `src/fx.js` | Pooled instanced particles: spray, surface foam, smoke puffs, plastic chips, splash crowns |
| `src/post.js` | Post chain: tilt-shift (only in overhead view), bloom, tone mapping, colour grade/vignette/grain |
| `tools/shot.py` | Headless screenshot harness (see below) |

The loop is split into `step(t, dt)` (simulation, no drawing) and `draw(t)`. Keep that split: still-frame testing depends on it.

## Look at your work

You cannot judge visual changes from code. Render frames and look at them before you say a visual change is done.

```
pip install playwright && python3 -m playwright install chromium
python3 tools/shot.py hero=t=4 hit="t=3.6&aim=999&fire=1&nohud" top="t=6&view=top&nohud"
```

URL parameters (all optional, usable in the browser too):

| Param | Effect |
| --- | --- |
| `still` | Step from 0 to `t` without drawing, draw one frame, set `window.__ready` |
| `t` | Time in seconds |
| `state=` | Start in `attract` (default), `briefing`, `play`, `debrief` or `sandbox` |
| `brieflen`, `roundlen`, `debrieflen` | Phase lengths in seconds (15 / 105 / 25), shorten for tests |
| `start=1` | Press start at these times |
| `fire=1,2.5` | Fire at these times (test hook: ignores the shell racks, counts as a shot in play) |
| `aim=x,z` | Auto-aim the gun at a world point every step; `aim=999` or `aim=battleship\|carrier\|cruiser\|destroyer` tracks a ship |
| `prehit=N` | Pre-fill the battleship's first N peg holes (`prehit=3` + one hit sinks it) |
| `seed=N` | Repeatable fleet layouts (round k uses seed N+k); otherwise random every round |
| `hits=N`, `shots=M` | With `state=debrief`: jump to the end of a round with N hits (holes fill biggest ship first, full ships break up) and M shells fired (default 18; misses drop white pegs). Render at `t≈11` so the breakups have settled. Ranks: `hits=0` Cadet, `3` Lieutenant, `6` Captain, `12` Admiral |
| `presunk=N` | In a round, N ships other than the battleship start already sunk (to reach "fleet sunk") |
| `view=top` | Start in the overhead view |
| `nohud`, `noaim` | Hide HUD / aim guide |
| `cx`, `cz`, `yaw`, `pitch`, `eye`, `elev` | Camera / gun pose |
| `exp`, `fog` | Exposure, haze density |

For refactors, prove nothing changed: `--seed N` makes particles repeat exactly, `--out DIR` writes to `shots/DIR/`, and `tools/diff.py shots/A shots/B` compares two folders pixel by pixel.

Round examples: `state=briefing&t=8` (crew roles), `state=play&roundlen=20&t=8.5` (last 15 s), `state=play&roundlen=10&aim=999&fire=1,3,5,7&prehit=1&t=22` (debrief), `state=play&presunk=3&prehit=3&aim=999&fire=1&t=4.6` (fleet sunk), `start=0.5&brieflen=3&roundlen=6&debrieflen=6&t=21` (a whole round back to attract). `window.__game` exposes the modules for live tests.

Rendering is software WebGL here, so it's slow (~3–6 s per frame) and frame rate means nothing. Check performance on the real booth laptop.

## Art rules (keep these unless the design changes)

- **The toys are plastic, the world is real.** Anything a kid could hold is glossy plastic: clearcoat, soft bevels, flat saturated colours, no grime. Light, water, sky and haze are physically motivated.
- **Huge scale from the gun view:** camera just above the waves, ships tower, distant ships fade into haze (FogExp2; the water shader uses the same formula). No tilt-shift in the gun view: it makes things look small.
- **Miniature reveal:** the overhead view turns on tilt-shift so the board reads as a toy diorama. It frames the whole board including row J and the labels; the focus band (0.28) is wide enough that rows A and J stay readable while the sea around the board blurs.
- **Destruction is cartoon:** ships pop apart into floating plastic parts, sailors bob in striped life rings and wave. No fire, no gore, nobody hurt.
- **Pegs:** white = miss, floats on a ring on its cell. Red = hit, drops into the ship's deck hole.
- **HUD:** chunky rounded type, yellow `#ffcf3f` on navy, readable from 4 m.
- **Original art only:** use the Battleship mechanic and theme, never Hasbro's logo, box art or ship designs.
- **Projector:** projectors wash out darks. Don't rely on deep shadows or subtle dark detail.

## Gotchas already paid for

- `new THREE.Vector4()` defaults to `w = 1`. An "empty" uniform slot made from it produced a divide-by-zero stripe across the sea. Unused slots must be `(0,0,0,0)` and the shader must skip them.
- After changing a DirectionalLight's shadow camera bounds, call `shadow.camera.updateProjectionMatrix()`.
- A large `shadow.normalBias` (0.03) erased all shadows at this scale. Current values: bias −0.0002, normalBias 0.005.
- `PCFSoftShadowMap` is removed in r187; use `PCFShadowMap`.
- ShaderMaterials output linear colour; tone mapping and sRGB happen in `OutputPass`. Colours passed as `THREE.Color` uniforms are already linear.
- Water shader uniform arrays are fixed-size: 6 ships (`uShips`, `uShipsB`), 24 pegs (`uPegs`; a round can leave 18 misses). Raise both the JS arrays and the GLSL declarations together.
- A first-person aim arc mostly hides behind itself (you look along it). The upright landing post is what actually communicates the aim.

## Known art debt

- Splash crowns are solid white lathe cups and read as plastic cups in a group (see `docs/reference/ref3_sink.jpg`). Replace with something more watery but still stylised.
- Smoke puffs share the white water-particle material, so smoke looks like foam. Give smoke its own soft, slightly grey material.
- Clouds are soft fbm blobs, so they look blurry next to the crisp toys. Chunkier, more defined toy-like clouds would fit better.

## Backlog (in order)

1. ~~**Input layer**~~ done (`src/input.js`). Remaining: a Web Serial adapter that maps Arduino lines (`T:0.42`, `E:-0.1`, `L`, `F`) onto `input.set()`/`input.push()` (see item 7).
2. ~~**Round state machine**~~ done. Still open: smoke on damaged ships in the last 15 s (needs the smoke material, see art debt); briefing lights on the physical stations.
3. ~~**Fleet spawner**~~ done. Ships spawn only in rows A–H (rows I–J sit right in front of the gun).
4. **Hidden information + sonar:** Battleship is about not knowing where the ships are. Design is open. Options: haze/smoke screens that hide ships until a sonar ping briefly outlines them, or ships fully hidden with only ping silhouettes. Prototype one and render it.
5. **Scoring and ranks:** first pass done in `game.js`: score = hits + 2 per sink; Cadet 0, Lieutenant 3, Captain 8, Admiral 16 (max 22). Tune in playtests. Still open: time bonus, leaderboard.
6. **Audio:** gun boom, whistle, splash, plastic clatter, crew "you sunk my…" lines, music that speeds up for the last 15 s. Everything must still read with sound off.
7. **Hardware bridge:** Web Serial adapter + an Arduino sketch in `hardware/`.
8. **Performance:** `?fps` overlay; hold 60 fps at 1080p on the booth laptop. Shadow map is 4096², the water mesh is 420×420; both are candidates to scale down.

Open design questions live at the end of `docs/design.md`. Don't silently decide them; note what you assumed.
