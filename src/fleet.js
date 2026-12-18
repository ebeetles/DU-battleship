// The fleet on the board: ships riding the waves, peg holes, floating miss pegs,
// peg-drop animations, and the toy-like breakup when a ship sinks.
import * as THREE from 'three';
import { BOARD, BOARD_SIZE } from './water.js';
import { makeBattleship, makeCruiser, makeDestroyer, makeCarrier, makeFloatingPeg, makePeg, makeSailor } from './ships.js';
import { waveHeight } from './waves.js';

// ---------- board helpers ----------
export const HALF = BOARD_SIZE / 2, CELL = BOARD.cell, LETTERS = 'ABCDEFGHIJ';
export const cellOf = (x, z) => {
  const i = Math.floor((x + HALF) / CELL), j = Math.floor((z + HALF) / CELL);
  return i < 0 || i > 9 || j < 0 || j > 9 ? null : { i, j, name: LETTERS[j] + (i + 1), x: (i + 0.5) * CELL - HALF, z: (j + 0.5) * CELL - HALF };
};
export const cellCentre = (i, j) => [(i + 0.5) * CELL - HALF, (j + 0.5) * CELL - HALF];

const rnd = (a, b) => a + Math.random() * (b - a);

// small seeded PRNG so `seed=` gives the same layouts every time
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0; let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// the round's fleet, biggest first (also the order of the HUD's fleet tracker)
const FLEET = [
  { name: 'aircraft carrier', make: makeCarrier, n: 5 },
  { name: 'battleship', make: makeBattleship, n: 4 },
  { name: 'cruiser', make: makeCruiser, n: 3 },
  { name: 'destroyer', make: makeDestroyer, n: 2 },
];
const MAX_SPEED = 0.2, MIN_TRAVEL = 1.5; // units/s, cells

// Plan a round's fleet. Each ship gets a lane (a row or a column), a direction and a travel
// distance: it cruises along its lane for `duration` seconds and eases to a stop, so it never
// leaves the board. Rules for the cells a ship sweeps from start to stop:
//   - no two ships' swept cells touch, not even diagonally (keeps the board readable and
//     makes it obvious which ship a shell hit);
//   - every swept cell centre is within `reach` of the gun;
//   - only rows A–H (`rows` = 8): rows I–J sit right in front of the gun, where a ship fills
//     half the frame and hides the rest of the fleet.
// Ships are placed biggest first. If one can't be fitted, the whole fleet starts over (greedy
// placement can paint itself into a corner); each attempt also asks for a little less travel.
// Only the last few restarts allow a ship to stand still; if even that fails, it throws.
// Pure: no scene access, so it can be tested on its own.
export function planFleet(rng, opts) {
  const RESTARTS = 120;
  for (let r = 0; r < RESTARTS; r++) {
    const plans = tryFleet(rng, opts, r >= RESTARTS - 10);
    if (plans) return plans;
  }
  throw new Error('fleet spawner: no room for the fleet');
}

