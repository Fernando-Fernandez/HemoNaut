/*
 * Bloodstream objects: motion, the arcade timing window, and the per-type
 * rendering that lets the player tell healthy tissue from pathology at a
 * glance [spec 2.2].
 */


let nextId = 1;

class Entity {
  constructor(type, x, y, z, lane) {
    const def = OBJECTS[type];
    this.id = nextId++;
    this.type = type;
    this.def = def;
    this.kind = def.kind;
    this.label = def.label;
    this.hp = def.hp;
    this.maxHp = def.hp;
    this.radius = def.radius * rand(1.15, 0.85);
    this.x = x;
    this.y = y;
    this.z = z;
    this.lane = lane;              // 'top' | 'bottom'
    this.vx = 0;
    this.vy = 0;
    this.vz = 0;
    this.rot = Math.random() * TAU;
    this.spin = rand(1.1, -1.1);
    this.seed = Math.random() * 1000;
    this.wobble = Math.random() * TAU;
    this.hitFlash = 0;
    this.collideCd = 0;
    this.dead = false;
    this.escaped = false;
    this.hitBy = new Set();        // wave ids — [spec 5.3] one hit per pulse
    this.screen = { x: 0, y: 0, r: 0, scale: 1 };
  }

  /**
   * [spec 6.3] Only pathological objects that entered through the top lane use
   * the slowdown / rush sequence. Healthy traffic always advances normally.
   */
  timingFactor() {
    if (this.kind !== 'threat' || this.lane !== 'top') return 1;
    if (this.z < TIMING.slowTo) return TIMING.rushFactor;
    if (this.z < TIMING.slowFrom) return TIMING.slowFactor;
    return 1;
  }

  get rushing() {
    return this.kind === 'threat' && this.lane === 'top' && this.z < TIMING.slowTo;
  }

  update(dt, flow, vessel, shipLumen) {
    this.wobble += dt * 1.7;

    if (this.type === 'virus') this.#home(dt, shipLumen);

    // Knockback velocities decay but keep moving the object [spec 5.5].
    this.z += this.vz * dt;
    this.vz *= Math.pow(0.34, dt);

    this.z -= flow * this.def.travel * this.timingFactor() * dt;

    this.x += this.vx * dt;
    this.y += this.vy * dt;
    this.vx *= Math.pow(0.22, dt);
    this.vy *= Math.pow(0.22, dt);

    // Plaque clings to the wall; everything else drifts gently in the lumen.
    if (this.type === 'plaque') {
      const len = Math.hypot(this.x, this.y) || 1;
      const target = 0.9 - this.radius * 0.5;
      this.x = lerp(this.x, (this.x / len) * target, 1 - Math.pow(0.2, dt));
      this.y = lerp(this.y, (this.y / len) * target, 1 - Math.pow(0.2, dt));
    } else {
      this.x += Math.sin(this.wobble + this.seed) * 0.035 * dt;
      this.y += Math.cos(this.wobble * 0.8 + this.seed) * 0.03 * dt;
      const len = Math.hypot(this.x, this.y);
      const limit = 1.02 - this.radius * 0.4;
      if (len > limit) { this.x *= limit / len; this.y *= limit / len; }
    }

    this.rot += this.spin * dt;
    this.spin *= Math.pow(0.55, dt);
    this.hitFlash = Math.max(0, this.hitFlash - dt * 4);

    const p = vessel.project(this.x, this.y, this.z);
    this.screen.x = p.x;
    this.screen.y = p.y;
    this.screen.scale = p.scale;
    this.screen.r = this.radius * vessel.unit * p.scale;

    if (this.z < -0.09) { this.dead = true; this.escaped = true; }
    if (this.z > 1.45) this.dead = true;
  }

