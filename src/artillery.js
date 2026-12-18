// The twin deck gun: ballistics, shells in flight, hit/miss detection, aim preview.
// Aim has three dimensions: traverse (yaw), elevation (pitch) and, through elevation, range.
// Physics: plain projectile motion, no drag, so range = v0^2 sin(2θ)/g from the muzzle height.
import * as THREE from 'three';
import { makeShell, makeGun } from './ships.js';
import { waveHeight } from './waves.js';
import { cellOf } from './fleet.js';
import { TRAVERSE_RATE, ELEVATE_RATE } from './input.js';

export const GRAV = 12, V0 = Math.sqrt(38 * GRAV); // ~38 units max range at 45° (just past the far edge of the board)

export function makeArtillery(world, fleet) {
  const { scene, camera, fx, params, num } = world;
  const cam = world.cam;
  const gunState = { elev: num('elev', 0.22), minE: 0.04, maxE: 0.78, recoil: 0, flash: 0, side: 0 };
  const shells = [];
  // game.js sets these: what a hit / a splash means for the round
  const hooks = { onHit: null, onMiss: null };

  const gun = makeGun();
  camera.add(gun);
  scene.add(camera);
  gun.position.set(0, -0.78, -0.35);
  gun.scale.setScalar(0.62);

  const _v = new THREE.Vector3();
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

  // turn and raise the gun from the input signals (rates, or an absolute elevation)
  function steer(sig, dt) {
    cam.yaw += sig.traverse * TRAVERSE_RATE * dt;
    const want = sig.elevateAbs ?? gunState.elev + sig.elevate * ELEVATE_RATE * dt;
    gunState.elev = THREE.MathUtils.clamp(want, gunState.minE, gunState.maxE);
  }

  // fire one shell now (the game decides whether a shell is available)
  function launch() {
    const p = muzzle(), v = launchVector();
    const o = makeShell(); o.scale.setScalar(1.6); o.position.copy(p); scene.add(o);
    shells.push({ obj: o, p, v, tt: 0, alive: true, age: 0 });
    gunState.recoil = 1; gunState.flash = 0.09; world.shake = Math.max(world.shake, 0.5);
    const dir = v.clone().normalize();
    for (let i = 0; i < 14; i++) fx.puff(p.clone().addScaledVector(dir, 0.3 + Math.random() * 1.2), 0.22, 1.6, dir.clone().multiplyScalar(1 + Math.random() * 2.5).add(new THREE.Vector3((Math.random() - .5) * .6, Math.random() * .5, (Math.random() - .5) * .6)));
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
      for (const s of fleet.ships) {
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
    world.shake = Math.max(world.shake, 0.6);
    hooks.onHit?.(s, lx, cellOf(pos.x, pos.z));
  }
  function miss(sh, h) {
    sh.alive = false; scene.remove(sh.obj);
    fx.splash(new THREE.Vector3(sh.p.x, h, sh.p.z), 0.9);
    hooks.onMiss?.(cellOf(sh.p.x, sh.p.z));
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
  const aim = { show: !params.has('noaim'), cell: null };
  const dm = new THREE.Object3D();
  function updateAim(t) {
    const vis = aim.show && world.ov < 0.5;
    aimDots.visible = aimRing.visible = vis;
    const m = muzzle(), v = launchVector(), L = predictLanding(m, v);
    aim.cell = cellOf(L.x, L.z);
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
    gun.visible = world.ov < 0.5;
  }

  // shells still in the air
  const inFlight = () => shells.reduce((n, sh) => n + sh.alive, 0);
  function clear() {
    for (const sh of shells) if (sh.alive) scene.remove(sh.obj);
    shells.length = 0;
  }
  // the gun's rest pose at the start of a round
  const pose0 = { yaw: cam.yaw, elev: gunState.elev };
  function resetPose() {
    cam.yaw = pose0.yaw; gunState.elev = pose0.elev;
    gunState.recoil = 0; gunState.flash = 0;
  }

  return { gunState, shells, hooks, aim, aimAt, steer, launch, inFlight, clear, resetPose, updateShells, updateAim, updateGun };
}
