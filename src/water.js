import * as THREE from 'three';
import { WAVES, WAVES_GLSL } from './waves.js';
import { SKY_GLSL } from './sky.js';

export const BOARD = { cells: 10, cell: 3, margin: 3.2 }; // world units
export const BOARD_SIZE = BOARD.cells * BOARD.cell;
const TEX_WORLD = BOARD_SIZE + BOARD.margin * 2;

// The game board, "printed" on the sea floor and seen through the water.
function makeBoardTexture() {
  const N = 2048;
  const c = document.createElement('canvas');
  c.width = c.height = N;
  const g = c.getContext('2d');
  const px = N / TEX_WORLD; // pixels per world unit
  const o = BOARD.margin * px;
  const cs = BOARD.cell * px;
  const S = BOARD_SIZE * px;
  g.clearRect(0, 0, N, N);

  // faint board fill
  g.fillStyle = 'rgba(255,255,255,0.10)';
  roundRect(g, o - 0.5 * px, o - 0.5 * px, S + px, S + px, 0.8 * px); g.fill();

  // grid
  g.strokeStyle = 'rgba(255,255,255,0.55)';
  g.lineWidth = 0.07 * px;
  for (let i = 1; i < BOARD.cells; i++) {
    g.beginPath(); g.moveTo(o + i * cs, o); g.lineTo(o + i * cs, o + S); g.stroke();
    g.beginPath(); g.moveTo(o, o + i * cs); g.lineTo(o + S, o + i * cs); g.stroke();
  }
  // cell-center dots (where pegs go)
  g.fillStyle = 'rgba(255,255,255,0.35)';
  for (let i = 0; i < BOARD.cells; i++) for (let j = 0; j < BOARD.cells; j++) {
    g.beginPath(); g.arc(o + (i + 0.5) * cs, o + (j + 0.5) * cs, 0.16 * px, 0, Math.PI * 2); g.fill();
  }
  // border
  g.strokeStyle = 'rgba(255,255,255,0.85)';
  g.lineWidth = 0.16 * px;
  roundRect(g, o, o, S, S, 0.3 * px); g.stroke();

  // labels
  g.fillStyle = 'rgba(255,255,255,0.9)';
  g.font = `900 ${1.5 * px}px "Arial Rounded MT Bold", "Nunito", system-ui, sans-serif`;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  const letters = 'ABCDEFGHIJ';
  for (let i = 0; i < BOARD.cells; i++) {
    const x = o + (i + 0.5) * cs;
    g.fillText(String(i + 1), x, o - 1.5 * px);
    g.fillText(String(i + 1), x, o + S + 1.5 * px);
    const y = o + (i + 0.5) * cs;
    g.fillText(letters[i], o - 1.5 * px, y);
    g.fillText(letters[i], o + S + 1.5 * px, y);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.anisotropy = 8;
  tex.colorSpace = THREE.NoColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  return tex;
}
function roundRect(g, x, y, w, h, r) {
  g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}

// A plane that is dense near the board and sparse toward the horizon.
function makeWaterGeometry() {
  const seg = 420;
  const geo = new THREE.PlaneGeometry(1, 1, seg, seg);
  geo.rotateX(-Math.PI / 2);
  const p = geo.attributes.position;
  const f = (u) => Math.sign(u) * (110 * Math.abs(u) + 11000 * Math.pow(Math.abs(u), 4));
  for (let i = 0; i < p.count; i++) { p.setX(i, f(p.getX(i))); p.setZ(i, f(p.getZ(i))); }
  geo.computeBoundingSphere();
  return geo;
}

export function makeWater(skyU) {
  const uniforms = {
    ...skyU,
    uTime: { value: 0 },
    uWaves: { value: WAVES.map((w) => new THREE.Vector4(...w)) },
    uDeep: { value: new THREE.Color('#0a4f78') },
    uShallow: { value: new THREE.Color('#1fa3b7') },
    uBoardTint: { value: new THREE.Color('#5fd3d6') },
    uBoard: { value: makeBoardTexture() },
    uBoardWorld: { value: TEX_WORLD },
    uShips: { value: Array.from({ length: 6 }, () => new THREE.Vector4(0, 0, 0, 0)) }, // x,z,yaw,halfLen
    uShipsB: { value: Array.from({ length: 6 }, () => new THREE.Vector4(0, 0, 0, 0)) }, // halfBeam, wake strength
    uPegs: { value: Array.from({ length: 16 }, () => new THREE.Vector3(0, 0, 0)) }, // x,z,r
    uFog: { value: new THREE.Color('#cfdde8') },
    uFogDensity: { value: 0.011 },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: `
      ${WAVES_GLSL}
      uniform float uTime;
      varying vec3 vWorld; varying vec3 vN; varying float vH;
      void main(){
        vec3 p = (modelMatrix*vec4(position,1.0)).xyz;
        vec2 g; float h = waveH(p.xz, uTime, g);
        // fade vertex waves out far away (they alias)
        float far = smoothstep(120.0, 400.0, length(p.xz));
        h *= 1.0-far; g *= 1.0-far;
        p.y += h;
        vN = normalize(vec3(-g.x, 1.0, -g.y));
        vWorld = p; vH = h;
        gl_Position = projectionMatrix*viewMatrix*vec4(p,1.0);
      }`,
    fragmentShader: `
      ${SKY_GLSL}
      uniform float uTime;
      uniform vec3 uDeep, uShallow, uBoardTint;
      uniform sampler2D uBoard; uniform float uBoardWorld;
      uniform vec4 uShips[6]; uniform vec4 uShipsB[6];
      uniform vec3 uPegs[16];
      uniform vec3 uFog; uniform float uFogDensity;
      varying vec3 vWorld; varying vec3 vN; varying float vH;

      vec2 detailGrad(vec2 p){
        float e = 0.03;
        vec2 a = p*0.9 + vec2(uTime*0.35, uTime*0.12);
        vec2 b = p*1.7 + vec2(-uTime*0.22, uTime*0.31);
        vec2 c = p*4.3 + vec2(uTime*0.5, -uTime*0.42);
        vec2 d = p*9.1 + vec2(-uTime*0.7, -uTime*0.6);
        float h0 = vnoise(a) + 0.5*vnoise(b) + 0.22*vnoise(c) + 0.1*vnoise(d);
        float hx = vnoise(a+vec2(e,0)) + 0.5*vnoise(b+vec2(e,0)) + 0.22*vnoise(c+vec2(e,0)) + 0.1*vnoise(d+vec2(e,0));
        float hz = vnoise(a+vec2(0,e)) + 0.5*vnoise(b+vec2(0,e)) + 0.22*vnoise(c+vec2(0,e)) + 0.1*vnoise(d+vec2(0,e));
        return vec2(hx-h0, hz-h0)/e;
      }

      vec2 shipLocal(vec2 p, vec4 s){
        vec2 d = p - s.xy; float c = cos(s.z), sn = sin(s.z);
        return vec2(c*d.x + sn*d.y, -sn*d.x + c*d.y);
      }
      // distance-ish to a ship footprint (1.0 = at the hull)
      float shipField(vec2 l, float hl, float hb){
        vec2 q = vec2(max(abs(l.x) - (hl - hb), 0.0), l.y);
        return length(q / hb);
      }

      void main(){
        vec3 V = normalize(cameraPosition - vWorld);
        float dist = length(cameraPosition - vWorld);
        float detailFade = 1.0 - smoothstep(25.0, 140.0, dist);
        vec2 dg = detailGrad(vWorld.xz) * detailFade;
        vec3 N = normalize(vN + vec3(-dg.x, 0.0, -dg.y)*0.13);

        float ndv = max(dot(N,V), 0.0);
        float fres = 0.02 + 0.98*pow(1.0-ndv, 5.0);
        fres = min(fres, 0.75);

        vec3 R = reflect(-V, N); R.y = abs(R.y);
        vec3 refl = skyColor(R, false) * 0.85;

        // body colour: look-through gets lighter on crests & facing the sun
        float crest = smoothstep(-0.08, 0.2, vH);
        vec3 body = mix(uDeep, uShallow, 0.35 + 0.45*crest);
        float sss = pow(max(dot(V, -uSunDir + N*0.6), 0.0), 3.0) * crest;
        body += uShallow * sss * 0.6;

        // the printed board under the water (refracted by the surface normal)
        vec2 buv = (vWorld.xz + N.xz*0.9) / uBoardWorld + 0.5;
        buv.y = 1.0 - buv.y;
        vec4 bd = texture2D(uBoard, buv);
        float inBoard = step(0.0,buv.x)*step(buv.x,1.0)*step(0.0,buv.y)*step(buv.y,1.0);
        float see = (1.0-fres) * (1.0 - smoothstep(40.0, 140.0, dist));
        body = mix(body, mix(body, uBoardTint, 0.6), bd.a*inBoard*see*0.85);

        // contact shadow + foam around ships and pegs
        float foam = 0.0, occl = 1.0;
        for(int i=0;i<6;i++){
          vec4 s = uShips[i]; float hb = uShipsB[i].x;
          if(s.w <= 0.0 || hb <= 0.0) continue;
          vec2 l = shipLocal(vWorld.xz, s);
          if(abs(l.x) > s.w + 40.0 || abs(l.y) > 25.0) continue;
          float f = shipField(l, s.w, hb);
          occl *= mix(0.55, 1.0, smoothstep(0.9, 1.6, f));
          float n = vnoise(vWorld.xz*3.0 + uTime*0.6);
          float n2 = vnoise(vWorld.xz*1.4 - uTime*0.3);
          foam += smoothstep(1.4, 1.0, f) * smoothstep(0.4, 0.75, n + (1.4-f)*0.7);
          // wake: two V arms and a churned centre line behind the stern
          float wake = uShipsB[i].y;
          float b = -l.x - s.w*0.9;
          if(wake > 0.0 && b > 0.0){
            float spread = hb*0.95 + b*0.34;
            float arm = exp(-pow((abs(l.y) - spread)/(0.18 + b*0.03), 2.0)) * exp(-b/4.5);
            float ctr = exp(-pow(l.y/(hb*0.7 + b*0.05), 2.0)) * exp(-b/4.0);
            float soft = smoothstep(0.2, 0.7, n2 + 0.15);
            foam += wake * (arm*0.7*soft + ctr*smoothstep(0.25, 0.75, n2*0.7 + n*0.35));
          }
          // bow wave
          float bw = smoothstep(s.w*0.4, s.w*1.05, l.x) * smoothstep(1.9, 1.05, f);
          foam += wake * bw * smoothstep(0.3, 0.7, n);
        }
        for(int i=0;i<16;i++){
          if(uPegs[i].z <= 0.0) continue;
          float d = length(vWorld.xz - uPegs[i].xy) / uPegs[i].z;
          occl *= mix(0.7, 1.0, smoothstep(0.8, 1.4, d));
          float ring = smoothstep(1.7, 1.15, d) * smoothstep(0.35, 0.75, vnoise(vWorld.xz*6.0 - uTime) + (1.7-d)*0.5);
          foam += ring;
        }
        // whitecaps on the biggest crests
        float cap = smoothstep(0.2, 0.3, vH + (vnoise(vWorld.xz*1.3 + uTime*0.2)-0.5)*0.12);
        foam += cap * 0.6 * detailFade;
        foam = clamp(foam, 0.0, 1.0);

        vec3 col = mix(body*occl, refl, fres);

        // sun glints
        float s = max(dot(R, uSunDir), 0.0);
        col += uSunColor * (pow(s, 900.0)*5.0 + pow(s, 90.0)*0.35);

        vec3 foamCol = vec3(0.97, 0.98, 1.0) * (0.75 + 0.3*max(dot(N,uSunDir),0.0));
        col = mix(col, foamCol, foam*0.9);

        // atmospheric haze toward the horizon
        // aerial perspective, same formula as the scene's FogExp2 so ships match
        float fog = 1.0 - exp(-uFogDensity*uFogDensity*dist*dist);
        col = mix(col, uFog, fog);

        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(makeWaterGeometry(), mat);
  mesh.frustumCulled = false;
  return { mesh, uniforms };
}
