/* Small shared math helpers. No dependencies. */

const TAU = Math.PI * 2;

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const lerp = (a, b, t) => a + (b - a) * t;
const rand = (a = 1, b = 0) => b + Math.random() * (a - b);
const randSign = () => (Math.random() < 0.5 ? -1 : 1);
const pick = (list) => list[(Math.random() * list.length) | 0];

/**
 * Positive modulo. Required for depth wrapping: the raw `%` operator returns
 * negative results for negative accumulated offsets, which collapses the wall
 * layers after extended play (see specification 11.3).
 */
const wrap01 = (v) => ((v % 1) + 1) % 1;

/** Frame-rate independent exponential approach: `smoothing` is the fraction left after 1s. */
const approach = (current, target, smoothing, dt) =>
  target + (current - target) * Math.pow(smoothing, dt);

/** Cheap deterministic 1D value noise, used for organic wall irregularity. */
function noise1(x) {
  const i = Math.floor(x);
  const f = x - i;
  const u = f * f * (3 - 2 * f);
  return lerp(hash1(i), hash1(i + 1), u);
}

function hash1(n) {
  const s = Math.sin(n * 127.1) * 43758.5453;
  return s - Math.floor(s);
}

/** Weighted random selection. `entries` is an array of `[value, weight]`. */
function weighted(entries) {
  let total = 0;
  for (const e of entries) total += e[1];
  let roll = Math.random() * total;
  for (const e of entries) {
    roll -= e[1];
    if (roll <= 0) return e[0];
  }
  return entries[entries.length - 1][0];
}
