/*
 * Transient visuals: localized collision effects, destruction debris, hull
 * disintegration, screen shake and the damage vignette.
 */


class Effects {
  constructor() { this.reset(); }

  reset() {
    this.impacts = [];
    this.sparks = [];
    this.debris = [];
    this.fragments = [];
    this.shake = 0;
    this.vignette = 0;
    this.flash = 0;
  }

  /** [spec 7.3] Localized collision effect at the actual contact point. */
  collision(x, y, severe) {
    this.impacts.push({
      x, y,
      age: 0,
      life: COLLISION.effectLife,
      severe,
      rings: COLLISION.rings,
    });
    for (let i = 0; i < COLLISION.sparks; i++) {
      const a = (i / COLLISION.sparks) * TAU + rand(0.4, -0.4);
      const speed = rand(360, 150);
      this.sparks.push({
        x, y,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        age: 0,
        life: rand(0.62, 0.34),
        color: severe ? '#ffb04d' : '#ff8fa0',
        size: rand(3.2, 1.4),
      });
    }
    this.shake = Math.min(COLLISION.shake * (severe ? 1.4 : 1), this.shake + COLLISION.shake * (severe ? 1.4 : 0.9));
    this.vignette = Math.min(1, this.vignette + (severe ? 0.85 : 0.5));
  }

