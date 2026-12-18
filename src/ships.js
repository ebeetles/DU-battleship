import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

// ---------- plastic ----------
// The toy read: clearcoat gloss, slightly saturated flat colours, soft bevels, no grime.
const matCache = new Map();
export function plastic(color, opts = {}) {
  const key = color + JSON.stringify(opts);
  if (matCache.has(key)) return matCache.get(key);
  const m = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(color),
    roughness: opts.roughness ?? 0.42,
    metalness: 0,
    clearcoat: opts.clearcoat ?? 0.65,
    clearcoatRoughness: opts.clearcoatRoughness ?? 0.22,
    sheen: 0.15,
    sheenColor: new THREE.Color('#ffffff'),
    envMapIntensity: opts.env ?? 0.9,
    vertexColors: !!opts.vertexColors,
  });
  matCache.set(key, m);
  return m;
}

function shadowAll(obj) {
  obj.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return obj;
}
const lathe = (pts, segs = 40) => new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), segs);
const rbox = (w, h, d, r = 0.1, s = 3) => new RoundedBoxGeometry(w, h, d, s, r);
const hull = (o) => { o.userData.hullPart = true; return o; };

// ---------- hull ----------
function hullGeometry(L, W, H, draft, bowLen, sheerAmt) {
  const hw = W / 2;
  const s = new THREE.Shape();
  s.moveTo(-L / 2 + 0.7, -hw);
  s.lineTo(L / 2 - bowLen, -hw);
  s.bezierCurveTo(L / 2 - bowLen * 0.55, -hw, L / 2 - bowLen * 0.2, -hw * 0.3, L / 2, 0);
  s.bezierCurveTo(L / 2 - bowLen * 0.2, hw * 0.3, L / 2 - bowLen * 0.55, hw, L / 2 - bowLen, hw);
  s.lineTo(-L / 2 + 0.7, hw);
  s.bezierCurveTo(-L / 2 + 0.15, hw, -L / 2, hw * 0.7, -L / 2, hw * 0.3);
  s.lineTo(-L / 2, -hw * 0.3);
  s.bezierCurveTo(-L / 2, -hw * 0.7, -L / 2 + 0.15, -hw, -L / 2 + 0.7, -hw);

  const bevel = Math.min(0.14, W * 0.07);
  const g = new THREE.ExtrudeGeometry(s, {
    depth: H, steps: 10, curveSegments: 36,
    bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel * 0.85, bevelSegments: 5,
  });
  g.rotateX(-Math.PI / 2);
  g.translate(0, -draft, 0);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    if (y < 0) {
      const t = THREE.MathUtils.smoothstep(y, -draft - bevel, 0.0);
      p.setZ(i, z * THREE.MathUtils.lerp(0.62, 1.0, t));
    }
    // raked stem: the bow leans forward as it rises (a flat vertical bow reads as a brick)
    const bt = THREE.MathUtils.smoothstep(x, L / 2 - bowLen, L / 2);
    const rise = (y + draft) / (H + bevel);
    p.setX(i, x + bt * rise * bowLen * 0.32);
    // slight rake at the stern too
    const st = THREE.MathUtils.smoothstep(-x, L / 2 - 1.2, L / 2);
    p.setX(i, p.getX(i) - st * rise * 0.25);
    if (y > H - draft - bevel * 1.5) {
      const bowT = THREE.MathUtils.smoothstep(x, L * 0.15, L / 2);
      p.setY(i, y + bowT * bowT * sheerAmt);
    }
  }
  g.computeVertexNormals();
  g.userData = { shape: s, bevel };
  return g;
}

