/*
 * The artery: route curvature, the perspective projection every object shares,
 * and the opaque layered tissue rendering.
 *
 * Coordinate model [spec 11.2]
 *   x, y  normalized lumen offsets, roughly [-1, 1] against the lumen radius
 *   z     depth, 1 at the vanishing point and 0 in the near foreground
 */


const WALL_SEGMENTS = 44;
const OUTER_EXPAND = 2.9; // how far past the lumen each tissue band is filled

class Vessel {
  constructor() {
    this.travel = 0;
    this.wallPhase = 0;
    this.time = 0;
    this.resize(1, 1);   // placeholder geometry until the canvas reports a size
    this.reset();
  }

  reset() {
    this.travel = 0;
    this.wallPhase = 0;
    this.time = 0;
    // Random phases so no two procedures follow the same route.
    this.seed = Math.random() * 1000;
    this.phase = [0, 1, 2, 3, 4, 5].map(() => Math.random() * TAU);
    this.bifurcation = null;
    this.aneurysm = { active: false, side: 1, strength: 0 };
    this.refresh();
  }

  /**
   * The lumen is elliptical in screen space so it fills any aspect ratio: on a
   * tall phone a circular tube would push most of the traffic off-screen.
   * `unit` is the smaller half-axis and sizes objects, keeping a red cell the
   * same fraction of the narrow dimension on every device.
   */
  resize(w, h) {
    this.w = w;
    this.h = h;
    this.unitX = w * VIEW.radiusUnit;
    this.unitY = h * VIEW.radiusUnit;
    this.unit = Math.min(this.unitX, this.unitY);
    this.horizon = h * 0.40;
  }

  update(dt, flow) {
    this.time += dt;
    this.travel += flow * dt;
    // [spec 3.3] The wall cycle runs faster than the literal flow speed.
    this.wallPhase = wrap01(this.wallPhase + flow * VIEW.wallSpeed * dt);
  }

  // ------------------------------------------------------------ route curve

  /**
   * Lumen centreline offset at route position `s`, in normalized lumen radii.
   * Layered sines of incommensurate periods guarantee the route keeps swapping
   * between bends and counter-bends [spec 3.4] and never settles.
   */
  curveAt(s) {
    const p = this.phase;
    const x =
      0.58 * Math.sin(s * 0.83 + p[0]) +
      0.34 * Math.sin(s * 0.37 + p[1]) +
      0.18 * Math.sin(s * 1.61 + p[2]);
    const y =
      0.42 * Math.sin(s * 0.71 + p[3]) +
      0.28 * Math.sin(s * 0.29 + p[4]) +
      0.14 * Math.sin(s * 1.33 + p[5]);
    return { x, y };
  }

  /** The future centreline at depth `z` [spec 3.4]. */
  sampleAt(z) {
    const c = this.curveAt(this.travel + z * VIEW.lookAhead);
    if (this.bifurcation) {
      // The route leans toward the healthy branch; the deflection grows with
      // depth so it reads as a fork ahead rather than a sideways jolt.
      const b = this.bifurcation;
      return { x: c.x + b.side * b.blend * 0.7 * z, y: c.y - b.blend * 0.12 * z };
    }
    return c;
  }

  /** Perspective scale. 1 in the near foreground, small at the vanishing point. */
  scale(z) { return 1 / (1 + Math.max(z, -0.06) * VIEW.depthK); }