function tryFleet(rng, { duration, gunX, gunZ, reach = 36, rows = 8 }, allowStill) {
  const blocked = Array.from({ length: 10 }, () => Array(10).fill(false));
  const okCell = ([i, j]) => !blocked[j][i] && Math.hypot((i + 0.5) * CELL - HALF - gunX, (j + 0.5) * CELL - HALF - gunZ) <= reach;
  const plans = [];
  const TRIES = 150;
  for (const spec of FLEET) {
    const { n } = spec;
    let plan = null;
    for (let attempt = 0; attempt < TRIES && !plan; attempt++) {
      const row = rng() < 0.5, lane = Math.floor(rng() * (row ? rows : 10)), dir = rng() < 0.5 ? 1 : -1;
      const span = row ? 10 : rows; // cells available along the lane
      const shrink = allowStill ? 1 - attempt / TRIES : 1 - 0.6 * (attempt / TRIES);
      const maxTravel = Math.max(0, Math.min(span - n, (MAX_SPEED * duration) / CELL) * shrink);
      if (!allowStill && maxTravel < MIN_TRAVEL) continue;
      const travel = maxTravel <= MIN_TRAVEL ? maxTravel : MIN_TRAVEL + rng() * (maxTravel - MIN_TRAVEL);
      const swept = n + Math.ceil(travel - 1e-6);
      const a = Math.floor(rng() * (span - swept + 1));
      const cells = Array.from({ length: swept }, (_, k) => (row ? [a + k, lane] : [lane, a + k]));
      if (cells.every(okCell)) plan = { spec, row, lane, dir, travelCells: travel, a, swept, cells };
    }
    if (!plan) return null;
    for (const [i, j] of plan.cells) for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      const ii = i + di, jj = j + dj;
      if (ii >= 0 && ii < 10 && jj >= 0 && jj < 10) blocked[jj][ii] = true;
    }
    const { row, lane, dir, a, swept } = plan;
    const start = dir > 0 ? a : a + swept - n; // first cell the ship covers
    const along = (start + n / 2) * CELL - HALF, across = (lane + 0.5) * CELL - HALF;
    // local +x is the bow: rows sail ±x, columns sail ∓z
    plan.yaw = row ? (dir > 0 ? 0 : Math.PI) : (dir > 0 ? -Math.PI / 2 : Math.PI / 2);
    plan.x = row ? along : across; plan.z = row ? across : along;
    plan.travel = plan.travelCells * CELL;
    plans.push(plan);
  }
  return plans;
}

