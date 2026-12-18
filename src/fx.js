import * as THREE from 'three';
import { waveHeight } from './waves.js';

// Pooled particles drawn as instanced meshes.
//  spray: white water droplets thrown up by a hit or a splash (gravity, die on the water)
//  foam:  white blobs riding the surface (torpedo trail, splash rings), shrink over time
//  chips: bits of coloured plastic thrown off a hit (gravity, spin, then float)
export function makeFx(scene) {
  const MAX = 900;
  const dummy = new THREE.Object3D();

  const waterMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.35, emissive: '#d8eef5', emissiveIntensity: 0.35 });
  const water = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), waterMat, MAX);
  water.frustumCulled = false;
  scene.add(water);

  const chipMat = new THREE.MeshPhysicalMaterial({ roughness: 0.35, clearcoat: 0.8 });
  const chipsMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.35, 0.7), chipMat, 300);
  chipsMesh.frustumCulled = false;
  chipsMesh.castShadow = true;
  scene.add(chipsMesh);
  const white = new THREE.Color('#ffffff');
  for (let i = 0; i < 300; i++) chipsMesh.setColorAt(i, white);

  // stylised splash crown: a flared white cup that shoots up and collapses
  const crownGeo = new THREE.LatheGeometry([[0.0, 0], [0.55, 0], [0.62, 0.25], [0.72, 0.6], [0.95, 0.95], [1.1, 1.05], [0.9, 1.0], [0.62, 0.62], [0.5, 0.25], [0.0, 0.2]].map(([x, y]) => new THREE.Vector2(x, y)), 28);
  const crownMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.25, emissive: '#d8eef5', emissiveIntensity: 0.3, transparent: true, opacity: 0.9, side: THREE.DoubleSide });
  const crowns = Array.from({ length: 10 }, () => { const m = new THREE.Mesh(crownGeo, crownMat.clone()); m.visible = false; scene.add(m); return { m, t: 0, on: false, size: 1 }; });
  let cri = 0;

  const P = []; // water particles
  const C = []; // chips
  for (let i = 0; i < MAX; i++) P.push({ on: false, p: new THREE.Vector3(), v: new THREE.Vector3(), life: 0, max: 1, size: 0, kind: 0 });
  for (let i = 0; i < 300; i++) C.push({ on: false, p: new THREE.Vector3(), v: new THREE.Vector3(), r: new THREE.Euler(), w: new THREE.Vector3(), life: 0, size: 0, floating: false });
  let pi = 0, ci = 0;

  function spawn(kind, p, v, size, life) {
    const o = P[pi]; pi = (pi + 1) % MAX;
    o.on = true; o.kind = kind; o.p.copy(p); o.v.copy(v); o.size = size; o.life = 0; o.max = life;
  }
  const SPRAY = 0, FOAM = 1, PUFF = 2;

  return {
    // big white column + ring of foam
    splash(pos, power = 1) {
      const c = crowns[cri]; cri = (cri + 1) % crowns.length;
      c.on = true; c.t = 0; c.size = 0.5 + power * 0.9; c.m.position.copy(pos); c.m.visible = true;
      for (let i = 0; i < 90 * power; i++) {
        const a = Math.random() * Math.PI * 2, r = 0.4 + Math.random() * 0.6;
        const up = 3 + Math.random() * 5 * Math.sqrt(power);
        spawn(SPRAY, pos, new THREE.Vector3(Math.cos(a) * r * 1.6 * power, up, Math.sin(a) * r * 1.6 * power), 0.035 + Math.random() * 0.07 * Math.sqrt(power), 2.5);
      }
      for (let i = 0; i < 16 * power; i++) {
        const a = Math.random() * Math.PI * 2, r = 0.3 + Math.random() * 0.8 * power;
        spawn(FOAM, new THREE.Vector3(pos.x + Math.cos(a) * r, 0, pos.z + Math.sin(a) * r), new THREE.Vector3(Math.cos(a) * 0.4, 0, Math.sin(a) * 0.4), 0.1 + Math.random() * 0.14, 2.5 + Math.random() * 1.5);
      }
    },
    // soft smoke puff: drifts up, swells, shrinks away
    puff(pos, size = 0.18, life = 1.4, vel = null) {
      spawn(PUFF, pos, vel || new THREE.Vector3((Math.random() - 0.5) * 0.3, 0.25 + Math.random() * 0.3, (Math.random() - 0.5) * 0.3), size * (0.7 + Math.random() * 0.6), life * (0.8 + Math.random() * 0.4));
    },
    trail(pos) {
      spawn(FOAM, new THREE.Vector3(pos.x + (Math.random() - 0.5) * 0.18, 0, pos.z + (Math.random() - 0.5) * 0.18), new THREE.Vector3(), 0.06 + Math.random() * 0.06, 2.6 + Math.random());
    },
    chips(pos, colors, n = 24, power = 1) {
      for (let i = 0; i < n; i++) {
        const o = C[ci]; chipsMesh.setColorAt(ci, new THREE.Color(colors[i % colors.length])); ci = (ci + 1) % C.length;
        const a = Math.random() * Math.PI * 2;
        o.on = true; o.floating = false; o.life = 0; o.size = (0.07 + Math.random() * 0.1) * power;
        o.p.copy(pos);
        o.v.set(Math.cos(a) * (1 + Math.random() * 3), 3 + Math.random() * 5, Math.sin(a) * (1 + Math.random() * 3)).multiplyScalar(power);
        o.w.set(Math.random() * 10 - 5, Math.random() * 10 - 5, Math.random() * 10 - 5);
      }
      chipsMesh.instanceColor.needsUpdate = true;
    },
    // kill every live particle (used under the wipe between rounds)
    clear() {
      for (const o of P) o.on = false;
      for (const o of C) o.on = false;
      for (const c of crowns) { c.on = false; c.m.visible = false; }
    },
    update(dt, t) {
      for (const c of crowns) {
        if (!c.on) continue;
        c.t += dt;
        const k = c.t / 1.1;
        if (k >= 1) { c.on = false; c.m.visible = false; continue; }
        const up = Math.sin(Math.min(1, k * 1.6) * Math.PI * 0.5) * (1 - THREE.MathUtils.smoothstep(k, 0.45, 1));
        c.m.scale.set(c.size * (0.6 + k * 0.9), c.size * 2.2 * up + 0.01, c.size * (0.6 + k * 0.9));
        c.m.position.y = waveHeight(c.m.position.x, c.m.position.z, t) - 0.05;
        c.m.material.opacity = 0.92 * (1 - THREE.MathUtils.smoothstep(k, 0.55, 1));
      }
      for (let i = 0; i < MAX; i++) {
        const o = P[i];
        if (!o.on) { dummy.position.set(0, -50, 0); dummy.scale.setScalar(0); dummy.updateMatrix(); water.setMatrixAt(i, dummy.matrix); continue; }
        o.life += dt;
        const k = o.life / o.max;
        if (k >= 1) { o.on = false; continue; }
        let s = o.size;
        if (o.kind === SPRAY) {
          o.v.y -= 9 * dt;
          o.p.addScaledVector(o.v, dt);
          const h = waveHeight(o.p.x, o.p.z, t);
          if (o.p.y < h && o.v.y < 0) {
            o.kind = FOAM; o.life = 0; o.max = 1.5 + Math.random(); o.v.set(0, 0, 0); o.size *= 1.4;
          }
          dummy.scale.setScalar(s);
        } else if (o.kind === PUFF) {
          o.v.multiplyScalar(Math.exp(-dt * 1.2));
          o.p.addScaledVector(o.v, dt);
          s *= (0.5 + Math.min(1, o.life * 5) * 0.5) * (1 + k * 1.4) * (1 - k * k);
          dummy.scale.setScalar(s);
        } else {
          o.v.multiplyScalar(Math.exp(-dt * 1.5));
          o.p.addScaledVector(o.v, dt);
          o.p.y = waveHeight(o.p.x, o.p.z, t) + 0.01;
          s *= Math.min(1, (1 - k) * 2.5) * (0.6 + Math.min(1, o.life * 4) * 0.4) * (1 + k * 1.2);
          dummy.scale.set(s * 1.5, s * 0.3, s * 1.5);
        }
        dummy.position.copy(o.p);
        dummy.rotation.set(0, 0, 0);
        dummy.updateMatrix();
        water.setMatrixAt(i, dummy.matrix);
      }
      water.instanceMatrix.needsUpdate = true;

      for (let i = 0; i < C.length; i++) {
        const o = C[i];
        if (!o.on) { dummy.position.set(0, -50, 0); dummy.scale.setScalar(0); dummy.updateMatrix(); chipsMesh.setMatrixAt(i, dummy.matrix); continue; }
        o.life += dt;
        if (o.life > 16) { o.on = false; continue; }
        const h = waveHeight(o.p.x, o.p.z, t);
        if (!o.floating) {
          o.v.y -= 8 * dt;
          o.p.addScaledVector(o.v, dt);
          o.r.x += o.w.x * dt; o.r.y += o.w.y * dt; o.r.z += o.w.z * dt;
          if (o.p.y < h && o.v.y < 0) { o.floating = true; o.v.multiplyScalar(0.15); o.v.y = 0; }
        } else {
          o.v.multiplyScalar(Math.exp(-dt));
          o.p.addScaledVector(o.v, dt);
          const sink = Math.max(0, o.life - 11) * 0.08;
          o.p.y = h + 0.02 - sink;
          o.r.x *= Math.exp(-dt * 2); o.r.z *= Math.exp(-dt * 2);
        }
        dummy.position.copy(o.p);
        dummy.rotation.copy(o.r);
        dummy.scale.setScalar(o.size);
        dummy.updateMatrix();
        chipsMesh.setMatrixAt(i, dummy.matrix);
      }
      chipsMesh.instanceMatrix.needsUpdate = true;
    },
  };
}
