import * as THREE from 'three';
import { makeSky, skyUniforms } from './sky.js';
import { makeWater, BOARD, BOARD_SIZE } from './water.js';
import { makeBattleship, makeCruiser, makeDestroyer, makeCarrier, makeFloatingPeg, makePeg, makeSailor, makeShell, makeGun } from './ships.js';
import { waveHeight } from './waves.js';
import { makePost } from './post.js';
import { makeFx } from './fx.js';

const params = new URLSearchParams(location.search);
const STILL = params.has('still');
const num = (k, d) => (params.has(k) ? +params.get(k) : d);
if (params.has('nohud')) document.body.classList.add('nohud');

// ---------- renderer ----------
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: STILL });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.toneMappingExposure = num('exp', 0.85);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
document.getElementById('app').appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(56, innerWidth / innerHeight, 0.05, 3000);

// ---------- sky, light, haze ----------
const sunDir = new THREE.Vector3(0.85, 0.58, -0.22).normalize();
const skyU = skyUniforms(sunDir);
scene.add(makeSky(skyU));
{
  const envScene = new THREE.Scene();
  envScene.add(makeSky(skyU, false));
  scene.environment = new THREE.PMREMGenerator(renderer).fromScene(envScene, 0.02).texture;
  scene.environmentIntensity = 0.5;
}
// Aerial perspective is the main "this is huge" cue: distant ships fade into the sky.
const FOG_D = num('fog', 0.012);
scene.fog = new THREE.FogExp2(skyU.uHaze.value.clone(), FOG_D);

const sun = new THREE.DirectionalLight('#fff0d6', 3.4);
sun.position.copy(sunDir).multiplyScalar(80);
sun.castShadow = true;
sun.shadow.mapSize.set(4096, 4096);
Object.assign(sun.shadow.camera, { left: -34, right: 34, top: 34, bottom: -34, far: 220 });
sun.shadow.camera.updateProjectionMatrix();
sun.shadow.bias = -0.0002; sun.shadow.normalBias = 0.005;
scene.add(sun);
scene.add(new THREE.HemisphereLight('#cfe6ff', '#2a6f7f', 0.35));

const water = makeWater(skyU);
water.uniforms.uFog.value = scene.fog.color;
scene.add(water.mesh);

const fx = makeFx(scene);

// ---------- board helpers ----------
const HALF = BOARD_SIZE / 2, CELL = BOARD.cell, LETTERS = 'ABCDEFGHIJ';
const cellOf = (x, z) => {
  const i = Math.floor((x + HALF) / CELL), j = Math.floor((z + HALF) / CELL);
  return i < 0 || i > 9 || j < 0 || j > 9 ? null : { i, j, name: LETTERS[j] + (i + 1), x: (i + 0.5) * CELL - HALF, z: (j + 0.5) * CELL - HALF };
};

// ---------- fleet ----------
const ships = [];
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
const battleship = addShip(makeBattleship(), 'battleship', 0, 4.5, 0, 0.22);
const cruiser = addShip(makeCruiser(), 'cruiser', 7.5, -4.5, Math.PI, 0.3);
addShip(makeCarrier(), 'aircraft carrier', -4.5, -13.5, 0, 0.14);
const destroyer = addShip(makeDestroyer(), 'destroyer', -10.5, -3, Math.PI / 2, 0.32);

const anims = [];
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
{
  const pre = num('prehit', -1);
  if (pre >= 0) for (let k = 0; k < Math.min(pre, battleship.holes.length); k++) placeRedPeg(battleship, k, false);
  else placeRedPeg(battleship, 2, false);
  placeRedPeg(destroyer, 1, false);
}

// misses: white pegs floating on cell centres
const missPegs = [];
function addMissPeg(obj, x, z) {
  obj.position.set(x, 0, z);
  if (!obj.parent) scene.add(obj);
  missPegs.push({ obj, x, z, yaw: Math.random() * 6, y: 0, pitch: 0, roll: 0 });
}
for (const [i, j] of [[2, 8], [8, 2], [1, 6], [6, 1], [3, 0], [9, 5], [5, 9]]) {
  addMissPeg(makeFloatingPeg(), (i + 0.5) * CELL - HALF, (j + 0.5) * CELL - HALF);
}

