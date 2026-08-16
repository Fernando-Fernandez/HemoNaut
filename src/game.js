/*
 * Mission orchestration: state machine, simulation step, collision resolution,
 * scoring and the render order.
 */


/** Depth `z = 1` reported as this many millimetres on the tactical scan. */
const TARGET_RANGE_MM = 64;

/** [spec 7.4] Repulsion field: reach as a multiple of contact range, and strength. */
const REPULSION_REACH = 2.6;
const REPULSION_FORCE = 3.4;

const DEBRIS_COLOR = {
  rbc: '#e04352', wbc: '#efe7f5', platelet: '#e8c866',
  fibrin: '#d6e2d8', clot: '#8d3038', embolus: '#b0a184',
  plaque: '#f0d385', virus: '#c88bff',
};

const STATE = {
  BRIEFING: 'briefing',
  FLYING: 'flying',
  TREATMENT: 'treatment',
  DEPLOYING: 'deploying',
  DISINTEGRATING: 'disintegrating',
  RESULT: 'result',
};

class Game {
  constructor({ canvas, ctx, input, audio, hud, onFinish }) {
    this.canvas = canvas;
    this.ctx = ctx;
    this.input = input;
    this.audio = audio;
    this.hud = hud;
    this.onFinish = onFinish;

    this.vessel = new Vessel();
    this.ship = new Ship();
    this.director = new Director();
    this.effects = new Effects();

    this.w = 0;
    this.h = 0;
    this.state = STATE.BRIEFING;
    this.reset();
  }

  /** [spec 12.20] A restart must leave nothing behind. */
  reset() {
    this.vessel.reset();
    this.ship.reset();
    this.director.reset();
    this.effects.reset();
    this.input.reset();
    this.hud.clearBanners();

    this.entities = [];
    this.waves = [];
    this.score = 0;
    this.threatsCleared = 0;
    this.collateral = 0;
    this.collateralPenalty = 0;   // running total, always <= 0
    this.blockage = 0;
    this.time = 0;
    this.cooldown = { ablation: 0, ultrasonic: 0 };
    this.wallPenaltyCd = 0;
    this.deathTimer = 0;
    this.deployTimer = 0;
    this.deployed = false;
    this.bifurcationsDone = 0;
    this.treatmentEntered = false;
    this.target = null;
    this.state = STATE.BRIEFING;
    if (this.w) this.ship.place(this.vessel);
  }

  start() {
    this.reset();
    this.state = STATE.FLYING;
    this.hud.show(true);
    this.hud.banner('brief', 'ENTERING INTERNAL CAROTID — HOLD FIRE ON HEALTHY TISSUE', 'info', 4);
  }

  resize(w, h) {
    const prevW = this.w;
    const prevH = this.h;
    this.w = w;
    this.h = h;
    this.vessel.resize(w, h);

    if (!this.ship.placed || prevW < 2 || prevH < 2) {
      this.ship.place(this.vessel);
    } else {
      // Carry the craft across proportionally, then keep it inside the bounds.
      this.ship.x = clamp((this.ship.x / prevW) * w, 0, w);
      this.ship.y = clamp((this.ship.y / prevH) * h, h * FLIGHT.topLimit, h * FLIGHT.bottomLimit);
    }
  }

  get running() {
    return this.state === STATE.FLYING || this.state === STATE.TREATMENT || this.state === STATE.DEPLOYING;
  }

  // ------------------------------------------------------------------ frame

