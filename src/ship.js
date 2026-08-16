/*
 * The microcatheter craft. Tracked in screen space because it always sits in
 * the near foreground [spec 3.1] and must never leave the visible area.
 */


/** Screw revolutions per second at normal flow. */
const SCREW_RPS = 2.6;
const SCREW_BLADES = 5;
/** Ghost copies trailing each blade, which read as rotational blur. */
const SCREW_BLUR = 3;

class Ship {
  constructor() { this.reset(); }

  reset() {
    this.x = 0;          // screen px, set on first frame
    this.y = 0;
    this.vx = 0;
    this.vy = 0;
    this.bank = 0;
    this.bankTarget = 0;
    this.pitch = 0;
    this.inertiaX = 0;
    this.inertiaY = 0;
    this.integrity = 100;
    this.alive = true;
    this.placed = false;
    this.thrust = 1;
    this.bob = Math.random() * TAU;
    this.hitFlash = 0;
    // Screw rotation is integrated rather than derived from wall-clock time, so
    // the blades visibly spin up under boost and coast down on the brake.
    this.screw = 0;
  }

  /** Hull radius in pixels. `unit` is guarded: a zero viewport must not divide. */
  radius(vessel) { return Math.max(1, vessel.unit) * FLIGHT.radius; }

  place(vessel) {
    this.x = vessel.w * 0.5;
    this.y = vessel.h * 0.66;
    this.placed = true;
  }

  update(dt, input, vessel, flowMode) {
    if (!this.placed) this.place(vessel);
    this.bob += dt * 2.3;
    this.hitFlash = Math.max(0, this.hitFlash - dt * 3.2);

    const unit = Math.max(1, vessel.unit);
    const accel = FLOW.steerAccel * unit;   // [spec 4.3] steering acceleration
    const axes = input.axes();
    this.vx += axes.x * accel * dt;
    this.vy += axes.y * accel * dt;

    this.#applyCurveInertia(dt, vessel);

    this.vx = approach(this.vx, 0, FLIGHT.drag, dt);
    this.vy = approach(this.vy, 0, FLIGHT.drag, dt);

    this.x += this.vx * dt;
    this.y += this.vy * dt;

    this.#constrain(vessel);

    // [spec 4.4] Bank follows both steering and the inertia the bend imposes.
    let bankTarget = axes.x * 0.52 + clamp(this.vx / (unit * 1.6), -1, 1) * 0.4;
    bankTarget += clamp(this.inertiaX / (unit * 0.9), -1, 1) * 0.45;
    if (input.isHeld('bankLeft')) bankTarget -= FLIGHT.manualBank * 0.42;
    if (input.isHeld('bankRight')) bankTarget += FLIGHT.manualBank * 0.42;
    this.bankTarget = clamp(bankTarget, -1.15, 1.15);
    this.bank = lerp(this.bank, this.bankTarget, 1 - Math.pow(0.0009, dt * FLIGHT.bankRate * 0.4));
    this.pitch = lerp(this.pitch, clamp(this.vy / (unit * 1.4), -1, 1), 1 - Math.pow(0.02, dt));

    this.thrust = lerp(this.thrust, flowMode === 'boost' ? 1.55 : flowMode === 'brake' ? 0.55 : 1, 1 - Math.pow(0.02, dt));
    this.screw += dt * SCREW_RPS * TAU * this.thrust;
  }

  /**
   * [spec 4.4] Centrifugal inertia toward the outside of the bend: the vessel
   * curving right pushes the craft left. Smoothed so it carries momentum
   * through a change of direction, and the player must counter-steer.
   */
  #applyCurveInertia(dt, vessel) {
    const ahead = vessel.sampleAt(0.55);
    const here = vessel.sampleAt(0.06);
    const bendX = ahead.x - here.x;
    const bendY = ahead.y - here.y;

    const targetX = -bendX * FLIGHT.inertiaGain * vessel.unit;
    const targetY = -bendY * FLIGHT.inertiaGain * vessel.unit;
    this.inertiaX = approach(this.inertiaX, targetX, FLIGHT.inertiaSmooth, dt);
    this.inertiaY = approach(this.inertiaY, targetY, FLIGHT.inertiaSmooth, dt);

