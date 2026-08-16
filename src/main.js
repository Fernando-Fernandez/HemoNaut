/*
 * Bootstrap: canvas sizing, the fixed-order frame loop, and the overlay flow
 * between briefing, mission and results.
 */


const canvas = document.getElementById('scene');
const ctx = canvas.getContext('2d', { alpha: false });
const overlay = document.getElementById('overlay');
const cardBrief = document.getElementById('card-brief');
const cardResult = document.getElementById('card-result');
const touchLayer = document.getElementById('touch');

const input = new Input(canvas);
const audio = new AudioEngine();
const hud = new Hud();

input.onFirstGesture = () => audio.unlock();

const game = new Game({
  canvas, ctx, input, audio, hud,
  onFinish: (result) => showResult(result),
});

// ------------------------------------------------------------------ sizing

let sized = false;

/**
 * Layout can report a zero-sized canvas on the first pass in some embedded
 * browser hosts. A zero viewport divides through the whole simulation, so the
 * frame loop keeps re-measuring until it gets real dimensions.
 */
function resize() {
  const w = canvas.clientWidth || window.innerWidth || 0;
  const h = canvas.clientHeight || window.innerHeight || 0;
  if (w < 2 || h < 2) { sized = false; return; }

  const dpr = Math.min(window.devicePixelRatio || 1, VIEW.maxDpr); // [spec 11.4]
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  game.resize(w, h);
  sized = true;
}

window.addEventListener('resize', resize);
window.addEventListener('orientationchange', () => setTimeout(resize, 120));
if (window.ResizeObserver) new ResizeObserver(resize).observe(canvas);
resize();

// Touch controls only where they are actually useful. The HUD lifts its bottom
// row clear of the control strip when they are shown.
if (window.matchMedia('(pointer: coarse)').matches) {
  touchLayer.classList.remove('hidden');
  document.getElementById('hud').classList.add('touch-active');
}

// ------------------------------------------------------------------- flow

function startMission() {
  audio.unlock();
  overlay.classList.add('hidden');
  cardResult.classList.add('hidden');
  cardBrief.classList.add('hidden');
  game.start();
}

function showResult(result) {
  const title = document.getElementById('result-title');
  const sub = document.getElementById('result-sub');
  title.textContent = result.success ? 'PROCEDURE COMPLETE' : 'PROCEDURE FAILED';
  title.classList.toggle('fail', !result.success);
  sub.textContent = result.success
    ? 'Flow diverter deployed across the aneurysm neck. Patient stable.'
    : `${result.reason}. Craft lost in the arterial tree.`;

  document.getElementById('r-score').textContent = Math.round(result.score).toLocaleString('en-US');
  document.getElementById('r-integrity').textContent = `${result.integrity}%`;
  document.getElementById('r-threats').textContent = result.threats;
  // Collateral hits read in red alongside what they cost, so the damage to the
  // bioscore is legible without subtracting it from the total by hand. The two
  // numbers are separate elements: run together, "3 -540" reads as a
  // subtraction rather than as a count and a penalty.
  const collateralEl = document.getElementById('r-collateral');
  collateralEl.textContent = result.collateral;
  collateralEl.classList.toggle('bad', result.collateral > 0);
  if (result.collateral > 0) {
    const cost = document.createElement('span');
    cost.className = 'sub';
    cost.textContent = result.collateralPenalty.toLocaleString('en-US');
    collateralEl.appendChild(cost);
  }
  document.getElementById('r-route').textContent = `${result.progress}%`;
  document.getElementById('r-deploy').textContent = result.deployed ? 'SUCCESSFUL' : 'NOT DEPLOYED';

  cardBrief.classList.add('hidden');
  cardResult.classList.remove('hidden');
  overlay.classList.remove('hidden');
}

document.getElementById('btn-start').addEventListener('click', startMission);
document.getElementById('btn-restart').addEventListener('click', startMission);

// Enter / Space also work from the overlays.
window.addEventListener('keydown', (e) => {
  if (overlay.classList.contains('hidden')) return;
  if (e.code === 'Enter' || e.code === 'Space' || e.code === 'NumpadEnter') {
    e.preventDefault();
    startMission();
  }
});

// ------------------------------------------------------------------- loop

let last = performance.now();

function frame(now) {
  // [spec 11.4] Clamp the delta so a backgrounded tab cannot jump the sim.
  const dt = Math.min((now - last) / 1000, 1 / 24);
  last = now;

  if (!sized) { resize(); if (!sized) { requestAnimationFrame(frame); return; } }

  game.update(dt);
  game.render();
  input.endFrame();

  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