function ride(f, len, beam, t, pk, rk) {
  const c = Math.cos(f.yaw), s = Math.sin(f.yaw);
  const fx_ = c * len, fz = -s * len, sx = s * beam, sz = c * beam;
  const hB = waveHeight(f.x + fx_, f.z + fz, t), hS = waveHeight(f.x - fx_, f.z - fz, t);
  const hP = waveHeight(f.x + sx, f.z + sz, t), hQ = waveHeight(f.x - sx, f.z - sz, t);
  return [(hB + hS + hP + hQ) / 4, Math.atan2(hB - hS, 2 * len) * pk, Math.atan2(hP - hQ, 2 * beam) * rk];
}

function updateShips(t, dt) {
  const k = STILL ? 1 : 1 - Math.exp(-dt * 2.5); // big ships: heavy, slow response
  for (const s of ships) {
    if (s.state === 'gone') continue;
    if (s.state === 'afloat') s.d += s.speed * dt;
    const dd = ((s.d + 45) % 90 + 90) % 90 - 45;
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
  const kp = STILL ? 1 : 1 - Math.exp(-dt * 4);
  for (const f of missPegs) {
    const [y, p, r] = ride(f, 0.4, 0.4, t, 0.8, 0.8);
    f.y += (y - f.y) * kp; f.pitch += (p - f.pitch) * kp; f.roll += (r - f.roll) * kp;
    f.obj.position.set(f.x, f.y, f.z);
    f.obj.rotation.set(0, 0, 0);
    f.obj.rotateY(f.yaw); f.obj.rotateZ(f.pitch); f.obj.rotateX(-f.roll);
  }
}

// ---------- sinking: the ship pops apart like a toy ----------
const pieces = [];
const rnd = (a, b) => a + Math.random() * (b - a);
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
  callout(`You sunk the ${s.name}!`, 'sunk');
  shake = 1;
}

const arms = new WeakMap();
function updatePieces(t, dt) {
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

// ---------- artillery ----------
// Aim has three dimensions: traverse (yaw), elevation (pitch) and, through elevation, range.
// Physics: plain projectile motion, no drag, so range = v0^2 sin(2θ)/g from the muzzle height.
const GRAV = 12, V0 = Math.sqrt(38 * GRAV); // ~38 units max range at 45° (just past the far edge of the board)
const gunState = { elev: num('elev', 0.22), minE: 0.04, maxE: 0.78, recoil: 0, flash: 0, side: 0 };
const shells = [];
const shellsLoaded = [true, true, true];
let shake = 0;
const gun = makeGun();
camera.add(gun);
scene.add(camera);
gun.position.set(0, -0.78, -0.35);
gun.scale.setScalar(0.62);

const _v = new THREE.Vector3(), _q = new THREE.Quaternion();
function muzzle(out = new THREE.Vector3()) {
  gun.updateMatrixWorld(true);
  const tips = gun.userData.tips;
  return out.copy(tips[0].getWorldPosition(_v)).add(tips[1].getWorldPosition(new THREE.Vector3())).multiplyScalar(0.5);
}
function launchVector(out = new THREE.Vector3()) {
  const c = Math.cos(gunState.elev);
  return out.set(-Math.sin(cam.yaw) * c, Math.sin(gunState.elev), -Math.cos(cam.yaw) * c).multiplyScalar(V0);
}
// where a shell fired now would land (flat water at y=0), for the aim preview
function predictLanding(p0, v) {
  const a = 0.5 * GRAV, b = v.y, c = p0.y;
  const tl = (b + Math.sqrt(b * b + 4 * a * c)) / (2 * a);
  return { t: tl, x: p0.x + v.x * tl, z: p0.z + v.z * tl };
}
// solve yaw + elevation that lands on (x, z); handy for tests and a future attract-mode AI
function aimAt(x, z) {
  const m = muzzle();
  cam.yaw = Math.atan2(-(x - cam.x), -(z - cam.z));
  const D = Math.hypot(x - m.x, z - m.z);
  let lo = gunState.minE, hi = Math.PI / 4;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    gunState.elev = mid;
    const v = launchVector(); const L = predictLanding(m, v);
    if (Math.hypot(L.x - m.x, L.z - m.z) < D) lo = mid; else hi = mid;
  }
  gunState.elev = (lo + hi) / 2;
}