export function makeFleet(world) {
  const { scene, fx, water } = world;
  const ships = [];
  const missPegs = [];
  const anims = [];
  const pieces = [];
  const arms = new WeakMap();
  // game.js sets this to react when a ship goes down
  const hooks = { onSunk: null };

  function addShip(obj, name, x, z, yaw, speed) {
    scene.add(obj);
    const s = {
      obj, name, x0: x, z0: z, x, z, yaw, speed, d: 0,
      len: obj.userData.halfLen, beam: obj.userData.halfBeam,
      y: 0, pitch: 0, roll: 0,
      holes: obj.userData.holes, filled: obj.userData.holes.map(() => false),
      state: 'afloat', sinkT: 0,
    };
    ships.push(s);
    return s;
  }

  // the hand-composed style-test fleet (attract mode's hero shot)
  function spawnDemo() {
    addShip(makeBattleship(), 'battleship', 0, 4.5, 0, 0.22);
    addShip(makeCruiser(), 'cruiser', 7.5, -4.5, Math.PI, 0.3);
    addShip(makeCarrier(), 'aircraft carrier', -4.5, -13.5, 0, 0.14);
    addShip(makeDestroyer(), 'destroyer', -10.5, -3, Math.PI / 2, 0.32);
  }

  // Random non-overlapping placement on grid rows/columns (see planFleet), turned into ships.
  function spawnRandom(rng, opts) {
    for (const p of planFleet(rng, opts)) {
      const s = addShip(p.spec.make(), p.spec.name, p.x, p.z, p.yaw, p.travel / opts.duration);
      s.travel = p.travel;
    }
  }

  function placeRedPeg(s, k, drop) {
    const h = s.holes[k];
    const peg = makePeg('#e0312b');
    const sc = h.scale.x * 0.95;
    peg.scale.setScalar(sc);
    const target = h.position.clone(); target.y -= 0.36 * sc;
    peg.position.copy(target);
    s.obj.add(peg);
    s.filled[k] = true;
    if (drop) { peg.position.y += 10; anims.push({ kind: 'pegdrop', obj: peg, ship: s, target, v: 0 }); }
  }
  // a shell struck ship s at local x = lx: drop a red peg into the nearest empty hole
  function pegHit(s, lx) {
    let best = -1, bd = 1e9;
    s.holes.forEach((ho, k) => { if (!s.filled[k]) { const d = Math.abs(ho.position.x - lx); if (d < bd) { bd = d; best = k; } } });
    if (best >= 0) placeRedPeg(s, best, true);
  }

  // misses: white pegs floating on cell centres
  function addMissPeg(obj, x, z) {
    obj.position.set(x, 0, z);
    if (!obj.parent) scene.add(obj);
    missPegs.push({ obj, x, z, yaw: Math.random() * 6, y: 0, pitch: 0, roll: 0 });
  }
  function spawnMissPeg(i, j) {
    const [x, z] = cellCentre(i, j);
    addMissPeg(makeFloatingPeg(), x, z);
  }
  // a shell splashed into cell: drop a white peg from the sky onto it
  function pegMiss(cell) {
    const o = makeFloatingPeg(); scene.add(o);
    anims.push({ kind: 'missdrop', obj: o, x: cell.x, z: cell.z, y: 10, v: 0, delay: 0.5 });
  }

  function ride(f, len, beam, t, pk, rk) {
    const c = Math.cos(f.yaw), s = Math.sin(f.yaw);
    const fx_ = c * len, fz = -s * len, sx = s * beam, sz = c * beam;
    const hB = waveHeight(f.x + fx_, f.z + fz, t), hS = waveHeight(f.x - fx_, f.z - fz, t);
    const hP = waveHeight(f.x + sx, f.z + sz, t), hQ = waveHeight(f.x - sx, f.z - sz, t);
    return [(hB + hS + hP + hQ) / 4, Math.atan2(hB - hS, 2 * len) * pk, Math.atan2(hP - hQ, 2 * beam) * rk];
  }

  function updateShips(t, dt) {
    const k = world.STILL ? 1 : 1 - Math.exp(-dt * 2.5); // big ships: heavy, slow response
    for (const s of ships) {
      if (s.state === 'gone') continue;
      let dd;
      if (s.travel !== undefined) {
        // lane ship: cruise to the end of the lane, easing off over the last couple of units
        s.vNow = s.state === 'afloat' ? s.speed * Math.min(1, Math.max(0, (s.travel - s.d) / 2)) : 0;
        s.d += s.vNow * dt;
        dd = s.d;
      } else {
        if (s.state === 'afloat') s.d += s.speed * dt;
        dd = ((s.d + 45) % 90 + 90) % 90 - 45; // demo fleet: endless loop
      }
      s.x = s.x0 + Math.cos(s.yaw) * dd;
      s.z = s.z0 - Math.sin(s.yaw) * dd;
      const [y, p, r] = ride(s, s.len, s.beam, t, 0.55, 0.45);
      s.y += (y - s.y) * k; s.pitch += (p - s.pitch) * k; s.roll += (r - s.roll) * k;
      let extraPitch = 0, drop = 0;
      if (s.state === 'sinking') {
        s.sinkT += dt;
        extraPitch = THREE.MathUtils.smoothstep(s.sinkT, 0.5, 5) * 0.32;
        drop = Math.pow(Math.max(0, s.sinkT - 0.6), 1.6) * 0.17;
        if (s.sinkT > 10) { s.state = 'gone'; scene.remove(s.obj); continue; }
      }
      s.obj.position.set(s.x, s.y - drop, s.z);
      s.obj.rotation.set(0, 0, 0);
      s.obj.rotateY(s.yaw); s.obj.rotateZ(s.pitch + extraPitch); s.obj.rotateX(-s.roll);
    }
    const kp = world.STILL ? 1 : 1 - Math.exp(-dt * 4);
    for (const f of missPegs) {
      const [y, p, r] = ride(f, 0.4, 0.4, t, 0.8, 0.8);
      f.y += (y - f.y) * kp; f.pitch += (p - f.pitch) * kp; f.roll += (r - f.roll) * kp;
      f.obj.position.set(f.x, f.y, f.z);
      f.obj.rotation.set(0, 0, 0);
      f.obj.rotateY(f.yaw); f.obj.rotateZ(f.pitch); f.obj.rotateX(-f.roll);
    }
  }

  // ---------- sinking: the ship pops apart like a toy ----------
  function breakup(s) {
    s.state = 'sinking'; s.sinkT = 0;
    s.obj.updateMatrixWorld(true);
    for (const k of [...s.obj.children]) {
      if (k.userData.paint) k.attach(k.userData.paint);
    }
    for (const k of [...s.obj.children]) {
      if (k.userData.hullPart) continue;
      if (k.userData.hole) { k.visible = false; continue; }
      scene.attach(k);
      const out = new THREE.Vector3(k.position.x - s.x, 0, k.position.z - s.z);
      if (out.lengthSq() < 0.01) out.set(rnd(-1, 1), 0, rnd(-1, 1));
      out.normalize();
      pieces.push({
        obj: k, floating: false, ft: 0,
        v: new THREE.Vector3(out.x * rnd(0.8, 2.2), rnd(3, 5.5), out.z * rnd(0.8, 2.2)),
        w: new THREE.Vector3(rnd(-3, 3), rnd(-3, 3), rnd(-3, 3)),
      });
    }
    const crew = Math.max(3, Math.round(s.len * 0.8));
    for (let i = 0; i < crew; i++) {
      const sl = makeSailor();
      sl.scale.setScalar(1.9);
      sl.position.set(s.x + rnd(-s.len * 0.6, s.len * 0.6), s.y + 1.2, s.z + rnd(-0.4, 0.4));
      scene.add(sl);
      const side = Math.random() < 0.5 ? -1 : 1;
      pieces.push({ obj: sl, sailor: true, floating: false, ft: 0, phase: rnd(0, 6), v: new THREE.Vector3(rnd(-1, 1), rnd(3.5, 5.5), side * rnd(1, 2.2)), w: new THREE.Vector3() });
    }
    const c = new THREE.Vector3(s.x, s.y, s.z);
    fx.splash(c, 1.8);
    fx.chips(c.clone().setY(s.y + 1), ['#98a6b6', '#5f7189', '#c99f68', '#e0312b'], 60, 1.6);
    hooks.onSunk?.(s);
    world.shake = 1;
  }

  function updatePieces(t, dt) {
    const camera = world.camera;
    for (let i = pieces.length - 1; i >= 0; i--) {
      const p = pieces[i], o = p.obj;
      const h = waveHeight(o.position.x, o.position.z, t);
      if (!p.floating) {
        p.v.y -= 7 * dt;
        o.position.addScaledVector(p.v, dt);
        if (p.sailor) o.rotation.y += 4 * dt;
        else { o.rotation.x += p.w.x * dt; o.rotation.y += p.w.y * dt; o.rotation.z += p.w.z * dt; }
        if (o.position.y < h && p.v.y < 0) {
          p.floating = true; p.v.multiplyScalar(0.06); p.v.y = 0;
          fx.splash(o.position.clone().setY(h), p.sailor ? 0.18 : 0.3);
        }
        continue;
      }
      p.ft += dt;
      p.v.multiplyScalar(Math.exp(-dt * 0.6));
      o.position.x += p.v.x * dt; o.position.z += p.v.z * dt;
      if (p.sailor) {
        o.position.y = h - 0.05;
        const dx = camera.position.x - o.position.x, dz = camera.position.z - o.position.z;
        const want = Math.atan2(-dz, dx);
        let d = want - o.rotation.y; d = Math.atan2(Math.sin(d), Math.cos(d));
        o.rotation.y += d * Math.min(1, dt * 1.5);
        o.rotation.x = Math.sin(t * 1.7 + p.phase) * 0.12; o.rotation.z = Math.cos(t * 1.3 + p.phase) * 0.12;
        let a = arms.get(o);
        if (!a) { a = []; o.traverse((c) => { if (c.userData.arm || c.userData.hand) a.push(c); }); arms.set(o, a); }
        const wave = Math.sin(t * 7 + p.phase);
        for (const c of a) {
          const s = c.userData.arm || c.userData.hand;
          if (c.userData.arm) c.rotation.x = -s * (1.0 + 0.45 * wave);
          else { c.position.y = 0.36 + 0.03 * wave; c.position.z = s * (0.24 + 0.02 * wave); }
        }
      } else {
        const sink = Math.max(0, p.ft - 14) * 0.12;
        o.position.y = h + 0.02 - sink;
        o.rotation.x *= Math.exp(-dt * 0.8); o.rotation.z *= Math.exp(-dt * 0.8);
        if (sink > 3) { scene.remove(o); pieces.splice(i, 1); }
      }
    }
  }

  function updateAnims(t, dt) {
    for (const a of anims) {
      if (a.done) continue;
      if (a.kind === 'pegdrop') {
        a.v += 16 * dt; a.obj.position.y -= a.v * dt;
        if (a.obj.position.y <= a.target.y) {
          a.obj.position.y = a.target.y; a.done = true;
          const wp = a.obj.getWorldPosition(new THREE.Vector3());
          fx.chips(wp.setY(wp.y + 0.6), ['#e0312b', '#ffffff'], 10, 0.6);
          const s = a.ship;
          if (s.state === 'afloat' && s.filled.every(Boolean)) anims.push({ kind: 'delay', t: 0.5, fn: () => breakup(s) });
        }
      } else if (a.kind === 'missdrop') {
        if (a.delay > 0) { a.delay -= dt; a.obj.visible = false; continue; }
        a.obj.visible = true;
        a.v += 16 * dt; a.y -= a.v * dt;
        const h = waveHeight(a.x, a.z, t);
        a.obj.position.set(a.x, Math.max(a.y, h), a.z);
        if (a.y <= h) { a.done = true; fx.splash(new THREE.Vector3(a.x, h, a.z), 0.45); addMissPeg(a.obj, a.x, a.z); }
      } else if (a.kind === 'delay') {
        a.t -= dt; if (a.t <= 0) { a.done = true; a.fn(); }
      }
    }
    for (let i = anims.length - 1; i >= 0; i--) if (anims[i].done) anims.splice(i, 1);
  }

  function pushWaterUniforms() {
    ships.forEach((s, i) => {
      const A = water.uniforms.uShips.value[i], B = water.uniforms.uShipsB.value[i];
      if (s.state === 'gone') { A.set(0, 0, 0, 0); B.set(0, 0, 0, 0); return; }
      const fade = s.state === 'sinking' ? 1 - THREE.MathUtils.smoothstep(s.sinkT, 2, 9) : 1;
      A.set(s.x, s.z, -s.yaw, s.len * 1.02 * Math.max(fade, 0.01));
      B.set(s.beam * 1.05 * Math.max(fade, 0.01), s.state === 'afloat' ? Math.min(1, (s.vNow ?? s.speed) * 4) : 0.4 * fade, 0, 0);
    });
    water.uniforms.uPegs.value.forEach((v, i) => { const f = missPegs[i]; if (f) v.set(f.x, f.z, 0.42); else v.set(0, 0, 0); });
  }

  const byName = (name) => ships.find((s) => s.name === name);

  // free a ship or debris piece: geometries always; materials only when they own a texture
  // (sticker decals, the carrier's deck paint). Shared plastic materials stay cached.
  function dispose(obj) {
    scene.remove(obj);
    obj.traverse((o) => {
      if (!o.isMesh) return;
      o.geometry?.dispose();
      for (const m of [].concat(o.material)) if (m?.map) { m.map.dispose(); m.dispose(); }
    });
  }
  // remove everything from the board: ships, pegs, debris, sailors, pending animations
  function clear() {
    for (const s of ships) dispose(s.obj);
    for (const f of missPegs) dispose(f.obj);
    for (const p of pieces) dispose(p.obj);
    for (const a of anims) if (a.obj) dispose(a.obj);
    ships.length = missPegs.length = pieces.length = anims.length = 0;
    for (const v of water.uniforms.uShips.value) v.set(0, 0, 0, 0);
    for (const v of water.uniforms.uShipsB.value) v.set(0, 0, 0, 0);
    for (const v of water.uniforms.uPegs.value) v.set(0, 0, 0);
  }
  // remove a ship as if it had already sunk (test hook)
  function scuttle(s) { s.state = 'gone'; dispose(s.obj); }
  // still settling: pegs dropping or a breakup queued
  const busy = () => anims.length > 0;

  return {
    ships, missPegs, hooks, byName, clear, busy, scuttle, breakup,
    spawnDemo, spawnRandom, placeRedPeg, pegHit, spawnMissPeg, pegMiss,
    updateShips, updateAnims, updatePieces, pushWaterUniforms,
  };
}
