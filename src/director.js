/*
 * Traffic director. Chooses what enters the lumen and when, introducing the
 * pathological catalogue progressively over the route [spec 9.2] and starting
 * from a readable density rather than a collision swarm [spec 9.1].
 */


/** Route progress at which each pathological type is unlocked. */
const UNLOCK = {
  fibrin: 0.06,
  clot: 0.16,
  plaque: 0.28,
  virus: 0.42,
  embolus: 0.55,
};

class Director {
  constructor() { this.reset(); }

  reset() {
    this.timer = 0.9;
    this.elapsed = 0;
    this.announced = new Set();
    this.pendingAnnouncements = [];
  }

  update(dt, progress, entities, spawn) {
    this.elapsed += dt;

    // Density ramps with the route, then eases off inside the treatment zone.
    const warm = clamp(this.elapsed / SPAWN.warmup, 0.25, 1);
    const ramp = progress >= ROUTE.treatmentAt ? 0.3 : 0.8 + progress * 0.9;
    const interval = Math.max(SPAWN.minInterval, SPAWN.baseInterval / (warm * ramp));

    this.timer -= dt;
    if (this.timer > 0) return;
    this.timer = interval * rand(1.35, 0.7);

    if (entities.length > 46) return;   // [spec 11.4] keep the active set bounded

    const type = this.#choose(progress);
    spawn(this.#make(type, progress));

    // Healthy traffic occasionally arrives in small drifts.
    if (type === 'rbc' && Math.random() < 0.45) {
      const extra = 1 + ((Math.random() * 2) | 0);
      for (let i = 0; i < extra; i++) spawn(this.#make('rbc', progress));
    }
  }

  #choose(progress) {
    const table = [
      ['rbc', 46],
      ['platelet', 13],
      ['wbc', 7],
    ];
    if (progress >= UNLOCK.fibrin) table.push(['fibrin', 12 + progress * 6]);
    if (progress >= UNLOCK.clot) table.push(['clot', 9 + progress * 6]);
    if (progress >= UNLOCK.plaque) table.push(['plaque', 7 + progress * 4]);
    if (progress >= UNLOCK.virus) table.push(['virus', 8 + progress * 5]);
    if (progress >= UNLOCK.embolus) table.push(['embolus', 6 + progress * 4]);
    return weighted(table);
  }

  #make(type, progress) {
    // [spec 6.3 / 6.4] The entry lane decides whether the arcade timing window
    // applies at all. Plaque hugs the wall; platelets gather near the damaged
    // wall too [spec 6.1]; everything else fills the lumen evenly.
    const angle = Math.random() * TAU;
    const radial =
      type === 'plaque' ? rand(0.94, 0.78)
      : type === 'platelet' ? rand(0.92, 0.55)
      : Math.sqrt(Math.random()) * 0.86;
    const x = Math.cos(angle) * radial;
    const y = Math.sin(angle) * radial;
    const lane = y < 0 ? 'top' : 'bottom';
    const z = rand(1.18, 1.02);
    const e = new Entity(type, x, y, z, lane);
    // Slightly larger threats deeper into the route.
    if (e.kind === 'threat') e.radius *= 1 + progress * 0.12;
    return e;
  }

  /** Threat types the player has not been warned about yet. */
  firstSighting(type) {
    if (this.announced.has(type)) return false;
    this.announced.add(type);
    return true;
  }
}
