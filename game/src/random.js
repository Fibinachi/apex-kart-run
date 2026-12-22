// A small seeded generator. The race draws item rolls, rocket odds and small jitters from it, so a
// seed gives the same race twice, which is what the staged screenshots rely on.

/** Mixes a 32-bit seed so that nearby seeds do not produce nearby streams. */
function mix32(n) {
  let x = n >>> 0;
  x ^= x >>> 16;
  x = Math.imul(x, 0x7feb352d) >>> 0;
  x ^= x >>> 15;
  x = Math.imul(x, 0x846ca68b) >>> 0;
  x ^= x >>> 16;
  return x >>> 0;
}

export class Random {
  /** @param {number} seed */
  constructor(seed = 1) {
    this.seed = mix32(seed | 0);
    this.state = this.seed;
  }

  /** Restarts the stream from a seed, keeping the object (and its identity) alive. */
  reseed(seed) {
    this.seed = mix32(seed | 0);
    this.state = this.seed;
    return this;
  }

  /** mulberry32: 32 bits of state, a full period, and cheap. */
  next() {
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let t = this.state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** A float in [min, max). */
  range(min, max) {
    return min + (max - min) * this.next();
  }

  /** A whole number in [0, n). */
  int(n) {
    return Math.floor(this.next() * n) % n;
  }

  /** True with probability p. */
  chance(p) {
    return this.next() < p;
  }

  /** One element of a non-empty array. */
  pick(list) {
    return list[this.int(list.length)];
  }
}

/** The seed from the address bar, e.g. ?seed=20261222. */
export function seedFromQuery(search, fallback) {
  const params = new URLSearchParams(search);
  const raw = params.get('seed');
  if (raw === null) return fallback;
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) ? n : fallback;
}

/** The staged frame from the address bar, e.g. ?shot=pack. */
export function shotFromQuery(search) {
  const params = new URLSearchParams(search);
  return params.get('shot');
}
