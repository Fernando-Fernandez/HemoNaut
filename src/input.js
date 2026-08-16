/*
 * Keyboard, pointer and touch input. Produces a stable per-frame snapshot:
 *   axes  — steering intent in [-1, 1]
 *   flags — held modifiers
 *   edges — one-shot presses consumed by the game each frame
 */

const KEY_MAP = {
  KeyW: 'up', ArrowUp: 'up',
  KeyS: 'down', ArrowDown: 'down',
  KeyA: 'left', ArrowLeft: 'left',
  KeyD: 'right', ArrowRight: 'right',
  KeyQ: 'bankLeft', KeyE: 'bankRight',
  ShiftLeft: 'boost', ShiftRight: 'boost',
  ControlLeft: 'brake', ControlRight: 'brake',
  Space: 'fire', KeyX: 'pulse', KeyF: 'deploy',
};

class Input {
  constructor(canvas) {
    this.held = new Set();
    this.pressed = new Set();
    this.touchAxis = { x: 0, y: 0 };
    this.touchActive = false;
    this.canvas = canvas;
    this.onFirstGesture = null;
    this.#bindKeyboard();
    this.#bindPointer(canvas);
    this.#bindTouchUI();
  }

  #gesture() {
    if (this.onFirstGesture) { this.onFirstGesture(); this.onFirstGesture = null; }
  }

  #bindKeyboard() {
    window.addEventListener('keydown', (e) => {
      const action = KEY_MAP[e.code];
      if (!action) return;
      e.preventDefault();
      this.#gesture();
      if (!this.held.has(action)) this.pressed.add(action);
      this.held.add(action);
    }, { passive: false });

    window.addEventListener('keyup', (e) => {
      const action = KEY_MAP[e.code];
      if (!action) return;
      e.preventDefault();
      this.held.delete(action);
    }, { passive: false });

    window.addEventListener('blur', () => this.held.clear());
  }

  #bindPointer(canvas) {
    canvas.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'touch') return; // touch is handled by the stick / buttons
      this.#gesture();
      if (e.button === 0) { this.held.add('fire'); this.pressed.add('fire'); }
    });
    window.addEventListener('pointerup', (e) => {
      if (e.pointerType === 'touch') return;
      if (e.button === 0) this.held.delete('fire');
    });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  #bindTouchUI() {
    const stick = document.getElementById('stick');
    const knob = document.getElementById('stick-knob');
    if (!stick) return;

    let id = null;
    const set = (e) => {
      const r = stick.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      const max = r.width * 0.42;
      let dx = (e.clientX - cx) / max;
      let dy = (e.clientY - cy) / max;
      const len = Math.hypot(dx, dy);
      if (len > 1) { dx /= len; dy /= len; }
      this.touchAxis.x = dx;
      this.touchAxis.y = dy;
      this.touchActive = true;
      knob.style.transform = `translate(${dx * max}px, ${dy * max}px)`;
    };
    const release = () => {
      id = null;
      this.touchAxis.x = 0;
      this.touchAxis.y = 0;
      this.touchActive = false;
      knob.style.transform = '';
    };

    stick.addEventListener('pointerdown', (e) => {
      this.#gesture();
      id = e.pointerId;
      stick.setPointerCapture(id);
      set(e);
    });
    stick.addEventListener('pointermove', (e) => { if (e.pointerId === id) set(e); });
    stick.addEventListener('pointerup', release);
    stick.addEventListener('pointercancel', release);

    for (const btn of document.querySelectorAll('.tbtn')) {
      const act = btn.dataset.act;
      btn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        this.#gesture();
        this.held.add(act);
        this.pressed.add(act);
      });
      const up = (e) => { e.preventDefault(); this.held.delete(act); };
      btn.addEventListener('pointerup', up);
      btn.addEventListener('pointercancel', up);
      btn.addEventListener('pointerleave', up);
    }
  }

  isHeld(action) { return this.held.has(action); }

  /** True once per physical press. */
  consume(action) {
    if (!this.pressed.has(action)) return false;
    this.pressed.delete(action);
    return true;
  }

  /** Combined keyboard + virtual-stick steering axes. */
  axes() {
    let x = (this.isHeld('right') ? 1 : 0) - (this.isHeld('left') ? 1 : 0);
    let y = (this.isHeld('down') ? 1 : 0) - (this.isHeld('up') ? 1 : 0);
    if (this.touchActive) {
      x += this.touchAxis.x;
      y += this.touchAxis.y;
    }
    return { x: Math.max(-1, Math.min(1, x)), y: Math.max(-1, Math.min(1, y)) };
  }

  endFrame() { this.pressed.clear(); }

  reset() { this.held.clear(); this.pressed.clear(); }
}
