// The input contract (docs/design.md). The game only ever sees these:
//   signals.traverse    −1..1  turn rate (+ = left / anticlockwise, like the A key)
//   signals.elevate     −1..1  elevation rate (+ = raise)
//   signals.elevateAbs  angle in radians, or null: for a lever on a potentiometer that reports
//                       an absolute position instead of a rate
//   events              'load' | 'fire' | 'start'
// Booth-operator / developer toggles travel on a separate channel (`ops`) so the crew's
// controls never mix with them: 'toggleView' | 'toggleAim' | 'toggleHud' | 'reset'.
//
// Keyboard and mouse map onto the contract here. A hardware adapter (Web Serial, later) calls
// `set('traverse', 0.42)` / `push('fire')` and nothing else in the game changes.
//
// Mouse drag is converted to a rate for the step it happened in (pixels ÷ dt), so it feels
// exactly like the style test's direct drag. That rate can exceed ±1 for a fast flick; that's
// the only place the ±1 range is not a hard limit.

// rad/s at full deflection: the game applies these; drag is scaled to match them
export const TRAVERSE_RATE = 0.5, ELEVATE_RATE = 0.3;
const DRAG_YAW = 0.003, DRAG_ELEV = 0.002; // radians per pixel of drag

const KEYMAP = {
  // held: [signal, value]
  KeyA: ['traverse', 1], ArrowLeft: ['traverse', 1],
  KeyD: ['traverse', -1], ArrowRight: ['traverse', -1],
  KeyW: ['elevate', 1], ArrowUp: ['elevate', 1],
  KeyS: ['elevate', -1], ArrowDown: ['elevate', -1],
};
const EVENTS = { Space: 'fire', KeyL: 'load', Digit1: 'load', Digit2: 'load', Digit3: 'load', Enter: 'start', NumpadEnter: 'start' };
const OPS = { KeyV: 'toggleView', Tab: 'toggleView', KeyG: 'toggleAim', KeyH: 'toggleHud', KeyR: 'reset' };

export function makeInput(canvas) {
  const signals = { traverse: 0, elevate: 0, elevateAbs: null };
  const events = [];
  const ops = [];
  const held = new Set();
  const external = { traverse: 0, elevate: 0, elevateAbs: null }; // set by hardware adapters
  let dragX = 0, dragY = 0;

  addEventListener('keydown', (e) => {
    if (EVENTS[e.code] || OPS[e.code] || KEYMAP[e.code]) e.preventDefault();
    if (e.repeat) return;
    if (KEYMAP[e.code]) held.add(e.code);
    if (EVENTS[e.code]) events.push(EVENTS[e.code]);
    if (OPS[e.code]) ops.push(OPS[e.code]);
  });
  addEventListener('keyup', (e) => held.delete(e.code));
  addEventListener('blur', () => held.clear());

  // drag to aim, click (no real movement) to fire
  let dragging = false, moved = 0, lastX = 0, lastY = 0;
  canvas.addEventListener('pointerdown', (e) => { dragging = true; moved = 0; lastX = e.clientX; lastY = e.clientY; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointerup', () => { dragging = false; if (moved < 5) events.push('fire'); });
  canvas.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const dx = e.clientX - lastX, dy = e.clientY - lastY;
    moved += Math.abs(dx) + Math.abs(dy);
    dragX += dx; dragY += dy;
    lastX = e.clientX; lastY = e.clientY;
  });

  const clamp1 = (v) => Math.max(-1, Math.min(1, v));
  return {
    signals,
    // call once per simulation step: folds keys, drag and external sources into `signals`
    poll(dt) {
      let tr = 0, el = 0;
      for (const code of held) { const [k, v] = KEYMAP[code]; if (k === 'traverse') tr += v; else el += v; }
      tr = clamp1(tr + external.traverse);
      el = clamp1(el + external.elevate);
      if (dt > 0) {
        tr += (-dragX * DRAG_YAW) / (TRAVERSE_RATE * dt);
        el += (-dragY * DRAG_ELEV) / (ELEVATE_RATE * dt);
      }
      dragX = dragY = 0;
      signals.traverse = tr;
      signals.elevate = el;
      signals.elevateAbs = external.elevateAbs;
      return signals;
    },
    drainEvents: () => events.splice(0),
    drainOps: () => ops.splice(0),
    // hardware adapter hooks
    push: (ev) => { if (ev === 'load' || ev === 'fire' || ev === 'start') events.push(ev); },
    set: (signal, value) => { if (signal in external) external[signal] = value; },
  };
}
