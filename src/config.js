/*
 * Tunable constants. Values quoted by the specification are marked `[spec]`
 * and should be changed only alongside the document.
 */

const FLOW = {
  normal: 0.48,       // [spec 4.3] simulation units
  boost: 0.76,        // [spec 4.3]
  slow: 0.24,         // [spec 4.3]
  treatment: 0.11,    // [spec 9.3] forward flow at the aneurysm
  steerAccel: 2.35,   // [spec 4.3] normalized units
  hudBase: 1.6,       // [spec 4.3] m/s displayed at normal flow
};

const VIEW = {
  depthK: 5.5,        // perspective falloff; scale(z) = 1 / (1 + z * depthK)
  radiusUnit: 0.66,   // near-plane lumen half-axes, as a fraction of w and h
  wallLayers: 30,
  wallSpeed: 1.85,    // [spec 3.3] wall cycle runs faster than literal flow
  pulseRate: 2.9,     // biological pulsation, Hz-ish
  curveSpanX: 0.62,   // vanishing-point swing, fraction of width
  curveSpanY: 0.30,   // vanishing-point swing, fraction of height
  lookAhead: 5.2,     // route units sampled between z = 0 and z = 1
  maxDpr: 2,          // [spec 11.4]
};

const FLIGHT = {
  topLimit: 0.30,     // [spec 4.2] ship cannot enter the top 30%
  bottomLimit: 0.86,  // [spec 4.2] lower visibility boundary
  shipZ: 0.02,
  radius: 0.052,      // hull collision radius, fraction of the near lumen radius
  drag: 0.0009,       // fraction of velocity left after 1s
  wallSafe: 0.66,     // fraction of the lumen radius the hull may reach
  inertiaGain: 0.95,  // [spec 4.4] centrifugal push toward the outside of a bend
  inertiaSmooth: 0.02,
  bankRate: 2.6,
  manualBank: 1.9,
};

const WEAPON = {
  ablation: {
    speed: 1.55,      // screen heights per second
    cooldown: 0.15,
    damage: 1,        // [spec 5.2]
    width: 34,
    pierce: false,
    shrinkTo: 0.34,   // [spec 5.2] visible size at the end of travel
    knockback: 1,
  },
  ultrasonic: {
    speed: 0.86,      // [spec 5.3] slower than the ablation wave
    cooldown: 1.15,   // [spec 5.3] longer cooldown
    damage: 1,        // [spec 5.3]
    width: 62,
    pierce: true,     // [spec 5.3] may hit several objects, once each
    shrinkTo: 0.46,
    knockback: 1.85,  // [spec 5.3] stronger knockback
  },
  topStop: 0.08,      // [spec 5.2] waves terminate at 8% of viewport height
  markerSize: 42,     // [spec 5.1]
  markerLead: 132,    // fixed pixel distance above the hull
};

/** [spec 5.5] Every object receives the same base impulse; mass never softens it. */
const KNOCKBACK = {
  lateral: 0.62,
  vertical: 0.46,
  depth: 0.55,
  spin: 5.4,
};

const DAMAGE_MULTIPLIER = 2; // [spec 7.1] the hull is half as durable

const TIMING = {
  slowFrom: 0.56,     // [spec 6.3]
  slowTo: 0.24,       // [spec 6.3]
  slowFactor: 0.17,   // [spec 6.3]
  rushFactor: 2.75,   // [spec 6.3]
};

const COLLISION = {
  effectLife: 0.68,   // [spec 7.3]
  sparks: 9,          // [spec 7.3]
  rings: 2,           // [spec 7.3]
  shake: 16,
};

const DISINTEGRATION = {
  fragments: 52,      // [spec 9.5]
  rings: 2,           // [spec 9.5]
  sparks: 34,
  delay: 1.75,        // [spec 9.5] before the failure screen
};

const ROUTE = {
  length: 74,         // total route in simulation units
  millimetresPerUnit: 3.6,
  treatmentAt: 0.93,  // progress at which the aneurysm zone begins
  bifurcationAt: [0.34, 0.62],
};

/**
 * Collateral penalties are 9× the original prototype values, so destroying
 * healthy tissue outweighs the threats cleared around it: one white cell costs
 * more than an embolus is worth. "Do no harm" is the scoring pillar, not a
 * rounding error.
 */
const COLLATERAL_MULTIPLIER = 9;

const SCORE = {
  fibrin: 75,
  clot: 100,
  virus: 175,
  embolus: 250,
  plaque: 40,
  rbc: -10 * COLLATERAL_MULTIPLIER,       // -90
  platelet: -15 * COLLATERAL_MULTIPLIER,  // -135
  wbc: -35 * COLLATERAL_MULTIPLIER,       // -315
  wall: -500,         // [spec 8] vessel wall damaged
  deploy: 500,        // [spec 9.3]
};

/**
 * Bloodstream object catalogue.
 *   kind    — 'healthy' objects are obstacles, 'threat' objects are valid targets.
 *   travel  — [spec 6.2] base approach multiplier.
 *   radius  — normalized against the near lumen radius.
 *   impact  — hull damage before the global multiplier.
 */
const OBJECTS = {
  rbc:      { kind: 'healthy', label: 'RED BLOOD CELL',  hp: 1, radius: 0.082, travel: 0.98, impact: 4,  score: SCORE.rbc },
  wbc:      { kind: 'healthy', label: 'WHITE BLOOD CELL', hp: 1, radius: 0.125, travel: 0.92, impact: 8,  score: SCORE.wbc },
  platelet: { kind: 'healthy', label: 'PLATELET',        hp: 1, radius: 0.048, travel: 1.00, impact: 2,  score: SCORE.platelet },
  fibrin:   { kind: 'threat',  label: 'FIBRIN MESH',     hp: 1, radius: 0.108, travel: 0.64, impact: 9,  score: SCORE.fibrin },
  clot:     { kind: 'threat',  label: 'THROMBUS',        hp: 2, radius: 0.132, travel: 0.64, impact: 13, score: SCORE.clot },
  embolus:  { kind: 'threat',  label: 'EMBOLUS',         hp: 3, radius: 0.158, travel: 0.64, impact: 16, score: SCORE.embolus },
  plaque:   { kind: 'threat',  label: 'WALL PLAQUE',     hp: 3, radius: 0.140, travel: 0.48, impact: 14, score: SCORE.plaque },
  virus:    { kind: 'threat',  label: 'VIRION',          hp: 1, radius: 0.092, travel: 0.60, impact: 11, score: SCORE.virus },
};

const VIRUS = {
  turnAuthority: 0.42, // [spec 6.2] limited, so the virion stays avoidable
  maxLateral: 0.5,
};

const BLOCKAGE = {
  perEscape: 7,       // percent added when a threat slips past the craft
  decay: 1.1,         // percent recovered per second
  fail: 100,          // [spec 8] major artery blocked -> mission failure
};

const SPAWN = {
  baseInterval: 0.42,
  minInterval: 0.2,
  warmup: 6.0,        // [spec 9.1] readable density before the traffic ramps up
};
