// Shared wave model: the GLSL in water.js and the JS here must match,
// so floating objects bob on the same surface the shader draws.
export const WAVES = [
  // dirX, dirZ, amplitude, wavelength
  [1.0, 0.35, 0.11, 17.0],
  [0.6, -1.0, 0.07, 9.5],
  [-0.4, 1.0, 0.05, 6.3],
  [1.0, -0.15, 0.035, 4.1],
  [-1.0, -0.6, 0.02, 2.7],
];
export const WAVE_SPEED = 0.6;

export function waveHeight(x, z, t) {
  let h = 0;
  for (let i = 0; i < WAVES.length; i++) {
    const [dx0, dz0, a, wl] = WAVES[i];
    const len = Math.hypot(dx0, dz0);
    const dx = dx0 / len, dz = dz0 / len;
    const k = (Math.PI * 2) / wl;
    const w = Math.sqrt(9.8 * k) * WAVE_SPEED;
    h += a * Math.sin(k * (dx * x + dz * z) + w * t + i * 1.7);
  }
  return h;
}

export const WAVES_GLSL = `
const int NW = ${WAVES.length};
uniform vec4 uWaves[NW];
float waveH(vec2 p, float t, out vec2 grad){
  float h = 0.0; grad = vec2(0.0);
  for(int i=0;i<NW;i++){
    vec2 d = normalize(uWaves[i].xy);
    float a = uWaves[i].z;
    float k = 6.2831853 / uWaves[i].w;
    float w = sqrt(9.8*k) * ${WAVE_SPEED.toFixed(3)};
    float f = k*dot(d,p) + w*t + float(i)*1.7;
    h += a*sin(f);
    grad += a*k*cos(f)*d;
  }
  return h;
}
`;