  /** [spec 6.2] Gradual homing with limited turning authority. */
  #home(dt, shipLumen) {
    if (!shipLumen) return;
    const dx = shipLumen.x - this.x;
    const dy = shipLumen.y - this.y;
    const len = Math.hypot(dx, dy) || 1;
    const authority = VIRUS.turnAuthority * clamp(1 - this.z * 0.4, 0.3, 1);
    this.vx = clamp(this.vx + (dx / len) * authority * dt, -VIRUS.maxLateral, VIRUS.maxLateral);
    this.vy = clamp(this.vy + (dy / len) * authority * dt, -VIRUS.maxLateral, VIRUS.maxLateral);
  }

  /**
   * [spec 5.5] Equal base impulse for every object regardless of apparent mass;
   * durability comes from hit points alone.
   */
  applyKnockback(dirX, strength) {
    this.vx += dirX * KNOCKBACK.lateral * strength;
    this.vy -= KNOCKBACK.vertical * strength;
    this.vz += KNOCKBACK.depth * strength;   // pushed back up-vessel, so it shrinks
    this.spin += randSign() * KNOCKBACK.spin * strength * rand(1.2, 0.6);
    this.hitFlash = 1;
  }

  hit(damage) {
    this.hp -= damage;
    if (this.hp <= 0) { this.dead = true; return true; }
    return false;
  }

  // -------------------------------------------------------------- rendering

  render(ctx) {
    const { x, y, r } = this.screen;
    if (r < 0.7) return;
    if (x < -r * 2 || x > ctx.canvas.clientWidth + r * 2) return;

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(this.rot);

    switch (this.type) {
      case 'rbc': drawRbc(ctx, r); break;
      case 'wbc': drawWbc(ctx, r, this.seed); break;
      case 'platelet': drawPlatelet(ctx, r); break;
      case 'fibrin': drawFibrin(ctx, r, this.seed); break;
      case 'clot': drawClot(ctx, r, this.seed); break;
      case 'embolus': drawEmbolus(ctx, r, this.seed); break;
      case 'plaque': drawPlaque(ctx, r, this.seed); break;
      case 'virus': drawVirus(ctx, r, this.wobble); break;
    }

    if (this.hitFlash > 0) {
      ctx.globalAlpha = this.hitFlash * 0.8;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(0, 0, r * 1.02, 0, TAU);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    ctx.restore();

    // [spec 8] Remaining impacts on durable targets. Kept inside the object's
    // own silhouette so the pips are hidden along with it when the vessel wall
    // occludes the object, rather than floating over the tissue alone.
    if (this.kind === 'threat' && this.maxHp > 1 && r > 9) {
      ctx.save();
      ctx.translate(x, y - r * 0.72);
      ctx.fillStyle = 'rgba(255, 210, 90, 0.9)';
      for (let i = 0; i < this.maxHp; i++) {
        const w = Math.max(2.5, r * 0.16);
        const gap = w * 1.7;
        const px = (i - (this.maxHp - 1) / 2) * gap;
        ctx.globalAlpha = i < this.hp ? 0.95 : 0.22;
        ctx.fillRect(px - w / 2, -w * 0.5, w, w * 0.9);
      }
      ctx.restore();
    }

    // [spec 6.3] Rush motion streaks — no dotted circles on slowed enemies.
    if (this.rushing && r > 4) {
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 140, 120, 0.45)';
      ctx.lineWidth = Math.max(1, r * 0.1);
      // Kept close to the body for the same reason as the impact pips.
      for (let i = 0; i < 3; i++) {
        const off = (i - 1) * r * 0.55;
        ctx.beginPath();
        ctx.moveTo(x + off, y - r * 0.7);
        ctx.lineTo(x + off, y - r * 1.5);
        ctx.stroke();
      }
      ctx.restore();
    }
  }
}

// ------------------------------------------------------------------ visuals

function drawRbc(ctx, r) {
  const g = ctx.createRadialGradient(0, 0, r * 0.1, 0, 0, r);
  g.addColorStop(0, '#6d0d14');
  g.addColorStop(0.42, '#c11f2c');
  g.addColorStop(0.85, '#e14352');
  g.addColorStop(1, '#8d1119');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.ellipse(0, 0, r, r * 0.92, 0, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 140, 150, 0.35)';
  ctx.lineWidth = Math.max(0.6, r * 0.06);
  ctx.beginPath();
  ctx.ellipse(0, 0, r * 0.94, r * 0.86, 0, 0, TAU);
  ctx.stroke();
  ctx.fillStyle = 'rgba(255, 190, 190, 0.18)';
  ctx.beginPath();
  ctx.ellipse(-r * 0.3, -r * 0.32, r * 0.26, r * 0.18, -0.6, 0, TAU);
  ctx.fill();
}

