import * as THREE from 'three';

// One sky function used by the sky dome AND the water reflections,
// so the horizon always matches.
export const SKY_GLSL = `
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uHaze;
uniform vec3 uSunDir;
uniform vec3 uSunColor;

float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx)*0.1031); p3 += dot(p3,p3.yzx+33.33); return fract((p3.x+p3.y)*p3.z); }
float vnoise(vec2 p){
  vec2 i=floor(p), f=fract(p); vec2 u=f*f*(3.0-2.0*f);
  return mix(mix(hash12(i),hash12(i+vec2(1,0)),u.x), mix(hash12(i+vec2(0,1)),hash12(i+vec2(1,1)),u.x), u.y);
}
float fbm(vec2 p){ float s=0.0, a=0.5; for(int i=0;i<5;i++){ s+=a*vnoise(p); p=p*2.03+vec2(17.1,9.2); a*=0.5; } return s; }

vec3 skyColor(vec3 d, bool clouds){
  float y = d.y;
  float up = clamp(y,0.0,1.0);
  vec3 c = mix(uHorizon, uZenith, pow(up, 0.5));
  // warm band right at the horizon
  c = mix(c, uHaze, exp(-max(y,0.0)*40.0)*0.7);
  float s = max(dot(d, uSunDir), 0.0);
  c += uSunColor * (pow(s, 6.0)*0.18 + pow(s, 48.0)*0.35);
  if(clouds && y > 0.0){
    vec2 cp = d.xz/(y+0.12) * 0.55;
    float n = fbm(cp + vec2(3.0, 1.0));
    float cov = smoothstep(0.52, 0.78, n) * smoothstep(0.0, 0.12, y);
    float lit = 0.75 + 0.35*smoothstep(0.5,0.9,fbm(cp*1.7 - uSunDir.xz*0.4));
    vec3 cloudCol = mix(uHaze*0.95, vec3(1.0,0.98,0.95)*1.15, lit);
    c = mix(c, cloudCol, cov*0.85);
  }
  if(y < 0.0) c = mix(uHaze, uHaze*0.82, clamp(-y*3.0,0.0,1.0));
  return c;
}
`;

export function skyUniforms(sunDir) {
  return {
    uZenith: { value: new THREE.Color('#2f78c8') },
    uHorizon: { value: new THREE.Color('#9cc8ea') },
    uHaze: { value: new THREE.Color('#cfdde8') },
    uSunDir: { value: sunDir.clone().normalize() },
    uSunColor: { value: new THREE.Color('#ffd9a0') },
  };
}

export function makeSky(uniforms, withSun = true) {
  const mat = new THREE.ShaderMaterial({
    uniforms,
    side: THREE.BackSide,
    depthWrite: false,
    vertexShader: `
      varying vec3 vDir;
      void main(){
        vDir = normalize(position);
        vec4 p = projectionMatrix * modelViewMatrix * vec4(position,1.0);
        gl_Position = p.xyww;
      }`,
    fragmentShader: `
      ${SKY_GLSL}
      varying vec3 vDir;
      void main(){
        vec3 d = normalize(vDir);
        vec3 c = skyColor(d, true);
        ${withSun ? 'float s = max(dot(d,uSunDir),0.0); c += uSunColor*smoothstep(0.9993,0.9997,s)*6.0;' : ''}
        gl_FragColor = vec4(c,1.0);
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1000, 48, 24), mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;
  return mesh;
}
