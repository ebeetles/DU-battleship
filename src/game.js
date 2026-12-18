// Game rules: what a shot costs, what a hit or miss means, what the crew is told.
// (Round states arrive in the next step.)

// the style test's hand-placed damage: a couple of red pegs and a scatter of misses
export function dressDemo(fleet, prehit) {
  const bs = fleet.byName('battleship');
  if (prehit >= 0) for (let k = 0; k < Math.min(prehit, bs.holes.length); k++) fleet.placeRedPeg(bs, k, false);
  else fleet.placeRedPeg(bs, 2, false);
  fleet.placeRedPeg(fleet.byName('destroyer'), 1, false);
  for (const [i, j] of [[2, 8], [8, 2], [1, 6], [6, 1], [3, 0], [9, 5], [5, 9]]) fleet.spawnMissPeg(i, j);
}

export function makeGame(world, fleet, artillery, hud) {
  const racks = [true, true, true];

  function fire() {
    if (world.ov > 0.3) return;
    const k = racks.indexOf(true);
    if (k < 0) { hud.flashEmpty(); return; }
    racks[k] = false; hud.renderTubes(racks);
    artillery.launch();
  }
  function load() {
    const k = racks.indexOf(false);
    if (k < 0) return;
    racks[k] = true; hud.renderTubes(racks, k);
  }

  artillery.hooks.onHit = (s, lx, cell) => {
    hud.callout(`Hit!${cell ? ' ' + cell.name : ''}`, 'hit');
    fleet.pegHit(s, lx);
  };
  artillery.hooks.onMiss = (cell) => {
    if (!cell) { hud.callout('Miss — off the board', 'miss'); return; }
    fleet.pegMiss(cell);
    hud.callout(`Miss ${cell.name}`, 'miss');
  };
  fleet.hooks.onSunk = (s) => hud.callout(`You sunk the ${s.name}!`, 'sunk');

  hud.renderTubes(racks);
  return { racks, fire, load };
}