function fire() {
  if (ov > 0.3) return;
  const k = shellsLoaded.indexOf(true);
  if (k < 0) { tubeEls.forEach((e) => e.classList.add('empty-flash')); setTimeout(() => tubeEls.forEach((e) => e.classList.remove('empty-flash')), 400); return; }
  shellsLoaded[k] = false; renderTubes();
  const p = muzzle(), v = launchVector();
  const o = makeShell(); o.scale.setScalar(1.6); o.position.copy(p); scene.add(o);
  shells.push({ obj: o, p, v, tt: 0, alive: true, age: 0 });
  gunState.recoil = 1; gunState.flash = 0.09; shake = Math.max(shake, 0.5);
  const dir = v.clone().normalize();
  for (let i = 0; i < 14; i++) fx.puff(p.clone().addScaledVector(dir, 0.3 + Math.random() * 1.2), 0.22, 1.6, dir.clone().multiplyScalar(1 + Math.random() * 2.5).add(new THREE.Vector3((Math.random() - .5) * .6, Math.random() * .5, (Math.random() - .5) * .6)));
}
function load() {
  const k = shellsLoaded.indexOf(false);
  if (k < 0) return;
  shellsLoaded[k] = true; renderTubes(k);
}

function updateShells(t, dt) {
  for (const sh of shells) {
    if (!sh.alive) continue;
    sh.age += dt;
    sh.v.y -= GRAV * dt;
    sh.p.addScaledVector(sh.v, dt);
    sh.obj.position.copy(sh.p);
    sh.obj.lookAt(_v.copy(sh.p).add(sh.v));
    sh.tt += dt;
    while (sh.tt > 0.03) { sh.tt -= 0.03; fx.puff(sh.p.clone(), 0.09, 0.9, new THREE.Vector3(0, 0.15, 0)); }
    // did it strike a ship? (footprint test while low enough to touch the hull or superstructure)
    for (const s of ships) {
      if (s.state !== 'afloat' || sh.p.y > s.y + 2.2) continue;
      const ddx = sh.p.x - s.x, ddz = sh.p.z - s.z, c = Math.cos(s.yaw), sn = Math.sin(s.yaw);
      const lx = ddx * c - ddz * sn, lz = ddx * sn + ddz * c;
      if (Math.abs(lx) < s.len * 0.95 && Math.abs(lz) < s.beam * 1.05) { hit(s, lx, sh); break; }
    }
    if (!sh.alive) continue;
    const h = waveHeight(sh.p.x, sh.p.z, t);
    if (sh.p.y <= h) miss(sh, h);
    else if (sh.age > 8) { sh.alive = false; scene.remove(sh.obj); }
  }
}
function hit(s, lx, sh) {
  sh.alive = false; scene.remove(sh.obj);
  const pos = sh.p.clone();
  fx.chips(pos, ['#98a6b6', '#5f7189', '#e0312b'], 26);
  for (let i = 0; i < 18; i++) fx.puff(pos.clone().add(new THREE.Vector3((Math.random() - .5) * .8, Math.random() * .5, (Math.random() - .5) * .8)), 0.35, 2.2);
  fx.splash(new THREE.Vector3(pos.x, s.y, pos.z), 0.45);
  shake = Math.max(shake, 0.6);
  let best = -1, bd = 1e9;
  s.holes.forEach((ho, k) => { if (!s.filled[k]) { const d = Math.abs(ho.position.x - lx); if (d < bd) { bd = d; best = k; } } });
  const cell = cellOf(pos.x, pos.z);
  callout(`Hit!${cell ? ' ' + cell.name : ''}`, 'hit');
  if (best >= 0) placeRedPeg(s, best, true);
}
function miss(sh, h) {
  sh.alive = false; scene.remove(sh.obj);
  fx.splash(new THREE.Vector3(sh.p.x, h, sh.p.z), 0.9);
  const cell = cellOf(sh.p.x, sh.p.z);
  if (!cell) { callout('Miss — off the board', 'miss'); return; }
  const o = makeFloatingPeg(); scene.add(o);
  anims.push({ kind: 'missdrop', obj: o, x: cell.x, z: cell.z, y: 10, v: 0, delay: 0.5 });
  callout(`Miss ${cell.name}`, 'miss');
}