    this.vx += this.inertiaX * dt;
    this.vy += this.inertiaY * dt;
  }

  /**
   * [spec 4.2] The craft is locked out of the top 30%, held above the lower
   * HUD edge, and kept inside the lumen. Screen bounds always win so the craft
   * stays visible even when collision and inertia forces combine.
   */
  #constrain(vessel) {
    const r = this.radius(vessel);

    // A non-finite position would freeze the craft off-screen for the rest of
    // the run; recover rather than render nothing.
    if (!Number.isFinite(this.x) || !Number.isFinite(this.y)) {
      this.place(vessel);
      this.vx = 0;
      this.vy = 0;
    }

    // Elliptical lumen boundary, evaluated in normalized units so the same test
    // works on any aspect ratio.
    const a = vessel.axis(FLIGHT.shipZ);
    const rx = Math.max(1, vessel.radiusX(FLIGHT.shipZ) * FLIGHT.wallSafe);
    const ry = Math.max(1, vessel.radiusY(FLIGHT.shipZ) * FLIGHT.wallSafe);
    const ux = (this.x - a.x) / rx;
    const uy = (this.y - a.y) / ry;
    const dist = Math.hypot(ux, uy);
    const hull = r / Math.min(rx, ry);      // hull radius in normalized units
    this.wallContact = false;
    if (dist > 1 - hull) {
      this.wallContact = dist > 1 - hull * 0.35;
      const k = (1 - hull) / (dist || 1);
      this.x = a.x + ux * k * rx;
      this.y = a.y + uy * k * ry;
      // Outward normal of the ellipse at the contact point.
      let nx = ux / rx;
      let ny = uy / ry;
      const nl = Math.hypot(nx, ny) || 1;
      nx /= nl;
      ny /= nl;
      const vn = this.vx * nx + this.vy * ny;
      if (vn > 0) { this.vx -= nx * vn * 1.35; this.vy -= ny * vn * 1.35; }
    }

    const top = vessel.h * FLIGHT.topLimit + r;
    const bottom = vessel.h * FLIGHT.bottomLimit - r;
    if (this.y < top) { this.y = top; if (this.vy < 0) this.vy *= -0.25; }
    if (this.y > bottom) { this.y = bottom; if (this.vy > 0) this.vy *= -0.25; }

    const left = r * 1.1;
    const right = vessel.w - r * 1.1;
    if (this.x < left) { this.x = left; if (this.vx < 0) this.vx *= -0.25; }
    if (this.x > right) { this.x = right; if (this.vx > 0) this.vx *= -0.25; }
  }

  /** [spec 7.2] An impact shoves the craft away from the contact point. */
  shove(nx, ny, force) {
    this.vx += nx * force;
    this.vy += ny * force;
    this.hitFlash = 1;
  }

  damage(amount) {
    this.integrity = Math.max(0, this.integrity - amount);
    return this.integrity <= 0;
  }

  // -------------------------------------------------------------- rendering

  render(ctx, vessel, time) {
    const r = this.radius(vessel);
    const scale = r / 26;
    ctx.save();
    ctx.translate(this.x, this.y + Math.sin(this.bob) * r * 0.06);
    ctx.rotate(this.bank * 0.30);
    ctx.scale(scale, scale * (1 - this.pitch * 0.06));

    this.#wake(ctx, time);
    this.#hull(ctx);
    this.#propellers(ctx);

    if (this.hitFlash > 0) {
      ctx.globalAlpha = this.hitFlash * 0.55;
      ctx.fillStyle = '#ff5468';
      ctx.beginPath();
      ctx.ellipse(0, 0, 34, 22, 0, 0, TAU);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    ctx.restore();
  }

  /** [spec 3.2] Rear three-quarter silhouette: tapering hull, deck, fins. */
  #hull(ctx) {
    // Rear fins first so the deck overlaps them.
    ctx.fillStyle = '#1b2b38';
    ctx.strokeStyle = '#4de0ff';
    ctx.lineWidth = 1.1;
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(s * 16, 2);
      ctx.lineTo(s * 33, -14);
      ctx.lineTo(s * 35, -4);
      ctx.lineTo(s * 19, 9);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    // Dorsal fin.
    ctx.beginPath();
    ctx.moveTo(-5, -6);
    ctx.lineTo(0, -24);
    ctx.lineTo(5, -6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Hull body, narrower at the top: it tapers away from the camera.
    const body = ctx.createLinearGradient(0, -14, 0, 16);
    body.addColorStop(0, '#5c7f93');
    body.addColorStop(0.45, '#2c4757');
    body.addColorStop(1, '#101c25');
    ctx.beginPath();
    ctx.moveTo(-21, 10);
    ctx.quadraticCurveTo(-24, -2, -12, -13);
    ctx.quadraticCurveTo(0, -18, 12, -13);
    ctx.quadraticCurveTo(24, -2, 21, 10);
    ctx.quadraticCurveTo(0, 17, -21, 10);
    ctx.closePath();
    ctx.fillStyle = body;
    ctx.fill();
    ctx.strokeStyle = '#6fe9ff';
    ctx.lineWidth = 1.3;
    ctx.stroke();

    // Rear deck plate.
    const deck = ctx.createLinearGradient(0, -10, 0, 6);
    deck.addColorStop(0, '#7fb6cc');
    deck.addColorStop(1, '#24404f');
    ctx.beginPath();
    ctx.moveTo(-13, 4);
    ctx.quadraticCurveTo(-15, -4, -7, -10);
    ctx.lineTo(7, -10);
    ctx.quadraticCurveTo(15, -4, 13, 4);
    ctx.closePath();
    ctx.fillStyle = deck;
    ctx.fill();
    ctx.strokeStyle = 'rgba(160, 240, 255, 0.7)';
    ctx.lineWidth = 0.8;
    ctx.stroke();

    // Deck detailing.
    ctx.strokeStyle = 'rgba(180, 245, 255, 0.35)';
    for (let i = -1; i <= 1; i++) {
      ctx.beginPath();
      ctx.moveTo(i * 6, -8);
      ctx.lineTo(i * 6, 3);
      ctx.stroke();
    }
  }

  /**
   * [spec 3.2] Twin ducted screws, seen head-on from astern. The pair
   * counter-rotate, as a real twin-screw boat's do to cancel torque.
   */
  #propellers(ctx) {
    for (const s of [-1, 1]) {
      const x = s * 9;
      const rad = 6.6;

      // Kort duct, and the dark water inside it.
      ctx.beginPath();
      ctx.ellipse(x, 9, rad, rad * 0.82, 0, 0, TAU);
      ctx.fillStyle = '#080f15';
      ctx.fill();

      ctx.save();
      ctx.translate(x, 9);
      ctx.scale(1, 0.82);          // the disc is foreshortened by the camera
      ctx.rotate(this.screw * s);  // counter-rotating pair

      this.#screwBlades(ctx, rad);

      // Hub cap.
      const hub = ctx.createRadialGradient(-0.6, -0.7, 0.2, 0, 0, 2.4);
      hub.addColorStop(0, '#9fd4e8');
      hub.addColorStop(1, '#25404e');
      ctx.fillStyle = hub;
      ctx.beginPath();
      ctx.arc(0, 0, 2.1, 0, TAU);
      ctx.fill();
      ctx.restore();

      // Duct rim, drawn last so the blade tips are clipped visually by it.
      ctx.beginPath();
      ctx.ellipse(x, 9, rad, rad * 0.82, 0, 0, TAU);
      ctx.strokeStyle = '#4a7d94';
      ctx.lineWidth = 1.4;
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(x, 9, rad - 1.1, (rad - 1.1) * 0.82, 0, 0, TAU);
      ctx.strokeStyle = 'rgba(150, 225, 255, 0.45)';
      ctx.lineWidth = 0.7;
      ctx.stroke();
    }
  }

  /** Skewed blades plus trailing ghosts, which read as rotational blur. */
  #screwBlades(ctx, rad) {
    const tip = rad - 1.3;
    for (let ghost = SCREW_BLUR; ghost >= 0; ghost--) {
      const lag = ghost * 0.13;
      const alpha = ghost === 0 ? 0.95 : 0.16 / ghost;
      ctx.fillStyle = `rgba(176, 214, 232, ${alpha})`;
      ctx.strokeStyle = `rgba(226, 248, 255, ${alpha * 0.5})`;
      ctx.lineWidth = 0.5;
      for (let i = 0; i < SCREW_BLADES; i++) {
        const a = (i / SCREW_BLADES) * TAU - lag;
        ctx.save();
        ctx.rotate(a);
        // A scimitar blade: wide at the tip, swept back toward the hub.
        ctx.beginPath();
        ctx.moveTo(1.6, -0.5);
        ctx.quadraticCurveTo(tip * 0.62, -2.5, tip, -1.5);
        ctx.quadraticCurveTo(tip * 0.96, 0.9, tip * 0.72, 1.7);
        ctx.quadraticCurveTo(tip * 0.4, 2.2, 1.5, 1.1);
        ctx.closePath();
        ctx.fill();
        if (ghost === 0) ctx.stroke();
        ctx.restore();
      }
    }
  }

  /**
   * [spec 3.2] Propeller wake trailing toward the camera: a churned column of
   * water behind each screw, threaded with cavitation bubbles. Water, not
   * flame — it is pale and translucent rather than luminous, and it swirls
   * with the screw instead of flickering.
   */
  #wake(ctx, time) {
    const len = 22 * this.thrust;
    for (const s of [-1, 1]) {
      const x = s * 9;

      // Churned column.
      const g = ctx.createLinearGradient(x, 10, x, 10 + len);
      g.addColorStop(0, 'rgba(206, 238, 250, 0.46)');
      g.addColorStop(0.45, 'rgba(150, 202, 226, 0.22)');
      g.addColorStop(1, 'rgba(110, 170, 200, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(x - 5.4, 10);
      ctx.quadraticCurveTo(x - 3.4, 10 + len * 0.7, x - 1.4, 10 + len);
      ctx.lineTo(x + 1.4, 10 + len);
      ctx.quadraticCurveTo(x + 3.4, 10 + len * 0.7, x + 5.4, 10);
      ctx.closePath();
      ctx.fill();

      // Helical vortex shed by the blades, twisting the way the screw turns.
      ctx.strokeStyle = 'rgba(222, 248, 255, 0.40)';
      ctx.lineWidth = 0.85;
      for (let i = 0; i < 2; i++) {
        ctx.beginPath();
        for (let t = 0; t <= 10; t++) {
          const p = t / 10;
          const py = 10 + len * p;
          const swirl = Math.sin(this.screw * s * 0.5 - p * 5.5 + i * Math.PI) * 4.4 * (1 - p * 0.55);
          const px = x + swirl;
          t ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
        }
        ctx.stroke();
      }

      // Cavitation bubbles streaming aft.
      ctx.fillStyle = 'rgba(232, 250, 255, 0.42)';
      for (let i = 0; i < 5; i++) {
        const p = ((time * 0.85 * this.thrust + i * 0.2 + (s + 1) * 0.07) % 1);
        const py = 10 + len * p;
        const px = x + Math.sin(p * 7 + i * 2 + s) * 3.6 * (1 - p * 0.4);
        const rr = (0.55 + 0.9 * p) * (1 - p * 0.5);
        ctx.globalAlpha = (1 - p) * 0.7;
        ctx.beginPath();
        ctx.arc(px, py, rr, 0, TAU);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
  }
}

/** Displayed flow velocity for the HUD [spec 4.3]. */
function hudVelocity(flowSpeed) {
  return (flowSpeed / FLOW.normal) * FLOW.hudBase;
}
