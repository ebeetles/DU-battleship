import * as THREE from 'three';
import { makeSky, skyUniforms } from './sky.js';
import { makeWater } from './water.js';
import { waveHeight } from './waves.js';
import { makeFleet } from './fleet.js';
import { makeArtillery } from './artillery.js';
import { makeGame, dressDemo } from './game.js';
import { setupInput } from './input.js';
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

// ---------- fleet, gun, rules ----------
// Shared state that more than one module touches.
const world = { scene, camera, fx, water, params, num, STILL, shake: 0, ov: 0,
  cam: { x: num('cx', 2.5), z: num('cz', 21), yaw: num('yaw', 0.05), pitch: num('pitch', 0.04), eye: num('eye', 0.85) } };
const cam = world.cam;
const fleet = makeFleet(world);
fleet.spawnDemo();
dressDemo(fleet, num('prehit', -1));
const artillery = makeArtillery(world, fleet);
const { gunState } = artillery;

// ---------- camera: periscope <-> overhead debrief ----------
world.ov = params.get('view') === 'top' ? 1 : 0;
let ovTarget = world.ov;
const keys = setupInput(renderer.domElement, {
  fire: () => game.fire(),
  load: () => game.load(),
  toggleView: () => { ovTarget = ovTarget ? 0 : 1; },
  toggleAim: () => { artillery.aim.show = !artillery.aim.show; },
  drag: (dx, dy) => {
    cam.yaw -= dx * 0.003;
    gunState.elev = THREE.MathUtils.clamp(gunState.elev - dy * 0.002, gunState.minE, gunState.maxE);
  },
});

const qPeri = new THREE.Quaternion(), qTop = new THREE.Quaternion();
const pPeri = new THREE.Vector3(), pTop = new THREE.Vector3(0, 46, 21);
qTop.setFromRotationMatrix(new THREE.Matrix4().lookAt(pTop, new THREE.Vector3(0, 0, -1.5), new THREE.Vector3(0, 1, 0)));
const eul = new THREE.Euler(0, 0, 0, 'YXZ');
function updateCamera(t, dt) {
  const turn = (keys.KeyA || keys.ArrowLeft ? 1 : 0) - (keys.KeyD || keys.ArrowRight ? 1 : 0);
  const elev = (keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0);
  if (world.ov < 0.5) {
    cam.yaw += turn * dt * 0.5;
    gunState.elev = THREE.MathUtils.clamp(gunState.elev + elev * dt * 0.3, gunState.minE, gunState.maxE);
  }
  world.ov += (ovTarget - world.ov) * (STILL ? 1 : 1 - Math.exp(-dt * 1.6));
  world.shake *= Math.exp(-dt * 5);
  const ov = world.ov;
  const h = waveHeight(cam.x, cam.z, t);
  const hr = waveHeight(cam.x + 0.5, cam.z, t) - waveHeight(cam.x - 0.5, cam.z, t);
  const sh = world.shake * 0.02;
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
function renderTubes(racks, justLoaded = -1) {
  tubeEls.forEach((el, i) => {
    el.classList.toggle('loaded', racks[i]);
    if (i === justLoaded) { el.classList.remove('clunk'); void el.offsetWidth; el.classList.add('clunk'); }
  });
}
function flashEmpty() {
  tubeEls.forEach((e) => e.classList.add('empty-flash'));
  setTimeout(() => tubeEls.forEach((e) => e.classList.remove('empty-flash')), 400);
}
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
  document.getElementById('target').textContent = artillery.aim.cell ? artillery.aim.cell.name : '—';
  const bearing = ((-cam.yaw * 180) / Math.PI + 3600) % 360;
  tape.style.transform = `translateX(${-(bearing + 360) * 6}px)`;
  document.getElementById('brg').textContent = String(Math.round(bearing) % 360).padStart(3, '0') + '°';
}

const game = makeGame(world, fleet, artillery, { callout, renderTubes, flashEmpty });

// ---------- loop ----------
const fireQ = (params.get('fire') || '').split(',').filter(Boolean).map(Number).sort((a, b) => a - b);
const aimQ = params.has('aim') ? params.get('aim').split(',').map(Number) : null;
function step(t, dt) {
  if (aimQ) { const s = fleet.byName('battleship'); artillery.aimAt(aimQ[0] === 999 ? s.x + 0.8 : aimQ[0], aimQ[0] === 999 ? s.z : aimQ[1]); }
  while (fireQ.length && fireQ[0] <= t) { fireQ.shift(); game.fire(); }
  water.uniforms.uTime.value = t;
  updateCamera(t, dt);
  artillery.updateGun(dt);
  fleet.updateShips(t, dt);
  artillery.updateShells(t, dt);
  fleet.updateAnims(t, dt);
  fleet.updatePieces(t, dt);
  fx.update(dt, t);
  fleet.pushWaterUniforms();
  artillery.updateAim(t);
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