// aim preview: dotted arc + a ring where the shell will land
const AIM_N = 36;
const aimDots = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 10, 8), new THREE.MeshBasicMaterial({ color: '#ffcf3f', fog: false, transparent: true, opacity: 0.9 }), AIM_N);
aimDots.frustumCulled = false; scene.add(aimDots);
// landing marker: a flat ring plus a short glowing post, so it still reads at a grazing angle
const aimRing = new THREE.Group();
{
  const m = new THREE.MeshBasicMaterial({ color: '#ffcf3f', fog: false });
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.75, 0.08, 10, 48), m); ring.rotation.x = Math.PI / 2; aimRing.add(ring);
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 2.2, 10), new THREE.MeshBasicMaterial({ color: '#ffcf3f', fog: false, transparent: true, opacity: 0.55 }));
  post.position.y = 1.1; aimRing.add(post);
  const cap = new THREE.Mesh(new THREE.SphereGeometry(0.16, 16, 12), m); cap.position.y = 2.25; aimRing.add(cap);
}
scene.add(aimRing);
let showAim = !params.has('noaim');
let aimCell = null;
const dm = new THREE.Object3D();
function updateAim(t) {
  const vis = showAim && ov < 0.5;
  aimDots.visible = aimRing.visible = vis;
  const m = muzzle(), v = launchVector(), L = predictLanding(m, v);
  aimCell = cellOf(L.x, L.z);
  if (!vis) return;
  for (let i = 0; i < AIM_N; i++) {
    const tt = ((i + ((t * 1.5) % 1)) / AIM_N) * L.t;
    dm.position.set(m.x + v.x * tt, m.y + v.y * tt - 0.5 * GRAV * tt * tt, m.z + v.z * tt);
    const d = dm.position.distanceTo(camera.position);
    dm.scale.setScalar((0.006 * d + 0.02) * (i / AIM_N < 0.06 ? 0 : 1));
    dm.updateMatrix(); aimDots.setMatrixAt(i, dm.matrix);
  }
  aimDots.instanceMatrix.needsUpdate = true;
  const h = waveHeight(L.x, L.z, t);
  aimRing.position.set(L.x, h + 0.05, L.z);
  const pulse = 1 + Math.sin(t * 6) * 0.08;
  const dist = Math.hypot(L.x - camera.position.x, L.z - camera.position.z);
  aimRing.scale.set(pulse * (0.7 + dist * 0.02), 0.6 + dist * 0.025, pulse * (0.7 + dist * 0.02));
}
function updateGun(dt) {
  gunState.recoil *= Math.exp(-dt * 7);
  gunState.flash -= dt;
  const pv = gun.userData.pivot;
  // barrels show the elevation relative to where the camera looks
  pv.rotation.x = gunState.elev - cam.pitch;
  for (const sl of gun.userData.sleeves) sl.position.z = gunState.recoil * 0.45;
  gun.userData.flashes.forEach((f) => { f.visible = gunState.flash > 0; f.scale.setScalar(1 + Math.random() * 0.6); });
  gun.visible = ov < 0.5;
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
    B.set(s.beam * 1.05 * Math.max(fade, 0.01), s.state === 'afloat' ? Math.min(1, s.speed * 4) : 0.4 * fade, 0, 0);
  });
  water.uniforms.uPegs.value.forEach((v, i) => { const f = missPegs[i]; if (f) v.set(f.x, f.z, 0.42); else v.set(0, 0, 0); });
}

