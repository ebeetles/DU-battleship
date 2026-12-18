import * as THREE from 'three';
import { mulberry32 } from './fleet.js';

// Game rules and the round: attract → briefing → play → over → debrief → attract.
// Reads only the input contract (signals + load/fire/start events) and drives the HUD
// through `view()`. All timing runs on simulation time, so still frames are exact.

// Balance knobs. The fleet has 14 holes (5+4+3+2), so 18 shells leave room to sink it all
// with a few misses.
export const SHELLS_PER_ROUND = 18;
const RACKS = 3;

// Score = hits + a bonus per ship sunk. Ranks are always positive: everyone is at least a
// Cadet, and 3 hits without a single sink already earns Lieutenant.
// Max score: 14 hits + 4 sinks × 2 = 22.
export const SINK_BONUS = 2;
export const RANKS = [
  { name: 'Cadet', min: 0 },
  { name: 'Lieutenant', min: 3 },  // 3 hits, or a destroyer (2 hits + 2)
  { name: 'Captain', min: 8 },     // e.g. carrier sunk + 1 hit, or 8 hits
  { name: 'Admiral', min: 16 },    // e.g. carrier + battleship + cruiser sunk (18), or 12 hits + 2 sinks
];
export const scoreOf = (hits, sunk) => hits + SINK_BONUS * sunk;
export const rankOf = (score) => RANKS.reduce((r, x) => (score >= x.min ? x : r), RANKS[0]).name;

// the style test's hand-placed damage: a couple of red pegs and a scatter of misses
export function dressDemo(fleet, prehit) {
  const bs = fleet.byName('battleship');
  if (prehit >= 0) for (let k = 0; k < Math.min(prehit, bs.holes.length); k++) fleet.placeRedPeg(bs, k, false);
  else fleet.placeRedPeg(bs, 2, false);
  fleet.placeRedPeg(fleet.byName('destroyer'), 1, false);
  for (const [i, j] of [[2, 8], [8, 2], [1, 6], [6, 1], [3, 0], [9, 5], [5, 9]]) fleet.spawnMissPeg(i, j);
}