function hullMaterial(top, deck, H, draft) {
  const m = plastic(top).clone();
  const deckCol = new THREE.Color(deck);
  const red = new THREE.Color('#b8322a');
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uDeck = { value: deckCol };
    sh.uniforms.uRed = { value: red };
    sh.uniforms.uDeckY = { value: H - draft - 0.02 };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vLocalP; varying vec3 vLocalN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLocalP = position; vLocalN = normal;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vLocalP; varying vec3 vLocalN; uniform vec3 uDeck; uniform vec3 uRed; uniform float uDeckY;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        float y = vLocalP.y;
        if (y < 0.02) diffuseColor.rgb = uRed;
        else if (y < 0.09) diffuseColor.rgb = vec3(0.035);
        if (vLocalN.y > 0.8 && y > uDeckY) {
          float plank = smoothstep(0.42, 0.5, abs(fract(vLocalP.z*6.0)-0.5));
          diffuseColor.rgb = uDeck * (1.0 - plank*0.12);
        }`);
  };
  return m;
}

// Mold seam: a thin raised line following the hull outline (a toy giveaway).
function moldSeam(hg, y, mat, r = 0.022) {
  const { shape, bevel } = hg.userData;
  const pts = shape.getSpacedPoints(160);
  const out = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[(i - 1 + pts.length - 1) % (pts.length - 1)], b = pts[i + 1];
    const t = new THREE.Vector2(b.x - a.x, b.y - a.y).normalize();
    const n = new THREE.Vector2(t.y, -t.x);
    const q = pts[i].clone().addScaledVector(n, -bevel * 0.85);
    out.push(new THREE.Vector3(q.x, y, -q.y));
  }
  return new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(out, true), 320, r, 6, true), mat);
}

function pegHole(deckMat, s = 1) {
  const g = new THREE.Group();
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.035, 10, 32), deckMat);
  rim.rotation.x = Math.PI / 2;
  g.add(rim);
  const hole = new THREE.Mesh(new THREE.CircleGeometry(0.16, 32), new THREE.MeshBasicMaterial({ color: '#0b0b0e' }));
  hole.rotation.x = -Math.PI / 2;
  hole.position.y = 0.004;
  g.add(hole);
  g.scale.setScalar(s);
  g.userData.hole = true;
  return g;
}

function sticker(text, w, h) {
  const c = document.createElement('canvas');
  c.width = 512; c.height = Math.round(512 * h / w);
  const g = c.getContext('2d');
  const r = c.height * 0.28;
  g.fillStyle = '#f6f3ea';
  g.beginPath(); g.roundRect(6, 6, c.width - 12, c.height - 12, r); g.fill();
  g.strokeStyle = '#1d2a44'; g.lineWidth = 10;
  g.beginPath(); g.roundRect(22, 22, c.width - 44, c.height - 44, r * 0.7); g.stroke();
  g.fillStyle = '#1d2a44';
  g.font = `900 ${c.height * 0.58}px "Arial Rounded MT Bold", system-ui, sans-serif`;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, c.width / 2, c.height / 2 + 4);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  const mat = new THREE.MeshPhysicalMaterial({ map: tex, transparent: true, roughness: 0.3, clearcoat: 0.8, clearcoatRoughness: 0.15, polygonOffset: true, polygonOffsetFactor: -2 });
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
}

function turret(mat, barrelMat, dir = 1, scale = 1) {
  const g = new THREE.Group();
  g.add(new THREE.Mesh(lathe([[0, 0], [0.5, 0], [0.55, 0.05], [0.55, 0.2], [0.5, 0.26], [0, 0.26]]), mat));
  const house = new THREE.Mesh(rbox(1.05, 0.42, 0.92, 0.14, 4), mat);
  house.position.set(-0.08 * dir, 0.44, 0);
  g.add(house);
  const face = new THREE.Mesh(rbox(0.3, 0.34, 0.86, 0.1), mat);
  face.position.set(0.46 * dir, 0.4, 0);
  face.rotation.z = -0.35 * dir;
  g.add(face);
  for (const zz of [-0.24, 0, 0.24]) {
    const b = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.07, 1.35, 16), barrelMat);
    b.rotation.z = -Math.PI / 2 * dir + 0.06 * dir;
    b.position.set(1.05 * dir, 0.46, zz);
    g.add(b);
    const muzzle = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.068, 0.08, 16), barrelMat);
    muzzle.rotation.copy(b.rotation);
    muzzle.position.set(1.7 * dir, 0.5, zz);
    g.add(muzzle);
  }
  g.scale.setScalar(scale);
  return g;
}

// Shared base: hull, seam, stickers, peg holes. Returns helpers for placing parts.
function baseShip(o) {
  const { L, W, H, draft, bowLen, color = '#5f7189', sup = '#98a6b6', deck = '#c99f68', label, holesX, holeZ, sheer = 0.35, stickerX, stickerW = 1.3 } = o;
  const ship = new THREE.Group();
  const topMat = plastic(sup);
  const darkMat = plastic('#5f6b7a');
  const deckMat = plastic(deck, { roughness: 0.55, clearcoat: 0.3 });
  const bevel = Math.min(0.14, W * 0.07);
  const deckY = H - draft + bevel;
  const sheerAt = (x) => Math.pow(THREE.MathUtils.smoothstep(x, L * 0.15, L / 2), 2) * sheer;

  const hg = hullGeometry(L, W, H, draft, bowLen, sheer);
  ship.add(hull(new THREE.Mesh(hg, hullMaterial(color, deck, H, draft))));
  ship.add(hull(moldSeam(hg, (H - draft) * 0.52, plastic(color), W > 1.6 ? 0.022 : 0.016)));

  const holes = [];
  if (holesX) for (const hx of holesX) {
    const h = pegHole(deckMat, W > 1.6 ? 1 : 0.8);
    h.position.set(hx, deckY + 0.003 + sheerAt(hx), holeZ);
    ship.add(h); holes.push(h);
  }
  for (const side of [1, -1]) {
    const st = hull(sticker(label, stickerW, stickerW * 0.37));
    st.position.set(stickerX, (H - draft) * 0.62, side * (W / 2 + bevel * 0.85 + 0.012));
    if (side < 0) st.rotation.y = Math.PI;
    ship.add(st);
  }
  return { ship, topMat, darkMat, deckMat, deckY, sheerAt, holes, L, W };
}

function finish(b, extra = {}) {
  shadowAll(b.ship);
  b.ship.userData = { halfLen: b.L / 2, halfBeam: b.W / 2, holes: b.holes, length: b.L, ...extra };
  return b.ship;
}

// ---------- ships ----------
export function makeBattleship(o = {}) {
  const b = baseShip({ L: 12, W: 2.3, H: 1.35, draft: 0.55, bowLen: 3.6, label: 'B-4', holesX: [-4.5, -1.5, 1.5, 4.5], holeZ: 0.86, stickerX: 1.6, ...o });
  const { ship, topMat, darkMat, deckY } = b;
  const tA = turret(topMat, darkMat, 1); tA.position.set(3.55, deckY, 0); ship.add(tA);
  const tB = turret(topMat, darkMat, 1); tB.position.set(2.0, deckY + 0.42, 0); ship.add(tB);
  const barbB = new THREE.Mesh(lathe([[0, 0], [0.62, 0], [0.62, 0.42], [0, 0.42]]), topMat);
  barbB.position.set(2.0, deckY, 0); ship.add(barbB);
  const tC = turret(topMat, darkMat, -1); tC.position.set(-3.7, deckY, 0); ship.add(tC);
  let y = deckY;
  for (const [w, h, d, xo] of [[2.0, 0.55, 1.3, 0.55], [1.55, 0.5, 1.1, 0.7], [1.05, 0.45, 0.9, 0.8]]) {
    const m = new THREE.Mesh(rbox(w, h, d, 0.13, 4), topMat);
    m.position.set(xo, y + h / 2, 0); ship.add(m); y += h;
  }
  const win = new THREE.Mesh(rbox(0.2, 0.14, 0.82, 0.05, 2), plastic('#1c2433', { roughness: 0.15, clearcoat: 1 }));
  win.position.set(1.27, y - 0.22, 0); ship.add(win);
  const dir = new THREE.Mesh(rbox(0.55, 0.32, 0.55, 0.1), topMat);
  dir.position.set(0.75, y + 0.16, 0); ship.add(dir);
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.06, 1.9, 12), darkMat);
  mast.position.set(0.6, y + 1.1, 0); ship.add(mast);
  const yard = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 1.1, 10), darkMat);
  yard.rotation.x = Math.PI / 2; yard.position.set(0.6, y + 1.45, 0); ship.add(yard);
  addFunnel(ship, topMat, -0.9, deckY, 1);
  for (const [sx, sz] of [[-1.9, -0.82], [1.7, -0.82], [0.0, 0.84]]) secondary(ship, topMat, darkMat, sx, deckY, sz);
  return finish(b, { kind: 'battleship' });
}

function addFunnel(ship, topMat, x, deckY, s = 1) {
  const base = new THREE.Mesh(rbox(1.3 * s, 0.5 * s, 1.15 * s, 0.12), topMat);
  base.position.set(x, deckY + 0.25 * s, 0); ship.add(base);
  const fun = new THREE.Mesh(lathe([[0, 0], [0.42, 0], [0.4, 0.6], [0.34, 1.0], [0, 1.0]], 32), topMat);
  fun.scale.set(s, s, 0.8 * s); fun.rotation.z = 0.12;
  fun.position.set(x, deckY + 0.5 * s, 0); ship.add(fun);
  const cap = new THREE.Mesh(lathe([[0, 0], [0.36, 0], [0.36, 0.16], [0, 0.16]], 32), plastic('#1a1d22'));
  cap.scale.set(s, s, 0.8 * s); cap.rotation.z = 0.12;
  cap.position.set(x - 0.12 * s, deckY + 1.48 * s, 0); ship.add(cap);
}
function secondary(ship, topMat, darkMat, x, deckY, z, s = 1) {
  const m = new THREE.Mesh(rbox(0.42 * s, 0.24 * s, 0.36 * s, 0.08), topMat);
  m.position.set(x, deckY + 0.12 * s, z); ship.add(m);
  const bb = new THREE.Mesh(new THREE.CylinderGeometry(0.03 * s, 0.03 * s, 0.45 * s, 8), darkMat);
  bb.rotation.z = Math.PI / 2; bb.position.set(x + 0.3 * s, deckY + 0.15 * s, z); ship.add(bb);
}

export function makeCruiser(o = {}) {
  const b = baseShip({ L: 9, W: 1.85, H: 1.2, draft: 0.5, bowLen: 2.9, label: 'C-3', holesX: [-3, 0, 3], holeZ: 0.68, stickerX: 1.4, stickerW: 1.05, sheer: 0.28, ...o });
  const { ship, topMat, darkMat, deckY } = b;
  const tA = turret(topMat, darkMat, 1, 0.78); tA.position.set(2.6, deckY, 0); ship.add(tA);
  const tC = turret(topMat, darkMat, -1, 0.78); tC.position.set(-2.8, deckY, 0); ship.add(tC);
  let y = deckY;
  for (const [w, h, d, xo] of [[1.6, 0.5, 1.05, 0.9], [1.15, 0.42, 0.85, 1.0], [0.7, 0.36, 0.65, 1.05]]) {
    const m = new THREE.Mesh(rbox(w, h, d, 0.12, 4), topMat);
    m.position.set(xo, y + h / 2, 0); ship.add(m); y += h;
  }
  const win = new THREE.Mesh(rbox(0.16, 0.12, 0.6, 0.04, 2), plastic('#1c2433', { roughness: 0.15, clearcoat: 1 }));
  win.position.set(1.33, y - 0.6, 0); ship.add(win);
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 1.5, 12), darkMat);
  mast.position.set(0.9, y + 0.75, 0); ship.add(mast);
  const yard = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.8, 10), darkMat);
  yard.rotation.x = Math.PI / 2; yard.position.set(0.9, y + 1.0, 0); ship.add(yard);
  addFunnel(ship, topMat, -0.35, deckY, 0.72);
  addFunnel(ship, topMat, -1.35, deckY, 0.72);
  secondary(ship, topMat, darkMat, 0.0, deckY, -0.66, 0.85);
  return finish(b, { kind: 'cruiser' });
}

export function makeDestroyer(o = {}) {
  const b = baseShip({ L: 6, W: 1.35, H: 1.0, draft: 0.4, bowLen: 2.0, label: 'D-2', holesX: [-1.5, 1.5], holeZ: 0.42, stickerX: 1.0, stickerW: 0.8, sheer: 0.2, ...o });
  const { ship, topMat, darkMat, deckY } = b;
  const t1 = turret(topMat, darkMat, 1, 0.55); t1.position.set(1.9, deckY, 0); ship.add(t1);
  const t2 = turret(topMat, darkMat, -1, 0.55); t2.position.set(-2.05, deckY, 0); ship.add(t2);
  const br = new THREE.Mesh(rbox(1.1, 0.5, 0.95, 0.12, 4), topMat);
  br.position.set(0.75, deckY + 0.25, 0); ship.add(br);
  const br2 = new THREE.Mesh(rbox(0.7, 0.38, 0.7, 0.1), topMat);
  br2.position.set(0.85, deckY + 0.69, 0); ship.add(br2);
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.04, 1.2, 10), darkMat);
  mast.position.set(0.7, deckY + 1.4, 0); ship.add(mast);
  const fun = new THREE.Mesh(lathe([[0, 0], [0.26, 0], [0.24, 0.6], [0, 0.6]], 24), topMat);
  fun.rotation.z = 0.12; fun.position.set(-0.45, deckY, 0); ship.add(fun);
  const cap = new THREE.Mesh(lathe([[0, 0], [0.245, 0], [0.245, 0.1], [0, 0.1]], 24), plastic('#1a1d22'));
  cap.rotation.z = 0.12; cap.position.set(-0.52, deckY + 0.6, 0); ship.add(cap);
  return finish(b, { kind: 'destroyer' });
}

function flightDeckTexture() {
  const c = document.createElement('canvas'); c.width = 2048; c.height = 512;
  const g = c.getContext('2d');
  g.fillStyle = '#4a5260'; g.fillRect(0, 0, 2048, 512);
  g.strokeStyle = 'rgba(255,255,255,0.9)'; g.lineWidth = 10;
  g.setLineDash([60, 40]); g.beginPath(); g.moveTo(80, 256); g.lineTo(1968, 256); g.stroke();
  g.setLineDash([]); g.lineWidth = 8;
  g.strokeRect(40, 40, 1968, 432);
  // angled landing strip
  g.strokeStyle = '#ffcf3f'; g.lineWidth = 12;
  g.beginPath(); g.moveTo(120, 150); g.lineTo(1200, 330); g.stroke();
  g.beginPath(); g.moveTo(120, 300); g.lineTo(1150, 470); g.stroke();
  g.fillStyle = 'rgba(255,255,255,0.92)';
  g.font = '900 220px "Arial Rounded MT Bold", system-ui, sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.save(); g.translate(1780, 256); g.rotate(Math.PI / 2); g.fillText('5', 0, 10); g.restore();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

function toyPlane(color = '#f2b632') {
  const g = new THREE.Group();
  const body = plastic(color, { clearcoat: 0.9, roughness: 0.3 });
  const fus = new THREE.Mesh(new THREE.CapsuleGeometry(0.11, 0.7, 6, 16), body);
  fus.rotation.z = Math.PI / 2; g.add(fus);
  const wing = new THREE.Mesh(rbox(0.26, 0.04, 1.05, 0.02, 2), body); wing.position.set(0.05, -0.02, 0); g.add(wing);
  const tail = new THREE.Mesh(rbox(0.14, 0.03, 0.42, 0.012, 2), body); tail.position.set(-0.42, 0.02, 0); g.add(tail);
  const fin = new THREE.Mesh(rbox(0.16, 0.2, 0.03, 0.012, 2), body); fin.position.set(-0.42, 0.12, 0); g.add(fin);
  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.075, 16, 12), plastic('#d9342b')); nose.position.set(0.47, 0, 0); g.add(nose);
  const prop = new THREE.Mesh(rbox(0.02, 0.34, 0.05, 0.01, 1), plastic('#2a2f38')); prop.position.set(0.53, 0, 0); g.add(prop);
  const canopy = new THREE.Mesh(new THREE.SphereGeometry(0.08, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), plastic('#1c2433', { roughness: 0.1, clearcoat: 1 }));
  canopy.scale.set(1.4, 0.8, 0.9); canopy.position.set(0.12, 0.08, 0); g.add(canopy);
  return g;
}

export function makeCarrier(o = {}) {
  const b = baseShip({ L: 15, W: 2.3, H: 1.2, draft: 0.55, bowLen: 3.4, label: 'A-5', holesX: null, holeZ: 0, stickerX: 3.2, stickerW: 1.3, sheer: 0.15, ...o });
  const { ship, topMat, darkMat, deckY } = b;
  // hangar + overhanging flight deck
  const hangar = new THREE.Mesh(rbox(11.5, 0.7, 2.0, 0.12, 3), topMat);
  hangar.position.set(-0.6, deckY + 0.35, 0); ship.add(hangar);
  const fdY = deckY + 0.7;
  const fd = new THREE.Mesh(rbox(15.4, 0.2, 3.4, 0.08, 3), plastic('#4a5260', { roughness: 0.6, clearcoat: 0.25 }));
  fd.position.set(0.1, fdY + 0.1, 0); ship.add(fd);
  const paint = new THREE.Mesh(new THREE.PlaneGeometry(15.1, 3.1), new THREE.MeshPhysicalMaterial({ map: flightDeckTexture(), roughness: 0.6, clearcoat: 0.25, polygonOffset: true, polygonOffsetFactor: -2 }));
  paint.rotation.x = -Math.PI / 2; paint.position.set(0.1, fdY + 0.201, 0); fd.userData.paint = paint; ship.add(paint);
  // island on starboard
  const iz = 1.25;
  let y = fdY + 0.2;
  for (const [w, h, d, xo] of [[2.2, 0.55, 0.62, 1.2], [1.6, 0.5, 0.55, 1.3], [1.0, 0.42, 0.5, 1.4]]) {
    const m = new THREE.Mesh(rbox(w, h, d, 0.1, 3), topMat);
    m.position.set(xo, y + h / 2, iz); ship.add(m); y += h;
  }
  const win = new THREE.Mesh(rbox(0.12, 0.12, 0.44, 0.04, 2), plastic('#1c2433', { roughness: 0.15, clearcoat: 1 }));
  win.position.set(1.92, y - 0.22, iz); ship.add(win);
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 1.5, 12), darkMat);
  mast.position.set(1.4, y + 0.75, iz); ship.add(mast);
  const radar = new THREE.Mesh(rbox(0.08, 0.28, 0.7, 0.03, 2), darkMat);
  radar.position.set(1.4, y + 1.2, iz); ship.add(radar);
  const fun = new THREE.Mesh(lathe([[0, 0], [0.3, 0], [0.28, 0.5], [0, 0.5]], 24), topMat);
  fun.scale.z = 0.7; fun.position.set(0.5, fdY + 0.95, iz); ship.add(fun);
  // toy planes, parked
  const planes = [[-5.8, -0.6, 0.2], [-4.6, 0.55, 0.2], [-3.3, -0.6, 0.2], [-2.0, 0.5, 0.2]];
  for (const [px, pz, r] of planes) {
    const pl = toyPlane(); pl.position.set(px, fdY + 0.34, pz); pl.rotation.y = r; ship.add(pl);
  }
  // peg holes on the flight deck, port side, one per cell
  for (const hx of [-6, -3, 0, 3, 6]) {
    const h = pegHole(b.deckMat, 1);
    h.position.set(hx, fdY + 0.205, -1.25);
    ship.add(h); b.holes.push(h);
  }
  return finish(b, { kind: 'carrier' });
}

// ---------- pegs ----------
export function makePeg(color) {
  const mat = plastic(color, { roughness: 0.32, clearcoat: 0.9, env: 1.0 });
  const pts = [[0, 0], [0.1, 0], [0.1, 0.5], [0.17, 0.52], [0.2, 0.58], [0.2, 1.25], [0.18, 1.36], [0.12, 1.43], [0, 1.46]];
  const m = new THREE.Mesh(lathe(pts, 32), mat);
  m.castShadow = true;
  return m;
}
export function makeFloatingPeg() {
  const g = new THREE.Group();
  const peg = makePeg('#f4f1ea'); peg.position.y = -0.05; g.add(peg);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.14, 16, 40), plastic('#f4f1ea', { roughness: 0.35 }));
  ring.rotation.x = Math.PI / 2; ring.position.y = 0.05; g.add(ring);
  return shadowAll(g);
}

// ---------- crew ----------
// A little plastic sailor bobbing in a striped life ring.
let ringGeo = null;
export function makeSailor() {
  if (!ringGeo) {
    ringGeo = new THREE.TorusGeometry(0.26, 0.085, 14, 48);
    const p = ringGeo.attributes.position, cols = [];
    const o = new THREE.Color('#ff5a1f'), w = new THREE.Color('#fbf7ee');
    for (let i = 0; i < p.count; i++) {
      const a = Math.atan2(p.getY(i), p.getX(i)) + Math.PI;
      const c = Math.floor(a / (Math.PI / 4)) % 2 ? o : w;
      cols.push(c.r, c.g, c.b);
    }
    ringGeo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  }
  const g = new THREE.Group();
  const ring = new THREE.Mesh(ringGeo, plastic('#ffffff', { vertexColors: true, roughness: 0.35, clearcoat: 0.8 }));
  ring.rotation.x = Math.PI / 2; g.add(ring);
  const white = plastic('#f7f5ef', { roughness: 0.38 });
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.12, 0.16, 6, 16), white); body.position.y = 0.12; g.add(body);
  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.125, 0.13, 0.06, 20), plastic('#1d3a6e')); collar.position.y = 0.26; g.add(collar);
  const skin = plastic('#f1c39d', { roughness: 0.45, clearcoat: 0.4 });
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.115, 20, 16), skin); head.position.y = 0.38; g.add(head);
  const hat = new THREE.Mesh(lathe([[0, 0], [0.13, 0], [0.135, 0.02], [0.1, 0.03], [0.1, 0.08], [0, 0.085]], 24), white);
  hat.position.y = 0.46; hat.rotation.z = 0.15; g.add(hat);
  const eyeM = plastic('#14161a', { roughness: 0.2, clearcoat: 1 });
  for (const s of [-1, 1]) {
    const e = new THREE.Mesh(new THREE.SphereGeometry(0.016, 8, 6), eyeM); e.position.set(0.1, 0.4, s * 0.04); g.add(e);
    const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.035, 0.16, 4, 8), white);
    arm.position.set(0, 0.28, s * 0.16); arm.rotation.x = -s * 0.9; g.add(arm);
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.04, 10, 8), skin); hand.position.set(0, 0.36, s * 0.24); g.add(hand);
    arm.userData.arm = s; hand.userData.hand = s;
  }
  const smile = new THREE.Mesh(new THREE.TorusGeometry(0.035, 0.008, 6, 16, Math.PI), eyeM);
  smile.position.set(0.108, 0.355, 0); smile.rotation.set(0, Math.PI / 2, Math.PI); g.add(smile);
  return shadowAll(g);
}

// ---------- artillery ----------
// A chunky toy shell, built along +z so lookAt() points it along its flight.
export function makeShell() {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.11, 0.34, 8, 20), plastic('#e3b04b', { clearcoat: 0.9, roughness: 0.25 }));
  body.rotation.x = Math.PI / 2; g.add(body);
  const tip = new THREE.Mesh(new THREE.ConeGeometry(0.112, 0.26, 20), plastic('#e0312b', { clearcoat: 0.9, roughness: 0.25 }));
  tip.rotation.x = Math.PI / 2; tip.position.z = 0.3; g.add(tip);
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.116, 0.116, 0.05, 20), plastic('#1d2a44'));
  band.rotation.x = Math.PI / 2; band.position.z = -0.12; g.add(band);
  return shadowAll(g);
}

// The player's twin gun, seen from the turret. Pivot at origin, barrels point -z.
export function makeGun() {
  const g = new THREE.Group();
  const gray = plastic('#8794a6', { roughness: 0.38 });
  const dark = plastic('#4d5868', { roughness: 0.4 });
  const pivot = new THREE.Group(); g.add(pivot);
  const mantlet = new THREE.Mesh(rbox(1.25, 0.42, 0.5, 0.14, 4), gray);
  mantlet.position.set(0, 0, 0.05); pivot.add(mantlet);
  const tips = [];
  for (const x of [-0.3, 0.3]) {
    const sleeve = new THREE.Group(); sleeve.position.x = x; pivot.add(sleeve);
    const b = new THREE.Mesh(lathe([[0, 0], [0.12, 0], [0.12, 0.35], [0.095, 0.45], [0.085, 2.2], [0.105, 2.22], [0.105, 2.38], [0.07, 2.4], [0, 2.4]], 28), gray);
    b.rotation.x = -Math.PI / 2; sleeve.add(b);
    const bore = new THREE.Mesh(new THREE.CircleGeometry(0.065, 20), new THREE.MeshBasicMaterial({ color: '#0b0b0e' }));
    bore.position.z = -2.405; bore.rotation.y = Math.PI; sleeve.add(bore);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.018, 8, 24), dark);
    ring.position.z = -1.2; sleeve.add(ring);
    const tip = new THREE.Object3D(); tip.position.z = -2.45; sleeve.add(tip); tips.push(tip);
    sleeve.userData.sleeve = true;
  }
  const flashMat = new THREE.MeshBasicMaterial({ color: '#ffd76a', transparent: true, opacity: 0.95, fog: false });
  const flashes = tips.map((t) => { const f = new THREE.Mesh(new THREE.SphereGeometry(0.25, 16, 12), flashMat); f.visible = false; t.add(f); return f; });
  g.userData = { pivot, tips, flashes, sleeves: pivot.children.filter((c) => c.userData.sleeve) };
  g.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = false; } });
  return g;
}