  update(dt) {
    this.time += dt;
    this.vessel.refresh();

    if (this.state === STATE.BRIEFING || this.state === STATE.RESULT) {
      // Idle attract motion so the briefing sits over a living vessel.
      this.vessel.update(dt, FLOW.normal * 0.7);
      this.vessel.updateEvents(dt);
      this.effects.update(dt);
      return;
    }

    if (this.state === STATE.DISINTEGRATING) {
      this.#updateDisintegration(dt);
      return;
    }

    const flow = this.#flowSpeed();
    this.vessel.update(dt, flow);
    this.vessel.updateEvents(dt);
    this.#missionEvents();

    this.ship.update(dt, this.input, this.vessel, this.flowMode);
    this.#handleWall(dt);

    this.#handleWeapons(dt);

    const shipLumen = this.vessel.toLumen(this.ship.x, this.ship.y, FLIGHT.shipZ);
    for (const e of this.entities) e.update(dt, flow, this.vessel, shipLumen);

    this.#resolveWaveHits();
    this.#resolveShipHits(dt);
    this.#cullEntities(dt);

    this.director.update(dt, this.vessel.progress, this.entities, (e) => this.#spawn(e));

    this.effects.update(dt);
    this.#updateTarget();
    this.#updateHud(flow);
    this.hud.tickBanners(dt);

    if (this.state === STATE.DEPLOYING) this.#updateDeployment(dt);
    if (this.blockage >= BLOCKAGE.fail) this.#fail('MAJOR ARTERY BLOCKED');
  }

  #flowSpeed() {
    if (this.state === STATE.DEPLOYING) { this.flowMode = 'treatment'; return FLOW.treatment * 0.4; }
    if (this.state === STATE.TREATMENT) { this.flowMode = 'treatment'; return FLOW.treatment; }
    if (this.input.isHeld('boost')) { this.flowMode = 'boost'; return FLOW.boost; }
    if (this.input.isHeld('brake')) { this.flowMode = 'brake'; return FLOW.slow; }
    this.flowMode = 'normal';
    return FLOW.normal;
  }

