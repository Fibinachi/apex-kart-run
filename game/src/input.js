// Keyboard to intents. The held set is what the kart reads every step; the one-shots are latched so a
// tap between steps is never lost. Everything the page would scroll on is swallowed.

const BINDINGS = {
  ArrowUp: 'throttle',
  KeyW: 'throttle',
  ArrowDown: 'brake',
  KeyS: 'brake',
  ArrowLeft: 'left',
  KeyA: 'left',
  ArrowRight: 'right',
  KeyD: 'right',
  Space: 'fire',
  KeyJ: 'fire',
  Enter: 'start',
  KeyP: 'pause',
  Escape: 'pause',
  KeyR: 'restart',
  KeyM: 'mute',
};

const SWALLOW = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space']);

export class Input {
  constructor() {
    this.held = new Set();
    this.latched = new Set();
    this.anyKey = false;
    this.enabled = true;
    this.onFirstKey = null;
    this.firstKeyFired = false;

    this.onKeyDown = this.onKeyDown.bind(this);
    this.onKeyUp = this.onKeyUp.bind(this);
    this.onBlur = this.onBlur.bind(this);
  }

  attach(target = window) {
    target.addEventListener('keydown', this.onKeyDown);
    target.addEventListener('keyup', this.onKeyUp);
    target.addEventListener('blur', this.onBlur);
    this.target = target;
  }

  onKeyDown(event) {
    const action = BINDINGS[event.code];
    if (SWALLOW.has(event.code)) event.preventDefault();
    if (action === undefined) return;
    // Do not let the browser also treat Enter or Space as a click on a focused button.
    event.preventDefault();

    if (!this.firstKeyFired) {
      this.firstKeyFired = true;
      if (this.onFirstKey) this.onFirstKey();
    }
    this.anyKey = true;

    if (event.repeat) return;
    this.held.add(action);
    // One-shots latch once per press, so a long hold does not restart the race ten times.
    if (action === 'fire' || action === 'start' || action === 'pause' || action === 'restart' || action === 'mute') {
      this.latched.add(action);
    }
  }

  onKeyUp(event) {
    const action = BINDINGS[event.code];
    if (SWALLOW.has(event.code)) event.preventDefault();
    if (action === undefined) return;
    this.held.delete(action);
  }

  onBlur() {
    this.held.clear();
    this.latched.clear();
  }

  /** Whether a held action is down. */
  down(action) {
    return this.held.has(action);
  }

  /** Takes a latched one-shot, clearing it. */
  take(action) {
    if (!this.latched.has(action)) return false;
    this.latched.delete(action);
    return true;
  }

  /** Consumes every latched one-shot; call once per frame after reading them. */
  clearLatched() {
    this.latched.clear();
  }

  /** The driving intent for this step. */
  intent() {
    const throttle = this.down('throttle') ? 1 : 0;
    const brake = this.down('brake') ? 1 : 0;
    const left = this.down('left') ? 1 : 0;
    const right = this.down('right') ? 1 : 0;
    // Screen y grows downward, so a positive steer turns the kart clockwise; left is negative.
    return { throttle, brake, steer: right - left };
  }
}