// ---------- camera: periscope <-> overhead debrief ----------
const cam = { x: num('cx', 2.5), z: num('cz', 21), yaw: num('yaw', 0.05), pitch: num('pitch', 0.04), eye: num('eye', 0.85) };
let ov = params.get('view') === 'top' ? 1 : 0, ovTarget = ov;
const keys = {};
addEventListener('keydown', (e) => {
  if (e.repeat) return;
  keys[e.code] = true;
  if (e.code === 'Space') { e.preventDefault(); fire(); }
  if (e.code === 'KeyL' || e.code === 'Digit1' || e.code === 'Digit2' || e.code === 'Digit3') load();
  if (e.code === 'KeyV' || e.code === 'Tab') { e.preventDefault(); ovTarget = ovTarget ? 0 : 1; }
  if (e.code === 'KeyG') showAim = !showAim;
  if (e.code === 'KeyH') document.body.classList.toggle('nohud');
  if (e.code === 'KeyR') location.reload();
});
addEventListener('keyup', (e) => { keys[e.code] = false; });
let dragging = false, moved = 0, lastX = 0, lastY = 0;
const cv = renderer.domElement;
cv.addEventListener('pointerdown', (e) => { dragging = true; moved = 0; lastX = e.clientX; lastY = e.clientY; cv.setPointerCapture(e.pointerId); });
cv.addEventListener('pointerup', () => { dragging = false; if (moved < 5) fire(); });
cv.addEventListener('pointermove', (e) => {
  if (!dragging) return;
  moved += Math.abs(e.clientX - lastX) + Math.abs(e.clientY - lastY);
  cam.yaw -= (e.clientX - lastX) * 0.003;
  gunState.elev = THREE.MathUtils.clamp(gunState.elev - (e.clientY - lastY) * 0.002, gunState.minE, gunState.maxE);
  lastX = e.clientX; lastY = e.clientY;
});

const qPeri = new THREE.Quaternion(), qTop = new THREE.Quaternion();
const pPeri = new THREE.Vector3(), pTop = new THREE.Vector3(0, 46, 21);
qTop.setFromRotationMatrix(new THREE.Matrix4().lookAt(pTop, new THREE.Vector3(0, 0, -1.5), new THREE.Vector3(0, 1, 0)));
const eul = new THREE.Euler(0, 0, 0, 'YXZ');
function updateCamera(t, dt) {
  const turn = (keys.KeyA || keys.ArrowLeft ? 1 : 0) - (keys.KeyD || keys.ArrowRight ? 1 : 0);
  const elev = (keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0);
  if (ov < 0.5) {
    cam.yaw += turn * dt * 0.5;
    gunState.elev = THREE.MathUtils.clamp(gunState.elev + elev * dt * 0.3, gunState.minE, gunState.maxE);
  }
  ov += (ovTarget - ov) * (STILL ? 1 : 1 - Math.exp(-dt * 1.6));
  shake *= Math.exp(-dt * 5);
  const h = waveHeight(cam.x, cam.z, t);
  const hr = waveHeight(cam.x + 0.5, cam.z, t) - waveHeight(cam.x - 0.5, cam.z, t);
  const sh = shake * 0.02;
  pPeri.set(cam.x, cam.eye + h * 0.85 + Math.sin(t * 40) * sh, cam.z);
  eul.set(cam.pitch + Math.sin(t * 0.6) * 0.004 + Math.sin(t * 33) * sh, cam.yaw + Math.sin(t * 29) * sh, hr * 0.35);
  qPeri.setFromEuler(eul);
  const e = ov * ov * (3 - 2 * ov);
  camera.position.lerpVectors(pPeri, pTop, e);
  camera.position.y += Math.sin(e * Math.PI) * 6;
  camera.quaternion.slerpQuaternions(qPeri, qTop, e);
  const fov = THREE.MathUtils.lerp(56, 36, e);
  if (Math.abs(camera.fov - fov) > 0.01) { camera.fov = fov; camera.updateProjectionMatrix(); }
  scene.fog.density = THREE.MathUtils.lerp(FOG_D, 0.004, e);
  water.uniforms.uFogDensity.value = scene.fog.density;
  post.setTiltAmount(e * 1.0, 0.2);
  post.setFocus(0.5);
  document.body.classList.toggle('overview', ov > 0.5);
}