  /**
   * Lateral warp applied to the centreline. Accumulated curvature grows faster
   * than depth, so a distant bend sweeps the vanishing point off to one side
   * instead of collapsing to the centre.
   */
  #warp(z) {
    const zz = clamp(z, 0, 1.3);
    return (zz * zz * (1 + VIEW.depthK)) / (1 + zz * VIEW.depthK);
  }

  /**
   * Cache the near-plane centreline once per frame — `axis()` runs for every
   * wall layer and every visible object.
   */
  refresh() { this.c0 = this.curveAt(this.travel); }

  /** Screen position of the lumen axis at depth `z`. */
  axis(z) {
    const c = this.sampleAt(z);
    const c0 = this.c0 || this.curveAt(this.travel);
    const warp = this.#warp(z);
    return {
      x: this.w * 0.5 + (c.x - c0.x) * VIEW.curveSpanX * this.w * warp,
      y: this.horizon + (c.y - c0.y) * VIEW.curveSpanY * this.h * warp,
    };
  }

  /** Project a lumen-space point to screen pixels. */
  project(x, y, z) {
    const s = this.scale(z);
    const a = this.axis(z);
    return { x: a.x + x * this.unitX * s, y: a.y + y * this.unitY * s, scale: s };
  }

  /** Inverse of `project` for the ship, which is tracked in screen space. */
  toLumen(px, py, z) {
    const s = this.scale(z);
    const a = this.axis(z);
    return { x: (px - a.x) / (this.unitX * s), y: (py - a.y) / (this.unitY * s) };
  }

  /** Lumen half-axes in screen pixels at depth `z`, including pulsation. */
  radiusX(z) { return this.unitX * this.scale(z) * this.#breath(z); }
  radiusY(z) { return this.unitY * this.scale(z) * this.#breath(z); }

  #breath(z) {
    // [spec 3.3] subtle biological pulsation travelling along the vessel
    return 1 + 0.055 * Math.sin(this.time * VIEW.pulseRate - z * 5.4) + 0.03 * Math.sin(this.time * 1.7 + z * 2.1);
  }

  /** Irregular per-angle lumen radius used for the wall silhouette. */
  #wallRadius(angle, layerSeed, z) {
    let r =
      1 +
      0.115 * Math.sin(angle * 3 + layerSeed) +
      0.082 * Math.sin(angle * 5 - layerSeed * 1.7) +
      0.048 * Math.sin(angle * 8 + layerSeed * 0.6) +
      0.03 * noise1(angle * 2.4 + layerSeed * 3.1);

    // Local endothelial ridges / pads: a couple of pronounced bulges per layer.
    for (let i = 0; i < 2; i++) {
      const at = (layerSeed * (1.7 + i) % TAU);
      let d = angle - at;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      r -= 0.16 * Math.exp(-(d * d) / 0.09) * (0.6 + 0.4 * Math.sin(layerSeed * 5 + i));
    }

    // Aneurysm sac: a large outward pouch on one side of the treatment zone.
    if (this.aneurysm.strength > 0) {
      const at = this.aneurysm.side > 0 ? 0.35 : Math.PI - 0.35;
      let d = angle - at;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      const depthWindow = Math.exp(-Math.pow((z - 0.42) / 0.30, 2));
      r += 0.85 * Math.exp(-(d * d) / 0.30) * depthWindow * this.aneurysm.strength;
    }
    return r;
  }

  // -------------------------------------------------------------- rendering

  /** Unlit tissue and the dark lumen ahead. Drawn before anything else. */
  renderBackdrop(ctx) {
    const { w, h } = this;

    ctx.fillStyle = '#0a0103';
    ctx.fillRect(0, 0, w, h);

    // The deep lumen ahead reads almost black; only the near tissue is lit.
    const far = this.axis(1);
    const glow = ctx.createRadialGradient(far.x, far.y, 0, far.x, far.y, Math.max(w, h) * 0.45);
    glow.addColorStop(0, 'rgba(26, 2, 7, 1)');
    glow.addColorStop(0.5, 'rgba(16, 1, 5, 0.85)');
    glow.addColorStop(1, 'rgba(6, 0, 2, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);
  }

  /**
   * The tissue bands as depth-sorted draw items. The caller merges these with
   * the bloodstream objects into a single far-to-near pass, so a band nearer
   * than an object paints over it — that is what hides traffic sitting outside
   * the lumen aperture, around a bend or behind a fold.
   */
  collectBands(out) {
    for (let i = 0; i < VIEW.wallLayers; i++) {
      // [spec 11.3] positive modulo — a raw `%` collapses after long play.
      const z = wrap01(i / VIEW.wallLayers - this.wallPhase);
      out.push({ z, seed: (i * 12.9898) % TAU });
    }
    return out;
  }

  drawBand(ctx, band) { this.#drawLayer(ctx, band.z, band.seed); }

  /**
   * Route guidance drawn after the depth pass. These are navigational markers
   * rather than scenery: burying them behind a fold would defeat the point.
   */
  renderMarkers(ctx) {
    if (this.bifurcation) this.#drawBifurcation(ctx);
    if (this.aneurysm.strength > 0.02) this.#drawAneurysmMarker(ctx);
  }

  /**
   * One tissue band, drawn far to near. Each band fills the annulus between its
   * irregular lumen outline and a much wider outer edge, so nearer bands paint
   * over the ones behind and the tube reads as solid layered tissue.
   *
   * The band is built in circle space and squashed by the canvas transform,
   * which keeps the shading gradient elliptical along with the outline.
   */
  #drawLayer(ctx, z, seed) {
    const rx = this.radiusX(z);
    const ry = this.radiusY(z);
    const diag = Math.hypot(this.w, this.h);
    if (Math.min(rx, ry) > diag * 1.15) return;   // entirely off-screen ahead
    if (Math.min(rx, ry) < 1.2) return;

    const axis = this.axis(z);
    const near = 1 - z;                    // 0 far, 1 near
    const lum = Math.pow(near, 1.5);
    // Per-layer mottling keeps neighbouring folds from reading as a gradient.
    const tint = 0.86 + 0.28 * noise1(seed * 3.7);

    ctx.save();
    // Each band sits slightly off-axis so the lumen meanders instead of
    // reading as a stack of perfect concentric rings.
    ctx.translate(
      axis.x + (noise1(seed * 1.9) - 0.5) * rx * 0.14,
      axis.y + (noise1(seed * 2.7 + 11) - 0.5) * ry * 0.11,
    );
    ctx.scale(1, (ry / rx) * (0.94 + 0.1 * noise1(seed * 4.3 + 5)));

    ctx.beginPath();
    // Outer edge — a plain circle well beyond the lumen; the inner ring carves
    // the visible silhouette out of it.
    ctx.moveTo(rx * OUTER_EXPAND, 0);
    ctx.arc(0, 0, rx * OUTER_EXPAND, 0, TAU);

    // Inner edge, wound the other way so the even-odd fill leaves a hole.
    const pts = [];
    for (let i = 0; i <= WALL_SEGMENTS; i++) {
      const ang = TAU * (1 - i / WALL_SEGMENTS);
      const r = rx * this.#wallRadius(ang, seed, z);
      pts.push([Math.cos(ang) * r, Math.sin(ang) * r]);
    }
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.closePath();

    // Shade each band from a lit inner lip into the shadow behind it. This is
    // what makes the tube read as solid folded tissue rather than outlines.
    const lip = [(46 + 168 * lum) * tint, (8 + 34 * lum) * tint, (12 + 32 * lum) * tint];
    const deep = [(10 + 34 * lum) * tint, (1 + 6 * lum) * tint, (3 + 8 * lum) * tint];
    const g = ctx.createRadialGradient(0, 0, rx * 0.96, 0, 0, rx * OUTER_EXPAND);
    g.addColorStop(0, `rgb(${lip[0] | 0}, ${lip[1] | 0}, ${lip[2] | 0})`);
    g.addColorStop(0.09, `rgb(${(lip[0] * 0.62) | 0}, ${(lip[1] * 0.6) | 0}, ${(lip[2] * 0.6) | 0})`);
    g.addColorStop(0.3, `rgb(${deep[0] | 0}, ${deep[1] | 0}, ${deep[2] | 0})`);
    g.addColorStop(1, `rgb(${(deep[0] * 0.45) | 0}, ${(deep[1] * 0.4) | 0}, ${(deep[2] * 0.4) | 0})`);
    ctx.fillStyle = g;
    ctx.fill('evenodd');

    // A thin warm rim on the ridge itself, only where the tissue is lit.
    if (lum > 0.06) {
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
      ctx.closePath();
      ctx.lineWidth = Math.max(0.8, rx * 0.008);
      ctx.strokeStyle = `rgba(${(180 + 70 * lum) | 0}, ${(60 + 60 * lum) | 0}, ${(62 + 58 * lum) | 0}, ${0.10 + 0.28 * lum})`;
      ctx.stroke();
    }
    ctx.restore();
  }

  #drawBifurcation(ctx) {
    const b = this.bifurcation;
    const z = 0.78;
    const a = this.axis(z);
    const r = Math.min(this.radiusX(z), this.radiusY(z)) * 0.62;
    const off = r * 1.55 * -b.side;
    const alpha = Math.min(1, b.blend * 2.2) * (1 - b.blend * 0.35);

    // The wrong branch: a dead-end mouth beside the true route.
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    ctx.ellipse(a.x + off, a.y + r * 0.1, r * 0.78, r * 0.66, 0, 0, TAU);
    ctx.fillStyle = 'rgba(14, 1, 4, 0.94)';
    ctx.fill();
    ctx.lineWidth = Math.max(1.5, r * 0.06);
    ctx.strokeStyle = 'rgba(150, 34, 46, 0.7)';
    ctx.stroke();

    // Correct branch indicator [spec 3.4].
    const mx = a.x + r * 0.95 * b.side;
    const my = a.y - r * 0.1;
    const pulse = 0.55 + 0.45 * Math.sin(this.time * 6);
    ctx.strokeStyle = `rgba(93, 255, 192, ${0.5 + 0.5 * pulse})`;
    ctx.lineWidth = Math.max(2, r * 0.05);
    for (let i = 0; i < 3; i++) {
      const d = i * r * 0.17;
      ctx.beginPath();
      ctx.moveTo(mx + (d - r * 0.16) * b.side, my - r * 0.16);
      ctx.lineTo(mx + (d + r * 0.02) * b.side, my);
      ctx.lineTo(mx + (d - r * 0.16) * b.side, my + r * 0.16);
      ctx.stroke();
    }
    ctx.restore();
  }

  #drawAneurysmMarker(ctx) {
    const z = 0.42;
    const a = this.axis(z);
    const rx = this.radiusX(z);
    const r = Math.min(rx, this.radiusY(z));
    const side = this.aneurysm.side;
    const cx = a.x + side * rx * 1.05;
    const cy = a.y - r * 0.18;
    const rad = r * 0.5 * this.aneurysm.strength;
    if (rad < 2) return;

    ctx.save();
    ctx.globalAlpha = Math.min(1, this.aneurysm.strength);
    const g = ctx.createRadialGradient(cx, cy, rad * 0.15, cx, cy, rad);
    g.addColorStop(0, 'rgba(255, 120, 132, 0.55)');
    g.addColorStop(0.6, 'rgba(150, 20, 34, 0.45)');
    g.addColorStop(1, 'rgba(60, 4, 12, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, rad, 0, TAU);
    ctx.fill();

    const pulse = 0.6 + 0.4 * Math.sin(this.time * 4.2);
    ctx.strokeStyle = `rgba(255, 205, 120, ${0.35 + 0.45 * pulse})`;
    ctx.lineWidth = Math.max(1.5, rad * 0.05);
    ctx.setLineDash([rad * 0.22, rad * 0.16]);
    ctx.beginPath();
    ctx.arc(cx, cy, rad * 0.82, 0, TAU);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  // ---------------------------------------------------------------- events

  startBifurcation(side) {
    this.bifurcation = { side, blend: 0, age: 0 };
  }

  updateEvents(dt) {
    const b = this.bifurcation;
    if (b) {
      b.age += dt;
      b.blend = clamp(b.age < 2.4 ? b.age / 2.4 : 1 - (b.age - 2.4) / 2.6, 0, 1);
      if (b.age > 5) this.bifurcation = null;
    }
    const target = this.aneurysm.active ? 1 : 0;
    this.aneurysm.strength = lerp(this.aneurysm.strength, target, 1 - Math.pow(0.12, dt));
  }

  enterTreatmentZone() {
    this.aneurysm.active = true;
    this.aneurysm.side = Math.random() < 0.5 ? -1 : 1;
  }

  get progress() { return clamp(this.travel / ROUTE.length, 0, 1); }
  get remainingMm() { return Math.max(0, (ROUTE.length - this.travel) * ROUTE.millimetresPerUnit); }
  get depthMm() { return this.travel * ROUTE.millimetresPerUnit; }
}
