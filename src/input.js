// Keyboard and mouse. (Step 1 of the split: the listeners moved here unchanged.)
export function setupInput(canvas, h) {
  const keys = {};
  addEventListener('keydown', (e) => {
    if (e.repeat) return;
    keys[e.code] = true;
    if (e.code === 'Space') { e.preventDefault(); h.fire(); }
    if (e.code === 'KeyL' || e.code === 'Digit1' || e.code === 'Digit2' || e.code === 'Digit3') h.load();
    if (e.code === 'KeyV' || e.code === 'Tab') { e.preventDefault(); h.toggleView(); }
    if (e.code === 'KeyG') h.toggleAim();
    if (e.code === 'KeyH') document.body.classList.toggle('nohud');
    if (e.code === 'KeyR') location.reload();
  });
  addEventListener('keyup', (e) => { keys[e.code] = false; });
  let dragging = false, moved = 0, lastX = 0, lastY = 0;
  canvas.addEventListener('pointerdown', (e) => { dragging = true; moved = 0; lastX = e.clientX; lastY = e.clientY; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointerup', () => { dragging = false; if (moved < 5) h.fire(); });
  canvas.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    moved += Math.abs(e.clientX - lastX) + Math.abs(e.clientY - lastY);
    h.drag(e.clientX - lastX, e.clientY - lastY);
    lastX = e.clientX; lastY = e.clientY;
  });
  return keys;
}