// ---------- post ----------
const post = makePost(renderer, scene, camera);
function resize() {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  post.resize(innerWidth, innerHeight, renderer.getPixelRatio());
}
addEventListener('resize', resize);
resize();

// ---------- HUD ----------
const tape = document.getElementById('tape');
tape.innerHTML = Array.from({ length: 217 }, (_, n) => {
  const d = -360 + n * 5, major = d % 30 === 0, lbl = ((d % 360) + 360) % 360;
  return `<div class="tick ${major ? 'major' : ''}" style="left:${(d + 360) * 6}px">${major ? `<span>${String(lbl).padStart(3, '0')}</span>` : ''}</div>`;
}).join('');
const tubeEls = [...document.querySelectorAll('.tube')];
function renderTubes(justLoaded = -1) {
  tubeEls.forEach((el, i) => {
    el.classList.toggle('loaded', shellsLoaded[i]);
    if (i === justLoaded) { el.classList.remove('clunk'); void el.offsetWidth; el.classList.add('clunk'); }
  });
}
renderTubes();
const calloutEl = document.getElementById('callout');
function callout(text, kind) {
  calloutEl.textContent = text;
  calloutEl.className = '';
  void calloutEl.offsetWidth;
  calloutEl.className = 'show ' + kind;
}
function updateHud() {
  document.getElementById('elev').textContent = Math.round(gunState.elev * 180 / Math.PI) + '°';
  document.getElementById('elevbar').style.height = (100 * (gunState.elev - gunState.minE) / (gunState.maxE - gunState.minE)).toFixed(1) + '%';
  document.getElementById('target').textContent = aimCell ? aimCell.name : '—';
  const bearing = ((-cam.yaw * 180) / Math.PI + 3600) % 360;
  tape.style.transform = `translateX(${-(bearing + 360) * 6}px)`;
  document.getElementById('brg').textContent = String(Math.round(bearing) % 360).padStart(3, '0') + '°';
}

// ---------- loop ----------
const fireQ = (params.get('fire') || '').split(',').filter(Boolean).map(Number).sort((a, b) => a - b);
const aimQ = params.has('aim') ? params.get('aim').split(',').map(Number) : null;
function step(t, dt) {
  if (aimQ) { const s = ships.find((x) => x.name === 'battleship'); aimAt(aimQ[0] === 999 ? s.x + 0.8 : aimQ[0], aimQ[0] === 999 ? s.z : aimQ[1]); }
  while (fireQ.length && fireQ[0] <= t) { fireQ.shift(); fire(); }
  water.uniforms.uTime.value = t;
  updateCamera(t, dt);
  updateGun(dt);
  updateShips(t, dt);
  updateShells(t, dt);
  updateAnims(t, dt);
  updatePieces(t, dt);
  fx.update(dt, t);
  pushWaterUniforms();
  updateAim(t);
}
function draw(t) {
  updateHud();
  post.tick(t);
  post.composer.render();
}
const t0 = num('t', 0);
if (STILL) {
  const dt = 1 / 30;
  for (let t = 0; t < t0; t += dt) step(t, dt);
  if (t0 === 0) step(0, dt);
  draw(t0);
  window.__ready = true;
} else {
  let last = performance.now() / 1000, t = t0;
  renderer.setAnimationLoop(() => {
    const now = performance.now() / 1000;
    const dt = Math.min(now - last, 0.05); last = now; t += dt;
    step(t, dt);
    draw(t);
  });
}
