import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

// Tilt-shift: blur grows with distance from a horizontal focus band.
// This is the single biggest "miniature/toy" cue for the eye.
const TiltShift = {
  uniforms: {
    tDiffuse: { value: null },
    uDir: { value: new THREE.Vector2(1, 0) },
    uRes: { value: new THREE.Vector2(1, 1) },
    uFocus: { value: 0.5 },
    uBand: { value: 0.16 },
    uAmount: { value: 1.0 },
  },
  vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform vec2 uDir, uRes; uniform float uFocus, uBand, uAmount;
    varying vec2 vUv;
    void main(){
      float d = vUv.y - uFocus;
      // stronger blur below (near water) than above
      float k = d < 0.0 ? 1.25 : 0.8;
      float b = smoothstep(uBand, uBand + 0.4, abs(d)) * uAmount * k * (uRes.y/900.0);
      vec4 sum = vec4(0.0); float ws = 0.0;
      for(int i=-7;i<=7;i++){
        float fi = float(i);
        float w = exp(-fi*fi/24.0);
        sum += texture2D(tDiffuse, vUv + uDir*fi*b*1.6/uRes) * w; ws += w;
      }
      gl_FragColor = sum/ws;
    }`,
};

// Final grade: gentle saturation, vignette, film grain. Runs after tonemapping.
const Grade = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uRes: { value: new THREE.Vector2(1, 1) },
    uVignette: { value: 0.32 },
  },
  vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float uTime, uVignette; uniform vec2 uRes;
    varying vec2 vUv;
    float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233)))*43758.5453); }
    void main(){
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      float l = dot(c, vec3(0.2126,0.7152,0.0722));
      c = mix(vec3(l), c, 1.12);                 // a touch more colour
      c = c*c*(3.0-2.0*c)*0.25 + c*0.75;          // soft S-curve
      vec2 q = vUv - 0.5; q.x *= uRes.x/uRes.y;
      float v = smoothstep(0.95, 0.25, length(q*vec2(0.85,1.0)));
      c *= mix(1.0 - uVignette, 1.0, v);
      c += (h(vUv*uRes + fract(uTime)*91.0) - 0.5) * 0.018;
      gl_FragColor = vec4(c, 1.0);
    }`,
};

export function makePost(renderer, scene, camera) {
  const size = renderer.getDrawingBufferSize(new THREE.Vector2());
  const rt = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: 4 });
  const composer = new EffectComposer(renderer, rt);
  composer.addPass(new RenderPass(scene, camera));
  const tsH = new ShaderPass(TiltShift); tsH.uniforms.uDir.value.set(1, 0);
  const tsV = new ShaderPass(TiltShift); tsV.uniforms.uDir.value.set(0, 1);
  composer.addPass(tsH); composer.addPass(tsV);
  const bloom = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), 0.28, 0.6, 0.92);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  const grade = new ShaderPass(Grade);
  composer.addPass(grade);

  function resize(w, h, pr) {
    composer.setPixelRatio(pr);
    composer.setSize(w, h);
    const W = w * pr, H = h * pr;
    for (const p of [tsH, tsV]) p.uniforms.uRes.value.set(W, H);
    grade.uniforms.uRes.value.set(W, H);
  }
  return {
    composer, resize,
    setTilt(on) { tsH.enabled = tsV.enabled = on; },
    setTiltAmount(a, band = 0.16) { for (const p of [tsH, tsV]) { p.uniforms.uAmount.value = a; p.uniforms.uBand.value = band; } tsH.enabled = tsV.enabled = a > 0.01; },
    setFocus(y) { tsH.uniforms.uFocus.value = tsV.uniforms.uFocus.value = y; },
    tick(t) { grade.uniforms.uTime.value = t; },
  };
}