function drawWbc(ctx, r, seed) {
  ctx.fillStyle = 'rgba(240, 236, 250, 0.94)';
  ctx.beginPath();
  for (let i = 0; i <= 26; i++) {
    const a = (i / 26) * TAU;
    const rr = r * (1 + 0.09 * Math.sin(a * 5 + seed) + 0.05 * Math.sin(a * 9 - seed));
    const px = Math.cos(a) * rr;
    const py = Math.sin(a) * rr;
    i ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(150, 130, 190, 0.7)';
  ctx.lineWidth = Math.max(0.7, r * 0.06);
  ctx.stroke();
  // Lobed nucleus.
  ctx.fillStyle = 'rgba(122, 92, 178, 0.68)';
  for (let i = 0; i < 3; i++) {
    const a = seed + i * 2.1;
    ctx.beginPath();
    ctx.arc(Math.cos(a) * r * 0.3, Math.sin(a) * r * 0.3, r * 0.3, 0, TAU);
    ctx.fill();
  }
}

function drawPlatelet(ctx, r) {
  ctx.fillStyle = '#e8c866';
  ctx.beginPath();
  ctx.moveTo(r, 0);
  ctx.lineTo(r * 0.2, r * 0.75);
  ctx.lineTo(-r * 0.85, r * 0.35);
  ctx.lineTo(-r * 0.55, -r * 0.7);
  ctx.lineTo(r * 0.35, -r * 0.6);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 240, 190, 0.6)';
  ctx.lineWidth = Math.max(0.5, r * 0.09);
  ctx.stroke();
}

function drawFibrin(ctx, r, seed) {
  ctx.strokeStyle = 'rgba(214, 226, 216, 0.85)';
  ctx.lineWidth = Math.max(0.8, r * 0.11);
  ctx.lineCap = 'round';
  const strands = 7;
  for (let i = 0; i < strands; i++) {
    const a = (i / strands) * TAU + hash1(seed + i) * 0.6;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    ctx.quadraticCurveTo(
      Math.cos(a + 0.9) * r * 0.25, Math.sin(a + 0.9) * r * 0.25,
      Math.cos(a + Math.PI + 0.35) * r, Math.sin(a + Math.PI + 0.35) * r,
    );
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(180, 200, 190, 0.55)';
  ctx.lineWidth = Math.max(0.6, r * 0.07);
  for (let ring = 1; ring <= 2; ring++) {
    ctx.beginPath();
    for (let i = 0; i <= strands; i++) {
      const a = (i / strands) * TAU;
      const rr = r * (ring / 2.6) * (1 + 0.2 * Math.sin(a * 3 + seed));
      const px = Math.cos(a) * rr;
      const py = Math.sin(a) * rr;
      i ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
    }
    ctx.closePath();
    ctx.stroke();
  }
}

function drawClot(ctx, r, seed) {
  ctx.beginPath();
  for (let i = 0; i <= 22; i++) {
    const a = (i / 22) * TAU;
    const rr = r * (0.82 + 0.3 * hash1(seed + i * 3.7) + 0.1 * Math.sin(a * 4 + seed));
    const px = Math.cos(a) * rr;
    const py = Math.sin(a) * rr;
    i ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
  }
  ctx.closePath();
  const g = ctx.createRadialGradient(-r * 0.3, -r * 0.3, r * 0.1, 0, 0, r);
  g.addColorStop(0, '#8d3038');
  g.addColorStop(0.6, '#4a1219');
  g.addColorStop(1, '#25060b');
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = 'rgba(190, 70, 80, 0.6)';
  ctx.lineWidth = Math.max(0.7, r * 0.07);
  ctx.stroke();
  ctx.fillStyle = 'rgba(20, 2, 6, 0.7)';
  for (let i = 0; i < 5; i++) {
    const a = seed * 1.3 + i * 1.27;
    const d = r * (0.2 + 0.42 * hash1(seed + i));
    ctx.beginPath();
    ctx.arc(Math.cos(a) * d, Math.sin(a) * d, r * 0.16, 0, TAU);
    ctx.fill();
  }
}

function drawEmbolus(ctx, r, seed) {
  ctx.beginPath();
  for (let i = 0; i <= 26; i++) {
    const a = (i / 26) * TAU;
    const rr = r * (0.86 + 0.22 * hash1(seed * 2 + i * 2.3));
    const px = Math.cos(a) * rr;
    const py = Math.sin(a) * rr * 0.9;
    i ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
  }
  ctx.closePath();
  const g = ctx.createRadialGradient(-r * 0.35, -r * 0.35, r * 0.1, 0, 0, r);
  g.addColorStop(0, '#b0a184');
  g.addColorStop(0.55, '#6e5f46');
  g.addColorStop(1, '#2e2517');
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 190, 110, 0.55)';
  ctx.lineWidth = Math.max(1, r * 0.08);
  ctx.stroke();
  // Fissures.
  ctx.strokeStyle = 'rgba(24, 16, 8, 0.75)';
  ctx.lineWidth = Math.max(0.7, r * 0.06);
  for (let i = 0; i < 4; i++) {
    const a = seed + i * 1.6;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * r * 0.9, Math.sin(a) * r * 0.8);
    ctx.lineTo(Math.cos(a + 0.5) * r * 0.15, Math.sin(a + 0.5) * r * 0.15);
    ctx.stroke();
  }
}