  #spawn(entity) {
    this.entities.push(entity);
    if (entity.kind === 'threat' && this.director.firstSighting(entity.type)) {
      this.hud.banner(`sight-${entity.type}`, `THREAT DETECTED — ${entity.label}`, 'warn', 2.6);
      this.audio.warning();
    }
  }

  // ------------------------------------------------------------- mission

  #missionEvents() {
    const p = this.vessel.progress;

    for (let i = this.bifurcationsDone; i < ROUTE.bifurcationAt.length; i++) {
      if (p >= ROUTE.bifurcationAt[i]) {
        this.bifurcationsDone = i + 1;
        const side = Math.random() < 0.5 ? -1 : 1;
        this.vessel.startBifurcation(side);
        this.hud.banner('bifurcation', `BIFURCATION AHEAD — HOLD ${side > 0 ? 'RIGHT' : 'LEFT'} BRANCH`, 'warn', 3.4);
        this.audio.warning();
      }
    }

    if (!this.treatmentEntered && p >= ROUTE.treatmentAt) {
      this.treatmentEntered = true;
      this.state = STATE.TREATMENT;
      this.vessel.enterTreatmentZone();
      this.hud.banner('aneurysm', 'ANEURYSM NECK REACHED — PRESS F TO DEPLOY FLOW DIVERTER', 'good', 6);
      this.audio.warning();
    }
  }

  #updateDeployment(dt) {
    this.deployTimer += dt;
    if (this.deployTimer >= 2.1 && !this.deployed) {
      this.deployed = true;
      this.score += SCORE.deploy;
      this.audio.success();
      this.#finish(true);
    }
  }

  // ------------------------------------------------------------- weapons

  #handleWeapons(dt) {
    this.cooldown.ablation = Math.max(0, this.cooldown.ablation - dt);
    this.cooldown.ultrasonic = Math.max(0, this.cooldown.ultrasonic - dt);

    if (this.state === STATE.TREATMENT && this.input.consume('deploy')) {
      this.state = STATE.DEPLOYING;
      this.deployTimer = 0;
      this.hud.banner('deploy', 'DEPLOYING FLOW DIVERTER…', 'good', 3);
      this.audio.deploy();
    }

    if (this.state === STATE.DEPLOYING) return;

    if (this.input.isHeld('fire') && this.cooldown.ablation <= 0) {
      this.cooldown.ablation = WEAPON.ablation.cooldown;
      this.waves.push(new Wave('ablation', this.ship.x, this.ship.y - this.ship.radius(this.vessel) * 0.6, this.h));
      this.audio.fireAblation();
    }
    if (this.input.isHeld('pulse') && this.cooldown.ultrasonic <= 0) {
      this.cooldown.ultrasonic = WEAPON.ultrasonic.cooldown;
      this.waves.push(new Wave('ultrasonic', this.ship.x, this.ship.y - this.ship.radius(this.vessel) * 0.6, this.h));
      this.audio.firePulse();
    }

    for (const wave of this.waves) wave.update(dt, this.h);
  }

  #resolveWaveHits() {
    for (const wave of this.waves) {
      if (wave.dead) continue;
      for (const e of this.entities) {
        if (e.dead || e.screen.r < 0.8) continue;
        if (!wave.overlaps(e)) continue;

        wave.hits.add(e.id);                       // [spec 5.3] once per object
        const dir = Math.sign(e.screen.x - wave.x) || rand(1, -1);
        e.applyKnockback(dir, wave.cfg.knockback); // [spec 5.5] before hp is spent
        const destroyed = e.hit(wave.cfg.damage);

        if (destroyed) this.#onDestroyed(e);
        else this.audio.hitThreat();

        if (!wave.cfg.pierce) { wave.dead = true; break; }  // [spec 5.2]
      }
    }
    this.waves = this.waves.filter((w) => !w.dead);
  }

  #onDestroyed(e) {
    this.effects.burst(e.screen.x, e.screen.y, Math.max(6, e.screen.r), DEBRIS_COLOR[e.type] || '#ffffff');
    if (e.kind === 'threat') {
      this.score += e.def.score;
      this.threatsCleared++;
      this.audio.destroyThreat();
      this.hud.banner('cleared', `${e.label} CLEARED  +${e.def.score}`, 'good', 1.3);
    } else {
      // [spec 2.2 / 8] Collateral damage to healthy tissue costs bioscore.
      // Weapon fire never costs hull integrity: the hull is only harmed by
      // physical contact, so integrity always reads as a record of impacts.
      // (Diverges from spec 6.1, which also asks for an integrity penalty.)
      this.collateral++;
      this.collateralPenalty += e.def.score;
      this.score += e.def.score;
      this.audio.collateral();
      this.effects.vignette = Math.min(1, this.effects.vignette + 0.22);
      this.hud.banner('collateral', `COLLATERAL DAMAGE — ${e.label}  ${e.def.score}`, 'bad', 2);
    }
  }

  // ----------------------------------------------------------- collisions

  #resolveShipHits(dt) {
    const sr = this.ship.radius(this.vessel);
    for (const e of this.entities) {
      if (e.dead) continue;
      if (e.collideCd > 0) { e.collideCd -= dt; continue; }
      if (e.z > 0.2 || e.z < -0.1) continue;

      const dx = this.ship.x - e.screen.x;
      const dy = this.ship.y - e.screen.y;
      const dist = Math.hypot(dx, dy);
      const reach = sr + e.screen.r * 0.86;

      // [spec 7.4] A weak repulsion field parts healthy cells that pass close
      // to the hull. It thins the traffic without making contact impossible.
      if (e.kind === 'healthy' && dist < reach * REPULSION_REACH) {
        const push = (1 - dist / (reach * REPULSION_REACH)) * REPULSION_FORCE * dt;
        e.vx -= (dx / (dist || 1)) * push;
        e.vy -= (dy / (dist || 1)) * push;
      }

      if (dist > reach) continue;

      const nx = dx / (dist || 1);
      const ny = dy / (dist || 1);
      const severe = e.kind === 'threat';

      // [spec 7.2] Push the craft away from the contact point.
      const force = (severe ? 1.5 : 0.85) * this.vessel.unit * 1.15;
      this.ship.shove(nx, ny, force);

      // Momentum exchange: the object is pushed the other way [spec 2.4].
      e.vx -= nx * 0.55;
      e.vy -= ny * 0.4;
      e.vz += 0.42;
      e.spin += rand(6, -6);
      e.collideCd = 0.45;

      const contactX = this.ship.x - nx * sr * 0.9;
      const contactY = this.ship.y - ny * sr * 0.9;
      this.effects.collision(contactX, contactY, severe);
      this.audio.collisionAlarm(severe);

      this.#damageShip(e.def.impact * DAMAGE_MULTIPLIER);
      if (!this.running) return;
    }
  }

  #handleWall(dt) {
    this.wallPenaltyCd = Math.max(0, this.wallPenaltyCd - dt);
    if (!this.ship.wallContact) return;

    // [spec 4.2 / 8] Contact with the vessel wall is expensive. The score
    // penalty is the real deterrent; the integrity drain is survivable long
    // enough to steer back off the wall.
    this.#damageShip(5 * DAMAGE_MULTIPLIER * dt);
    this.effects.vignette = Math.min(1, this.effects.vignette + dt * 1.6);
    if (this.wallPenaltyCd <= 0) {
      this.wallPenaltyCd = 1.2;
      this.score += SCORE.wall;
      this.effects.collision(this.ship.x, this.ship.y, true);
      this.audio.wallScrape();
      this.hud.banner('wall', `VESSEL WALL DAMAGED  ${SCORE.wall}`, 'bad', 2);
    }
  }

  #damageShip(amount) {
    if (!this.running) return;
    if (this.ship.damage(amount)) this.#beginDisintegration();
  }

  #cullEntities(dt) {
    const kept = [];
    for (const e of this.entities) {
      if (!e.dead) { kept.push(e); continue; }
      if (e.escaped && e.kind === 'threat') {
        // [spec 8] Unhandled pathology accumulates toward an occlusion.
        this.blockage = Math.min(BLOCKAGE.fail, this.blockage + BLOCKAGE.perEscape);
        if (this.blockage > 55) this.hud.banner('occlusion', 'LUMEN OCCLUSION RISING — CLEAR THE PATHOLOGY', 'bad', 2.4);
      }
    }
    this.entities = kept;
    this.blockage = Math.max(0, this.blockage - BLOCKAGE.decay * dt);
  }

  // --------------------------------------------------------- target scan

  #updateTarget() {
    let best = null;
    let bestScore = Infinity;
    for (const e of this.entities) {
      if (e.screen.y > this.ship.y - 10) continue;             // must be up-lane
      if (e.screen.r < 2) continue;
      const lateral = Math.abs(e.screen.x - this.ship.x);
      if (lateral > e.screen.r + WEAPON.markerSize) continue;
      const rank = (this.ship.y - e.screen.y) + lateral * 1.6;
      if (rank < bestScore) { bestScore = rank; best = e; }
    }
    this.target = best
      ? { label: best.label, kind: best.kind, hp: best.hp, range: Math.max(0, best.z) * TARGET_RANGE_MM }
      : null;
  }

  // ---------------------------------------------------------------- end

  #beginDisintegration() {
    if (this.state === STATE.DISINTEGRATING || this.state === STATE.RESULT) return;
    // [spec 9.5] Input, weapons and further collisions stop; the vessel keeps
    // animating behind the breakup.
    this.state = STATE.DISINTEGRATING;
    this.deathTimer = 0;
    this.waves.length = 0;
    this.input.reset();
    this.hud.clearBanners();
    this.effects.disintegrate(this.ship.x, this.ship.y, this.ship.radius(this.vessel));
    this.audio.failure();
    this.failReason = this.failReason || 'HULL INTEGRITY LOST';
  }

  #updateDisintegration(dt) {
    this.deathTimer += dt;
    this.vessel.update(dt, FLOW.normal);   // vessel animation continues
    this.vessel.updateEvents(dt);
    const shipLumen = null;
    for (const e of this.entities) e.update(dt, FLOW.normal, this.vessel, shipLumen);
    this.entities = this.entities.filter((e) => !e.dead);
    this.effects.update(dt);
    this.hud.tickBanners(dt);
    if (this.deathTimer >= DISINTEGRATION.delay) this.#finish(false);
  }

  #fail(reason) {
    if (!this.running) return;
    this.failReason = reason;
    this.hud.banner('fail', reason, 'bad', 3);
    this.ship.integrity = 0;
    this.#beginDisintegration();
  }

  #finish(success) {
    if (this.state === STATE.RESULT) return;
    this.state = STATE.RESULT;
    this.hud.show(false);
    this.onFinish({
      success,
      reason: success ? null : (this.failReason || 'HULL INTEGRITY LOST'),
      score: this.score,
      integrity: Math.max(0, Math.round(this.ship.integrity)),
      threats: this.threatsCleared,
      collateral: this.collateral,
      collateralPenalty: this.collateralPenalty,
      progress: Math.round(this.vessel.progress * 100),
      deployed: this.deployed,
    });
  }

  // ------------------------------------------------------------------ hud

  #updateHud(flow) {
    let objective = 'NAVIGATE THE INTERNAL CAROTID';
    let urgent = false;
    if (this.state === STATE.DEPLOYING) { objective = 'DEPLOYING FLOW DIVERTER'; urgent = true; }
    else if (this.state === STATE.TREATMENT) { objective = 'DEPLOY DEVICE — PRESS F'; urgent = true; }
    else if (this.vessel.progress > 0.75) objective = 'APPROACH THE ANEURYSM NECK';
    else if (this.vessel.progress > 0.3) objective = 'CLEAR PATHOLOGY — PRESERVE HEALTHY TISSUE';

    this.hud.update({
      integrity: this.ship.integrity,
      blockage: this.blockage,
      objective,
      objectiveUrgent: urgent,
      progress: this.vessel.progress,
      remainingMm: this.vessel.remainingMm,
      score: Math.round(this.score),
      velocity: hudVelocity(flow),
      depthMm: this.vessel.depthMm,
      threatsCleared: this.threatsCleared,
      target: this.target,
    });
  }

  // --------------------------------------------------------------- render

  render() {
    const ctx = this.ctx;
    const shake = this.effects.shakeOffset();

    ctx.save();
    ctx.translate(shake.x, shake.y);
    this.vessel.renderBackdrop(ctx);

    // Tissue bands and bloodstream objects share one far-to-near pass. Sorting
    // them together is what occludes objects the vessel is in front of: traffic
    // around a bend, or tucked behind a fold, is painted over by the nearer
    // wall instead of floating on top of it.
    const scene = this.vessel.collectBands([]);
    for (const e of this.entities) scene.push({ z: e.z, entity: e });
    scene.sort((a, b) => b.z - a.z);
    for (const item of scene) {
      if (item.entity) item.entity.render(ctx);
      else this.vessel.drawBand(ctx, item);
    }

    this.vessel.renderMarkers(ctx);

    if (this.state === STATE.DEPLOYING || this.deployed) this.#renderStent(ctx);

    if (this.running) {
      renderMarker(ctx, this.ship, this.time, this.target ? (this.target.kind === 'threat' ? 'free' : 'hold') : null);
      for (const wave of this.waves) wave.render(ctx);
      this.ship.render(ctx, this.vessel, this.time);
    }

    this.effects.render(ctx);
    ctx.restore();

    this.effects.renderVignette(ctx, this.w, this.h);
  }

  /** Flow-diverting stent expanding across the aneurysm neck [spec 9.3]. */
  #renderStent(ctx) {
    const t = clamp(this.deployTimer / 2.1, 0, 1);
    const z = 0.42;
    const a = this.vessel.axis(z);
    const rx = this.vessel.radiusX(z) * 0.72 * t;
    const ry = this.vessel.radiusY(z) * 0.72 * t;
    const r = Math.min(rx, ry);
    if (r < 2) return;
    ctx.save();
    ctx.globalAlpha = 0.55 + 0.45 * Math.sin(this.time * 8) * (1 - t);
    ctx.strokeStyle = 'rgba(150, 240, 255, 0.85)';
    ctx.lineWidth = Math.max(1, r * 0.02);
    ctx.translate(a.x, a.y);
    ctx.scale(1, ry / rx);
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.arc(0, 0, rx * (1 - i * 0.12), 0, TAU);
      ctx.stroke();
    }
    for (let i = 0; i < 16; i++) {
      const ang = (i / 16) * TAU;
      ctx.beginPath();
      ctx.moveTo(Math.cos(ang) * rx * 0.74, Math.sin(ang) * rx * 0.74);
      ctx.lineTo(Math.cos(ang + 0.4) * rx, Math.sin(ang + 0.4) * rx);
      ctx.stroke();
    }
    ctx.restore();
  }
}
