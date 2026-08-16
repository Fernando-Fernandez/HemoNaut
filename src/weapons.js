/*
 * Weapon waves. [spec 5.1] There is no mouse aiming: steering sets the firing
 * lane, and every wave travels straight up the screen. Collision is evaluated
 * in screen space, never in projected depth trajectories [spec 5.4].
 */


let nextWaveId = 1;

class Wave {
  constructor(kind, x, y, viewH) {
    this.id = nextWaveId++;
    this.kind = kind;                     // 'ablation' | 'ultrasonic'
    this.cfg = WEAPON[kind];
    this.x = x;                           // the firing lane, fixed at launch
    this.y = y;
    this.prevY = y;
    this.startY = y;
    this.endY = viewH * WEAPON.topStop;   // [spec 5.2] terminates near the top
    this.dead = false;
    this.hits = new Set();
    this.age = 0;
  }

  /** 1 at launch, shrinking toward `shrinkTo` as the wave recedes [spec 5.2]. */
  get visualScale() {
    const span = Math.max(1, this.startY - this.endY);
    const t = clamp((this.startY - this.y) / span, 0, 1);
    return lerp(1, this.cfg.shrinkTo, t);
  }

  update(dt, viewH) {
    this.age += dt;
    this.prevY = this.y;
    this.y -= this.cfg.speed * viewH * dt;   // always upward [spec 5.1]
    if (this.y <= this.endY) this.dead = true;
  }

  /** [spec 5.4] Screen-space overlap against the swept vertical segment. */
  overlaps(entity) {
    if (this.hits.has(entity.id)) return false;
    const s = entity.screen;
    const reach = s.r + (this.cfg.width * 0.5) * this.visualScale;
    if (Math.abs(s.x - this.x) > reach) return false;
    const top = Math.min(this.y, this.prevY) - s.r;
    const bottom = Math.max(this.y, this.prevY) + s.r;
    return s.y >= top && s.y <= bottom;
  }

  render(ctx) {
    const s = this.visualScale;
    const w = this.cfg.width * s;
    ctx.save();
    ctx.translate(this.x, this.y);
    ctx.lineCap = 'round';

    if (this.kind === 'ablation') {
      // [spec 5.2] Three-arc Wi-Fi style wavefront.
      for (let i = 0; i < 3; i++) {
        const r = w * (0.5 + i * 0.42);
        const alpha = (0.95 - i * 0.24) * (0.55 + 0.45 * s);
        ctx.strokeStyle = `rgba(255, ${170 - i * 30}, ${110 - i * 20}, ${alpha})`;
        ctx.lineWidth = Math.max(1.2, w * 0.16 * (1 - i * 0.16));
        ctx.beginPath();
        ctx.arc(0, r * 0.5, r, Math.PI * 1.18, Math.PI * 1.82);
        ctx.stroke();
      }
      ctx.fillStyle = `rgba(255, 236, 190, ${0.85 * s})`;
      ctx.beginPath();
      ctx.arc(0, 0, Math.max(1, w * 0.1), 0, TAU);
      ctx.fill();
    } else {
      // [spec 5.3] Larger blue/cyan pulse.
      for (let i = 0; i < 3; i++) {
        const r = w * (0.5 + i * 0.4);
        const alpha = (0.85 - i * 0.2) * (0.55 + 0.45 * s);
        ctx.strokeStyle = `rgba(${90 + i * 30}, ${215 - i * 15}, 255, ${alpha})`;
        ctx.lineWidth = Math.max(1.4, w * 0.13 * (1 - i * 0.14));
        ctx.beginPath();
        ctx.arc(0, r * 0.45, r, Math.PI * 1.10, Math.PI * 1.90);
        ctx.stroke();
      }
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, w * 0.7);
      g.addColorStop(0, `rgba(190, 245, 255, ${0.5 * s})`);
      g.addColorStop(1, 'rgba(60, 160, 255, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 0, w * 0.7, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  }
}

/** [spec 5.1] Fixed-distance targeting marker that tracks the craft laterally. */
function renderMarker(ctx, ship, time, authorized) {
  const size = WEAPON.markerSize;
  const y = ship.y - WEAPON.markerLead;
  const pulse = 0.6 + 0.4 * Math.sin(time * 5);
  ctx.save();
  ctx.translate(ship.x, y);
  ctx.strokeStyle = authorized === 'hold'
    ? `rgba(255, 211, 77, ${0.5 + 0.4 * pulse})`
    : authorized === 'free'
      ? `rgba(93, 255, 192, ${0.55 + 0.4 * pulse})`
      : `rgba(200, 210, 220, ${0.28 + 0.2 * pulse})`;
  ctx.lineWidth = 1.6;
  const h = size / 2;
  const arm = size * 0.28;
  for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    ctx.beginPath();
    ctx.moveTo(sx * h, sy * h - sy * arm);
    ctx.lineTo(sx * h, sy * h);
    ctx.lineTo(sx * h - sx * arm, sy * h);
    ctx.stroke();
  }
  ctx.globalAlpha = 0.5;
  ctx.beginPath();
  ctx.moveTo(0, -h * 0.35);
  ctx.lineTo(0, h * 0.35);
  ctx.moveTo(-h * 0.35, 0);
  ctx.lineTo(h * 0.35, 0);
  ctx.stroke();
  ctx.restore();

  // Faint firing lane so the player can read the vertical corridor.
  ctx.save();
  ctx.globalAlpha = 0.10;
  const grad = ctx.createLinearGradient(0, y - size, 0, ctx.canvas.clientHeight * WEAPON.topStop);
  grad.addColorStop(0, 'rgba(255, 220, 200, 0.9)');
  grad.addColorStop(1, 'rgba(255, 120, 120, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(ship.x - 1.5, ctx.canvas.clientHeight * WEAPON.topStop, 3, y - ctx.canvas.clientHeight * WEAPON.topStop);
  ctx.restore();
}
