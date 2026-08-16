/*
 * DOM-driven HUD. Text is kept out of the canvas so it stays crisp and
 * responsive at any pixel ratio.
 */

const $ = (id) => document.getElementById(id);

class Hud {
  constructor() {
    this.el = {
      root: $('hud'),
      integrityFill: $('integrity-fill'),
      integrityValue: $('integrity-value'),
      integrityBar: $('integrity-fill').parentElement,
      blockageFill: $('blockage-fill'),
      blockageValue: $('blockage-value'),
      objective: $('objective'),
      routeFill: $('route-fill'),
      routePct: $('route-pct'),
      routeRemaining: $('route-remaining'),
      score: $('score'),
      velocity: $('velocity'),
      depth: $('depth'),
      threats: $('threats'),
      scanName: $('scan-name'),
      scanRange: $('scan-range'),
      scanImpacts: $('scan-impacts'),
      scanAuth: $('scan-auth'),
      banners: $('banner-stack'),
    };
    this.banners = new Map();
    this.last = {};
  }

  show(visible) { this.el.root.classList.toggle('hidden', !visible); }

  #set(key, node, value) {
    if (this.last[key] === value) return;
    this.last[key] = value;
    node.textContent = value;
  }

  update(state) {
    const integrity = Math.round(state.integrity);
    this.el.integrityFill.style.width = `${Math.max(0, state.integrity)}%`;
    this.el.integrityBar.classList.toggle('low', state.integrity <= 30);
    this.#set('integrity', this.el.integrityValue, integrity);

    const blockage = Math.round(state.blockage);
    this.el.blockageFill.style.width = `${Math.max(0, Math.min(100, state.blockage))}%`;
    this.#set('blockage', this.el.blockageValue, blockage);

    this.#set('objective', this.el.objective, state.objective);
    this.el.objective.classList.toggle('urgent', !!state.objectiveUrgent);

    this.el.routeFill.style.width = `${state.progress * 100}%`;
    this.#set('routePct', this.el.routePct, Math.round(state.progress * 100));
    this.#set('routeRem', this.el.routeRemaining, Math.round(state.remainingMm));

    this.#set('score', this.el.score, state.score.toLocaleString('en-US'));
    this.#set('velocity', this.el.velocity, `${state.velocity.toFixed(2)} m/s`);
    this.#set('depth', this.el.depth, `${Math.round(state.depthMm)} mm`);
    this.#set('threats', this.el.threats, state.threatsCleared);

    const t = state.target;
    this.#set('scanName', this.el.scanName, t ? t.label : 'NO CONTACT');
    this.#set('scanRange', this.el.scanRange, t ? `${Math.round(t.range)} mm` : '--');
    this.#set('scanImpacts', this.el.scanImpacts, t ? (t.kind === 'threat' ? `${t.hp}` : 'N/A') : '--');

    const auth = t ? (t.kind === 'threat' ? 'WEAPONS FREE' : 'HOLD FIRE — HEALTHY TISSUE') : 'STANDBY';
    this.#set('scanAuth', this.el.scanAuth, auth);
    this.el.scanAuth.className = `scan-auth ${t ? (t.kind === 'threat' ? 'free' : 'hold') : ''}`;
  }

  /**
   * Show a transient banner. Repeating the same `key` refreshes its timer
   * instead of stacking duplicates.
   */
  banner(key, text, tone = 'info', duration = 2.2) {
    let entry = this.banners.get(key);
    if (!entry) {
      const node = document.createElement('div');
      node.className = `banner ${tone}`;
      this.el.banners.appendChild(node);
      entry = { node, timer: 0 };
      this.banners.set(key, entry);
    }
    entry.node.className = `banner ${tone}`;
    entry.node.textContent = text;
    entry.timer = duration;
  }

  tickBanners(dt) {
    for (const [key, entry] of this.banners) {
      entry.timer -= dt;
      if (entry.timer <= 0.4) entry.node.classList.add('fade');
      if (entry.timer <= 0) {
        entry.node.remove();
        this.banners.delete(key);
      }
    }
  }

  clearBanners() {
    for (const [, entry] of this.banners) entry.node.remove();
    this.banners.clear();
  }
}