export function makeGame(world, fleet, artillery, hud) {
  const { num, params } = world;
  const DUR = { brief: num('brieflen', 15), play: num('roundlen', 105), debrief: num('debrieflen', 25), over: 2.5, overSunk: 4, skip: 5 };
  const prehit = num('prehit', -1);

  const g = {
    state: 'attract', t: 0,
    racks: Array(RACKS).fill(false), reserve: 0,
    shots: 0, hits: 0, sunk: 0, endReason: null,
    emptyT: 0, said15: false, wipe: null, leftAtEnd: 0,
  };
  const live = () => g.state === 'play' || g.state === 'over'; // stats count while shells can still land

  function setState(s) { g.state = s; g.t = 0; }

  // ---------- shells ----------
  function fire() {
    if (world.ov > 0.3) return;
    const k = g.racks.indexOf(true);
    if (k < 0) { hud.flashEmpty(); return; }
    g.racks[k] = false; hud.renderTubes(g.racks);
    if (g.state === 'play') g.shots++;
    artillery.launch();
  }
  function load() {
    const k = g.racks.indexOf(false);
    if (k < 0 || g.reserve <= 0) return;
    g.racks[k] = true; if (g.state !== 'sandbox') g.reserve--;
    hud.renderTubes(g.racks, k);
  }
  // still-mode `fire=` hook: launches regardless of racks so old test URLs keep working
  function testFire() {
    if (world.ov > 0.3) return;
    if (g.state === 'play') g.shots++;
    artillery.launch();
  }

  // ---------- hits, misses, sinks ----------
  artillery.hooks.onHit = (s, lx, cell) => {
    if (live()) g.hits++;
    hud.callout(`Hit!${cell ? ' ' + cell.name : ''}`, 'hit');
    fleet.pegHit(s, lx);
  };
  artillery.hooks.onMiss = (cell) => {
    if (!cell) { hud.callout('Miss — off the board', 'miss'); return; }
    fleet.pegMiss(cell);
    hud.callout(`Miss ${cell.name}`, 'miss');
  };
  fleet.hooks.onSunk = (s) => {
    if (live()) g.sunk++;
    hud.callout(`You sunk the ${s.name}!`, 'sunk');
  };

  // ---------- round flow ----------
  // the screen fades to navy, `fn` swaps the world while it's covered, then it fades back
  const WIPE_IN = 0.35, WIPE_HOLD = 0.15, WIPE_OUT = 0.4;
  function wipeTo(fn) { if (!g.wipe) g.wipe = { t: 0, fn, done: false }; }
  function stepWipe(dt) {
    const w = g.wipe; if (!w) return;
    w.t += dt;
    if (!w.done && w.t >= WIPE_IN) { w.done = true; w.fn(); }
    if (w.t >= WIPE_IN + WIPE_HOLD + WIPE_OUT) g.wipe = null;
  }
  function wipeAmount() {
    const w = g.wipe; if (!w) return 0;
    if (w.t < WIPE_IN) return w.t / WIPE_IN;
    if (w.t < WIPE_IN + WIPE_HOLD) return 1;
    return Math.max(0, 1 - (w.t - WIPE_IN - WIPE_HOLD) / WIPE_OUT);
  }

  // fleet layouts: seed=N makes them repeatable (round k uses seed N+k); otherwise random
  let roundNo = 0;
  const layoutRng = () => (params.has('seed') ? mulberry32(num('seed', 1) + roundNo++) : Math.random);

  // a fresh board for a new crew
  function freshRound() {
    world.fx.clear(); artillery.clear(); fleet.clear();
    fleet.spawnRandom(layoutRng(), { duration: DUR.brief + DUR.play, gunX: world.cam.x, gunZ: world.cam.z });
    if (prehit >= 0) { const bs = fleet.byName('battleship'); for (let k = 0; k < Math.min(prehit, bs.holes.length); k++) fleet.placeRedPeg(bs, k, false); }
    artillery.resetPose();
    g.racks.fill(false); g.reserve = SHELLS_PER_ROUND;
    g.shots = g.hits = g.sunk = 0; g.endReason = null; g.emptyT = 0; g.said15 = false;
    // test hook: presunk=N starts the round with N ships (not the battleship) already gone
    for (const s of fleet.ships.filter((x) => x.name !== 'battleship').slice(0, num('presunk', 0))) { fleet.scuttle(s); g.sunk++; }
    hud.renderTubes(g.racks);
  }
  function startRound() {
    wipeTo(() => { freshRound(); world.ovTarget = 0; world.ov = 0; setState('briefing'); });
  }
  function endRound(reason) {
    g.endReason = reason;
    g.leftAtEnd = Math.max(0, DUR.play - g.t);
    setState('over');
    if (reason === 'fleet') {
      hud.callout('Fleet sunk!', 'sunk');
      // toy-colour confetti burst in front of the gun
      const c = world.camera, at = new THREE.Vector3(0, 0, -16).applyQuaternion(c.quaternion).add(c.position);
      at.y = 3;
      world.fx.chips(at, ['#ffcf3f', '#e0312b', '#ffffff', '#3fa7ff'], 120, 2.2);
    } else hud.callout(reason === 'time' ? 'Time!' : 'Out of shells!', 'hit');
  }
  function toAttract() {
    wipeTo(() => {
      world.fx.clear(); artillery.clear(); fleet.clear();
      fleet.spawnDemo(); dressDemo(fleet, -1);
      artillery.resetPose();
      g.racks.fill(false); g.reserve = 0; hud.renderTubes(g.racks);
      world.ovTarget = 0; world.ov = 0;
      setState('attract');
    });
  }

  // ---------- one simulation step ----------
  function step(t, dt, input) {
    g.t += dt;
    stepWipe(dt);
    const sig = input.poll(dt);
    const events = input.drainEvents();
    if (g.wipe && !g.wipe.done) return; // fading out of the old state: ignore the crew until the swap

    const canAim = world.ov < 0.5 && g.state !== 'over' && g.state !== 'debrief';
    if (canAim) artillery.steer(sig, dt);

    for (const ev of events) {
      if (g.state === 'attract') { if (ev === 'fire' || ev === 'start') startRound(); }
      else if (g.state === 'briefing') { if (ev === 'load') load(); } // fire stays locked until GO
      else if (g.state === 'play' || g.state === 'sandbox') { if (ev === 'fire') fire(); else if (ev === 'load') load(); }
      else if (g.state === 'debrief') { if ((ev === 'fire' || ev === 'start') && g.t > DUR.skip) toAttract(); }
    }

    if (g.state === 'briefing' && g.t >= DUR.brief) {
      setState('play');
      hud.callout('Fire!', 'hit');
    } else if (g.state === 'play') {
      const left = DUR.play - g.t;
      if (!g.said15 && left <= 15 && DUR.play > 20) { g.said15 = true; hud.callout('15 seconds!', 'hit'); }
      const empty = g.reserve === 0 && !g.racks.includes(true) && artillery.inFlight() === 0 && !fleet.busy();
      g.emptyT = empty ? g.emptyT + dt : 0;
      if (fleet.ships.length && fleet.ships.every((s) => s.state !== 'afloat')) endRound('fleet');
      else if (left <= 0) endRound('time');
      else if (g.emptyT > 2) endRound('shells');
    } else if (g.state === 'over' && g.t >= (g.endReason === 'fleet' ? DUR.overSunk : DUR.over)) {
      setState('debrief');
      world.ovTarget = 1;
    } else if (g.state === 'debrief' && g.t >= DUR.debrief) {
      toAttract();
    }
  }

  // ---------- what the HUD shows ----------
  function view() {
    const total = fleet.ships.length;
    return {
      state: g.state, t: g.t,
      brief: DUR.brief, timeLeft: g.state === 'play' ? Math.max(0, DUR.play - g.t) : g.state === 'briefing' ? DUR.play : g.leftAtEnd ?? 0,
      reserve: g.reserve, racks: g.racks,
      needLoad: (g.state === 'play' || g.state === 'briefing') && !g.racks.includes(true) && g.reserve > 0,
      ships: fleet.ships.map((s) => ({ name: s.name, holes: s.holes.length, filled: s.filled.filter(Boolean).length, sunk: s.state !== 'afloat' })),
      shots: g.shots, hits: g.hits, sunk: g.sunk, total, endReason: g.endReason,
      score: scoreOf(g.hits, g.sunk), rank: rankOf(scoreOf(g.hits, g.sunk)),
      perRound: SHELLS_PER_ROUND, playLen: DUR.play,
      canSkip: g.state === 'debrief' && g.t > DUR.skip,
      wipe: wipeAmount(),
    };
  }

  // Test hook (state=debrief&hits=N[&shots=M]): the end of a round with N hits, to preview each
  // rank screen. Holes fill biggest ship first; a full ship breaks up and counts as sunk.
  // Misses (shots − hits, shots defaulting to every shell) drop white pegs on open water.
  function fakeResult(hits) {
    let left = Math.max(0, Math.min(hits, fleet.ships.reduce((n, s) => n + s.holes.length, 0)));
    g.hits = left; g.sunk = 0;
    g.shots = Math.max(g.hits, num('shots', SHELLS_PER_ROUND));
    const onSunk = fleet.hooks.onSunk; fleet.hooks.onSunk = null; // no callouts
    for (const s of fleet.ships) {
      const k = Math.min(left, s.holes.length); left -= k;
      for (let h = 0; h < k; h++) fleet.placeRedPeg(s, h, false);
      if (k === s.holes.length) { fleet.breakup(s); g.sunk++; }
    }
    fleet.hooks.onSunk = onSunk;
    const nearShip = (x, z) => fleet.ships.some((s) => {
      const dx = x - s.x, dz = z - s.z, c = Math.cos(s.yaw), sn = Math.sin(s.yaw);
      return Math.abs(dx * c - dz * sn) < s.len + 1.5 && Math.abs(dx * sn + dz * c) < s.beam + 1.5;
    });
    const used = new Set();
    for (let m = g.shots - g.hits, tries = 0; m > 0 && tries < 500; tries++) {
      const i = Math.floor(Math.random() * 10), j = Math.floor(Math.random() * 10);
      const [x, z] = [(i + 0.5) * 3 - 15, (j + 0.5) * 3 - 15];
      if (used.has(i + ',' + j) || nearShip(x, z)) continue;
      used.add(i + ',' + j); fleet.spawnMissPeg(i, j); m--;
    }
    g.reserve = 0; hud.renderTubes(g.racks);
  }

  // ---------- starting state (state= URL param) ----------
  {
    const s = params.get('state') || 'attract';
    if (s === 'sandbox') { g.racks.fill(true); g.reserve = Infinity; setState('sandbox'); }
    else if (s === 'briefing' || s === 'play' || s === 'debrief') {
      freshRound(); setState(s);
      if (s === 'debrief') { world.ovTarget = 1; world.ov = 1; if (params.has('hits')) fakeResult(num('hits', 0)); }
    }
    hud.renderTubes(g.racks);
  }

  return { g, fire, load, testFire, step, view };
}