  /** Destruction burst for a cleared threat or a damaged healthy cell. */
  burst(x, y, r, color, count = 14) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * TAU;
      const speed = rand(1, 0.25) * (60 + r * 5);
      this.debris.push({
        x, y,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed - 20,
        rot: Math.random() * TAU,
        spin: rand(9, -9),
        age: 0,
        life: rand(0.9, 0.45),
        size: rand(r * 0.34, r * 0.1),
        color,
      });
    }
    this.flash = Math.min(1, this.flash + 0.18);
  }

  /** [spec 9.5] Hull breakup: staggered fragments, sparks and energy rings. */
  disintegrate(x, y, r) {
    for (let i = 0; i < DISINTEGRATION.fragments; i++) {
      const a = (i / DISINTEGRATION.fragments) * TAU + rand(0.3, -0.3);
      const speed = rand(300, 60);
      this.fragments.push({
        x: x + Math.cos(a) * r * 0.4,
        y: y + Math.sin(a) * r * 0.4,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed - rand(60, 0),
        rot: Math.random() * TAU,
        spin: rand(12, -12),
        delay: (i / DISINTEGRATION.fragments) * 0.42 + rand(0.08, 0),
        age: 0,
        life: rand(1.7, 0.9),
        w: rand(r * 0.42, r * 0.12),
        h: rand(r * 0.26, r * 0.07),
      });
    }
    for (let i = 0; i < DISINTEGRATION.sparks; i++) {
      const a = Math.random() * TAU;
      const speed = rand(520, 140);
      this.sparks.push({
        x, y,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        age: 0,
        life: rand(1.1, 0.4),
        color: '#9fe8ff',
        size: rand(3.6, 1.2),
      });
    }
    this.impacts.push({ x, y, age: 0, life: 1.3, severe: true, rings: DISINTEGRATION.rings, big: true });
    this.shake = 26;
    this.vignette = 1;
  }

  update(dt) {
    this.shake = Math.max(0, this.shake - dt * 34);
    this.vignette = Math.max(0, this.vignette - dt * 1.35);
    this.flash = Math.max(0, this.flash - dt * 2.6);

    for (const e of this.impacts) e.age += dt;
    this.impacts = this.impacts.filter((e) => e.age < e.life);

    for (const s of this.sparks) {
      s.age += dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.vx *= Math.pow(0.12, dt);
      s.vy = s.vy * Math.pow(0.12, dt) + 260 * dt;
    }
    this.sparks = this.sparks.filter((s) => s.age < s.life);

    for (const d of this.debris) {
      d.age += dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.vx *= Math.pow(0.25, dt);
      d.vy = d.vy * Math.pow(0.25, dt) + 110 * dt;
      d.rot += d.spin * dt;
    }
    this.debris = this.debris.filter((d) => d.age < d.life);

    for (const f of this.fragments) {
      if (f.delay > 0) { f.delay -= dt; continue; }
      f.age += dt;
      f.x += f.vx * dt;
      f.y += f.vy * dt;
      f.vx *= Math.pow(0.4, dt);
      f.vy = f.vy * Math.pow(0.4, dt) + 190 * dt;
      f.rot += f.spin * dt;
    }
    this.fragments = this.fragments.filter((f) => f.delay > 0 || f.age < f.life);
  }

  render(ctx) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    for (const d of this.debris) {
      const t = 1 - d.age / d.life;
      ctx.globalAlpha = clamp(t, 0, 1) * 0.9;
      ctx.save();
      ctx.translate(d.x, d.y);
      ctx.rotate(d.rot);
      ctx.fillStyle = d.color;
      ctx.fillRect(-d.size / 2, -d.size / 2, d.size, d.size * 0.7);
      ctx.restore();
    }

    for (const e of this.impacts) {
      const t = e.age / e.life;
      const base = e.big ? 260 : 46;
      ctx.globalAlpha = (1 - t) * 0.85;
      const g = ctx.createRadialGradient(e.x, e.y, 0, e.x, e.y, base * (0.5 + t));
      const c = e.severe ? '255, 150, 60' : '255, 110, 130';
      g.addColorStop(0, `rgba(${c}, 0.85)`);
      g.addColorStop(1, `rgba(${c}, 0)`);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(e.x, e.y, base * (0.5 + t), 0, TAU);
      ctx.fill();

      for (let i = 0; i < e.rings; i++) {
        const rt = clamp(t * 1.25 - i * 0.22, 0, 1);
        if (rt <= 0 || rt >= 1) continue;
        ctx.globalAlpha = (1 - rt) * 0.8;
        ctx.strokeStyle = e.severe ? 'rgba(255, 200, 120, 0.9)' : 'rgba(255, 170, 190, 0.9)';
        ctx.lineWidth = (e.big ? 5 : 2.6) * (1 - rt) + 0.6;
        ctx.beginPath();
        ctx.arc(e.x, e.y, base * (0.35 + rt * 2.1), 0, TAU);
        ctx.stroke();
      }
    }

    for (const s of this.sparks) {
      const t = 1 - s.age / s.life;
      ctx.globalAlpha = clamp(t, 0, 1);
      ctx.strokeStyle = s.color;
      ctx.lineWidth = s.size * t + 0.4;
      ctx.beginPath();
      ctx.moveTo(s.x, s.y);
      ctx.lineTo(s.x - s.vx * 0.022, s.y - s.vy * 0.022);
      ctx.stroke();
    }
    ctx.restore();

    for (const f of this.fragments) {
      if (f.delay > 0) continue;
      const t = 1 - f.age / f.life;
      ctx.save();
      ctx.globalAlpha = clamp(t, 0, 1);
      ctx.translate(f.x, f.y);
      ctx.rotate(f.rot);
      ctx.scale(clamp(0.35 + t * 0.65, 0, 1), clamp(0.35 + t * 0.65, 0, 1));
      ctx.fillStyle = '#2c4757';
      ctx.strokeStyle = 'rgba(120, 225, 255, 0.7)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(-f.w / 2, -f.h / 2);
      ctx.lineTo(f.w / 2, -f.h / 2 + f.h * 0.2);
      ctx.lineTo(f.w / 2.4, f.h / 2);
      ctx.lineTo(-f.w / 2.1, f.h / 2.6);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }

  /** [spec 7.2] Global red damage vignette. */
  renderVignette(ctx, w, h) {
    if (this.flash > 0.01) {
      ctx.save();
      ctx.globalAlpha = this.flash * 0.16;
      ctx.fillStyle = '#ffd9b0';
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
    }
    if (this.vignette <= 0.01) return;
    const g = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.25, w / 2, h / 2, Math.max(w, h) * 0.72);
    g.addColorStop(0, 'rgba(255, 0, 20, 0)');
    g.addColorStop(1, `rgba(255, 10, 30, ${0.62 * clamp(this.vignette, 0, 1)})`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }

  shakeOffset() {
    if (this.shake <= 0) return { x: 0, y: 0 };
    return {
      x: rand(this.shake, -this.shake),
      y: rand(this.shake, -this.shake),
    };
  }
}
