// The DOM HUD (markup and CSS live in index.html). Everything time-based is driven from
// simulation time so a still frame shows exactly what a player would see at that moment.
const $ = (id) => document.getElementById(id);
const DEG = 180 / Math.PI;

// rank insignia: chevrons for Cadet → Captain, a star for Admiral
function insignia(rank) {
  if (rank === 'Admiral') return '<svg viewBox="-50 -50 100 100"><path d="M0-40 11.8-16.2 38-12.4 19-5.9 23.5 32.4 0 20 -23.5 32.4 -19 -5.9 -38-12.4 -11.8-16.2Z" fill="#ffcf3f" stroke="#1d2a44" stroke-width="5" stroke-linejoin="round"/></svg>';
  const n = { Cadet: 1, Lieutenant: 2, Captain: 3 }[rank] || 1;
  let p = '';
  for (let i = 0; i < n; i++) { const y = -10 + (i - (n - 1) / 2) * 20; p += `<path d="M-30 ${y}L0 ${y + 16}L30 ${y}" />`; }
  return `<svg viewBox="-50 -50 100 100" fill="none" stroke="#ffcf3f" stroke-width="11" stroke-linecap="round" stroke-linejoin="round">${p}</svg>`;
}
const RANK_LINE = {
  Cadet: 'Good effort, sailor! Every admiral starts somewhere.',
  Lieutenant: 'Nice shooting, Lieutenant!',
  Captain: 'Sharp gunnery, Captain!',
  Admiral: 'Outstanding work, Admiral!',
};

export function makeHud(world) {
  const tape = $('tape');
  tape.innerHTML = Array.from({ length: 217 }, (_, n) => {
    const d = -360 + n * 5, major = d % 30 === 0, lbl = ((d % 360) + 360) % 360;
    return `<div class="tick ${major ? 'major' : ''}" style="left:${(d + 360) * 6}px">${major ? `<span>${String(lbl).padStart(3, '0')}</span>` : ''}</div>`;
  }).join('');
  if (world.STILL) document.body.classList.add('still');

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

  const calloutEl = $('callout');
  let calloutAt = -1e9;
  function callout(text, kind) {
    calloutEl.textContent = text;
    calloutEl.className = '';
    void calloutEl.offsetWidth;
    calloutEl.className = 'show ' + kind;
    calloutAt = world.t;
  }

  // only touch the DOM when something actually changed
  const memo = {};
  const put = (key, el, html) => { if (memo[key] !== html) { memo[key] = html; el.innerHTML = html; } };
  const cls = (el, c, on) => el.classList.toggle(c, !!on);

  const roles = [...document.querySelectorAll('.role')];
  function update(t, { gunState, cam, aimCell, game: v }) {
    // gun readouts
    $('elev').textContent = Math.round(gunState.elev * DEG) + '°';
    $('elevbar').style.height = (100 * (gunState.elev - gunState.minE) / (gunState.maxE - gunState.minE)).toFixed(1) + '%';
    $('target').textContent = aimCell ? aimCell.name : '—';
    const bearing = ((-cam.yaw * DEG) + 3600) % 360;
    tape.style.transform = `translateX(${-(bearing + 360) * 6}px)`;
    $('brg').textContent = String(Math.round(bearing) % 360).padStart(3, '0') + '°';

    document.body.dataset.state = v.state;

    // clock
    const secs = Math.ceil(v.timeLeft);
    $('clock').textContent = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
    cls($('timer'), 'hurry', v.state === 'play' && v.timeLeft <= 15);

    // shells
    $('reserve').textContent = Number.isFinite(v.reserve) ? `${v.reserve} LEFT` : '';
    cls($('tubes'), 'needload', v.needLoad);
    $('tubes-label').firstChild.textContent = v.needLoad ? 'LOAD! ' : 'SHELLS ';

    // fleet tracker
    put('fleet', $('fleetbox'), v.ships.map((s) =>
      `<div class="frow${s.sunk ? ' sunk' : ''}"><span>${s.name.replace('aircraft ', '').toUpperCase()}</span>` +
      Array.from({ length: s.holes }, (_, k) => `<i class="${k < s.filled ? 'hit' : ''}"></i>`).join('') +
      (s.sunk ? '<em>SUNK</em>' : '') + '</div>').join(''));

    // briefing facts come from the rules, not the markup
    put('bsub', $('bsub'), `<b>${v.total}</b> SHIPS · <b>${v.perRound}</b> SHELLS · <b>${Math.floor(v.playLen / 60)}:${String(Math.round(v.playLen % 60)).padStart(2, '0')}</b> ON THE CLOCK`);

    // briefing: headline → the three crew jobs light up in turn → 3, 2, 1
    if (v.state === 'briefing') {
      const f = v.t / v.brief;
      const phase = f < 0.22 ? 0 : f < 0.8 ? 1 : 2;
      $('brief').dataset.phase = phase;
      const active = phase === 1 ? Math.min(2, Math.floor((f - 0.22) / ((0.8 - 0.22) / 3))) : phase === 2 ? 3 : -1;
      roles.forEach((r, i) => { cls(r, 'on', i === active || active === 3); cls(r, 'lit', i <= active); });
      $('bhead').textContent = phase === 2 ? 'GET READY!' : 'ENEMY FLEET SPOTTED!';
      $('bcount').textContent = String(Math.max(1, Math.ceil(v.brief - v.t)));
    }

    // debrief card
    if (v.state === 'debrief' || v.state === 'over') {
      put('report', $('report-body'),
        `<div class="badge">${insignia(v.rank)}</div><div class="rank">${v.rank.toUpperCase()}</div>` +
        `<div class="line">${RANK_LINE[v.rank]}</div>` +
        `<div class="pts"><b>${v.score}</b> POINTS</div>` +
        `<div class="stats"><div><b>${v.sunk}<small>/${v.total}</small></b><span>SHIPS SUNK</span></div>` +
        `<div><b>${v.hits}</b><span>HITS</span></div>` +
        `<div><b>${v.shots}</b><span>SHELLS FIRED</span></div>` +
        `<div><b>${v.shots ? Math.round((100 * v.hits) / v.shots) : 0}<small>%</small></b><span>ON TARGET</span></div></div>`);
      cls($('report'), 'show', v.state === 'debrief' && v.t > 1.2);
      cls($('report'), 'canskip', v.canSkip);
    } else cls($('report'), 'show', false);

    // screen wipe between rounds
    const w = $('wipe');
    w.style.opacity = v.wipe.toFixed(3);
    w.style.visibility = v.wipe > 0 ? 'visible' : 'hidden';

    // in a still frame, freeze CSS animations at the moment they'd have reached
    if (world.STILL) {
      calloutEl.style.animationDelay = `${-(t - calloutAt)}s`;
      calloutEl.style.animationPlayState = 'paused';
    }
  }

  return { renderTubes, flashEmpty, callout, update };
}