function drawPlaque(ctx, r, seed) {
  ctx.beginPath();
  for (let i = 0; i <= 20; i++) {
    const a = (i / 20) * TAU;
    const rr = r * (0.7 + 0.4 * hash1(seed + i * 5.1)) * (1 - 0.3 * Math.cos(a));
    const px = Math.cos(a) * rr;
    const py = Math.sin(a) * rr * 0.78;
    i ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
  }
  ctx.closePath();
  const g = ctx.createLinearGradient(-r, -r, r, r);
  g.addColorStop(0, '#f0d385');
  g.addColorStop(0.5, '#c39d3c');
  g.addColorStop(1, '#6d5216');
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = 'rgba(90, 30, 20, 0.7)';
  ctx.lineWidth = Math.max(0.8, r * 0.08);
  ctx.stroke();
  ctx.fillStyle = 'rgba(255, 245, 210, 0.35)';
  for (let i = 0; i < 6; i++) {
    const a = seed * 0.7 + i * 1.05;
    const d = r * 0.55 * hash1(seed + i * 2);
    ctx.beginPath();
    ctx.arc(Math.cos(a) * d, Math.sin(a) * d, r * 0.1, 0, TAU);
    ctx.fill();
  }
}

function drawVirus(ctx, r, wobble) {
  const spikes = 14;
  const body = r * 0.62;
  ctx.strokeStyle = '#c88bff';
  ctx.lineWidth = Math.max(0.8, r * 0.07);
  for (let i = 0; i < spikes; i++) {
    const a = (i / spikes) * TAU + Math.sin(wobble) * 0.05;
    const ox = Math.cos(a) * body;
    const oy = Math.sin(a) * body;
    const ex = Math.cos(a) * r;
    const ey = Math.sin(a) * r;
    ctx.beginPath();
    ctx.moveTo(ox, oy);
    ctx.lineTo(ex, ey);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(ex, ey, Math.max(0.8, r * 0.09), 0, TAU);
    ctx.fillStyle = '#e2b6ff';
    ctx.fill();
  }
  const g = ctx.createRadialGradient(-body * 0.3, -body * 0.3, body * 0.1, 0, 0, body);
  g.addColorStop(0, '#d9a4ff');
  g.addColorStop(0.55, '#8e3ce0');
  g.addColorStop(1, '#3d0b70');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, body, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = 'rgba(240, 200, 255, 0.7)';
  ctx.lineWidth = Math.max(0.6, r * 0.05);
  ctx.stroke();
}
