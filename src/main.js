import * as THREE from 'three';
import { makeSky, skyUniforms } from './sky.js';
import { makeWater } from './water.js';
import { waveHeight } from './waves.js';
import { makeFleet } from './fleet.js';
import { makeArtillery } from './artillery.js';
import { makeGame, dressDemo } from './game.js';
import { makeInput } from './input.js';
import { makeHud } from './hud.js';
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
const world = { scene, camera, fx, water, params, num, STILL, t: 0, shake: 0, ov: 0, ovTarget: 0,
  cam: { x: num('cx', 2.5), z: num('cz', 21), yaw: num('yaw', 0.05), pitch: num('pitch', 0.04), eye: num('eye', 0.85) } };
const cam = world.cam;
const fleet = makeFleet(world);
fleet.spawnDemo();
dressDemo(fleet, num('prehit', -1));
const artillery = makeArtillery(world, fleet);
const { gunState } = artillery;

// ---------- camera: periscope <-> overhead debrief ----------
world.ov = world.ovTarget = params.get('view') === 'top' ? 1 : 0;
const input = makeInput(renderer.domElement);
// booth-operator / developer toggles (not crew controls)
function handleOps() {
  for (const op of input.drainOps()) {
    if (op === 'toggleView') world.ovTarget = world.ovTarget ? 0 : 1;
    else if (op === 'toggleAim') artillery.aim.show = !artillery.aim.show;
    else if (op === 'toggleHud') document.body.classList.toggle('nohud');
    else if (op === 'reset') location.reload();
  }
}

const qPeri = new THREE.Quaternion(), qTop = new THREE.Quaternion();
// Overhead (debrief) framing: the whole board, rows A–J and the labels on all four sides,
// at the old look-down angle (~64°). Panned 3 units right so the board sits a little left of
// centre and the mission report card on the right never covers the right-hand row letters.
// (Solved so the label corners at ±17.6 land inside the frame at fov 36, 16:9.)
const pPeri = new THREE.Vector3(), pTop = new THREE.Vector3(3, 52.1, 26.48);
qTop.setFromRotationMatrix(new THREE.Matrix4().lookAt(pTop, new THREE.Vector3(3, 0, 1), new THREE.Vector3(0, 1, 0)));
const eul = new THREE.Euler(0, 0, 0, 'YXZ');
function updateCamera(t, dt) {
  world.ov += (world.ovTarget - world.ov) * (STILL ? 1 : 1 - Math.exp(-dt * 1.6));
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
  post.setTiltAmount(e * 1.0, 0.28); // band wide enough to keep rows A and J readable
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

// ---------- HUD + rules ----------
const hud = makeHud(world);
const game = makeGame(world, fleet, artillery, hud);
window.__game = { world, fleet, artillery, game, input }; // debug handle for tests and the console

// ---------- loop ----------
// still-mode test hooks: fire=1,2.5 fires at those times (ignores the shell racks); start=1 presses start;
// aim=x,z aims at a world point, aim=999 or aim=battleship|carrier|cruiser|destroyer tracks a ship
const fireQ = (params.get('fire') || '').split(',').filter(Boolean).map(Number).sort((a, b) => a - b);
const startQ = (params.get('start') || '').split(',').filter(Boolean).map(Number).sort((a, b) => a - b);
const aimP = params.get('aim');
const aimShip = aimP === null ? null : aimP === '999' ? 'battleship' : isNaN(parseFloat(aimP)) ? (aimP === 'carrier' ? 'aircraft carrier' : aimP) : null;
const aimXZ = aimP !== null && !aimShip ? aimP.split(',').map(Number) : null;
function step(t, dt) {
  world.t = t;
  if (aimShip) { const s = fleet.byName(aimShip); if (s) artillery.aimAt(s.x + 0.8 * Math.cos(s.yaw), s.z - 0.8 * Math.sin(s.yaw)); }
  else if (aimXZ) artillery.aimAt(aimXZ[0], aimXZ[1]);
  while (fireQ.length && fireQ[0] <= t) { fireQ.shift(); game.testFire(); }
  while (startQ.length && startQ[0] <= t) { startQ.shift(); input.push('start'); }
  handleOps();
  game.step(t, dt, input);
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
  hud.update(t, { gunState, cam, aimCell: artillery.aim.cell, game: game.view() });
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
