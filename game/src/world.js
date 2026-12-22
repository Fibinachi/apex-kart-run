// The race: four karts, the crate line, rockets and slicks in flight, laps, the flag, and the order.
// world.step(dt, playerIntent) is the only thing that moves the race on, and it returns a bitmask of
// what happened, so the shell can play a sound or say a word without reaching inside.

import {
  KART_COUNT,
  LAPS,
  COUNTDOWN,
  GRID_START_BEHIND,
  GRID_ROW_GAP,
  GRID_LANE,
  GRID_LANE_GAP,
  HALF_WIDTH,
  SEPARATE_FRONT_LOSS,
  SEPARATE_BACK_LOSS,
  KART_RADIUS,
  ITEM_POOL,
  CRATE_RESPAWN,
  ROCKET_SPEED,
  ROCKET_LIFE,
  ROCKET_TURN,
  ROCKET_SEEK,
  ROCKET_HIT,
  ROCKET_SPARKS,
  SLICK_LIFE,
  SLICK_RADIUS,
  SLICK_SPIN,
  SPIN_TIME,
  ITEM_COOLDOWN,
  BOOST_TIME,
} from './config.js';
import { createKart, stepKart, trackLap, spinOut, currentLap } from './kart.js';
import { createDriver, driverIntent, driverItemDecision } from './driver.js';
import { Random } from './random.js';

export const EVENT_LAP = 1;
export const EVENT_FINISH = 2;
export const EVENT_PICKUP = 4;
export const EVENT_HIT = 8;
export const EVENT_PAD = 16;

/**
 * The grid: two rows of two, the player at the back, the whole field GRID_START_BEHIND units behind
 * the start line. Karts in a row sit GRID_LANE_GAP apart across the line, the player 42% of the half
 * width off it; the rows are GRID_ROW_GAP apart.
 */
function gridSlots(track) {
  // The start line is sample 0, so "behind the line" is a distance just under the loop length.
  const front = track.length - GRID_START_BEHIND;
  const back = front - GRID_ROW_GAP;
  const lead = GRID_LANE * HALF_WIDTH;
  const trail = lead - GRID_LANE_GAP;
  // Front row first, then the back row with the player on the inside line.
  return [
    { id: 0, along: back, lateral: lead },
    { id: 1, along: front, lateral: lead },
    { id: 2, along: front, lateral: trail },
    { id: 3, along: back, lateral: trail },
  ];
}

export class World {
  /** @param {import('./track.js').Track} track */
  constructor(track, seed) {
    this.track = track;
    this.seed = seed;
    this.random = new Random(seed);
    this.drivers = new Map();
    this.clear();
  }

  /** Puts the field on the grid and empties the road. */
  clear() {
    const track = this.track;
    this.random.reseed(this.seed);

    this.karts = [];
    for (const slot of gridSlots(track)) {
      const kart = createKart(slot.id, track, slot.along, slot.lateral);
      this.karts.push(kart);
      if (slot.id !== 0) this.drivers.set(slot.id, createDriver(slot.id - 1));
    }
    this.player = this.karts[0];

    this.crates = track.crates.map((c) => ({ ...c }));
    this.rockets = [];
    this.slicks = [];
    this.particles = [];

    this.clock = -COUNTDOWN;
    this.laps = LAPS;
    this.over = false;
    this.slotClock = 0;
    this.rank();
  }

  /** The driver for a kart, or null for the player. */
  driverOf(kart) {
    return this.drivers.get(kart.id) ?? null;
  }

  // -------------------------------------------------------------- the step

  /**
   * Advances the whole race by dt.
   * @param {number} dt seconds
   * @param {{throttle:number, brake:number, steer:number}|null} playerIntent
   * @returns {number} a bitmask of EVENT_*
   */
  step(dt, playerIntent) {
    let events = 0;
    this.clock += dt;
    this.slotClock += dt;

    if (this.clock < 0) {
      // Before the flag nothing moves, but the road still breathes (crates turn, rockets are none).
      this.tickCrates(dt);
      this.tickParticles(dt);
      return events;
    }

    // --- advance every kart
    for (const kart of this.karts) {
      if (kart.finished) {
        // A finished kart still rolls out, but no longer counts.
        kart.speed *= 1 - Math.min(0.95, 1.2 * dt);
        kart.boost = 0;
        continue;
      }
      const driver = this.driverOf(kart);
      const intent = driver === null ? playerIntent ?? { throttle: 0, brake: 0, steer: 0 } : driverIntent(kart, this.track, driver);
      const pad = this.track.padAt(kart.x, kart.y);
      const karts = stepKart(kart, dt, intent, pad !== null, 46);
      if (karts & EVENT_PAD) events |= EVENT_PAD;
      kart.lastContact = this.clock;
    }

    // --- items the drivers asked to spend
    for (const kart of this.karts) {
      if (kart.finished || kart.held === null) continue;
      const driver = this.driverOf(kart);
      if (driver === null) continue;
      if (this.slotClock < ITEM_COOLDOWN) break;
      const want = driverItemDecision(kart, this, driver);
      if (want !== null) {
        this.useItem(kart, want);
        this.slotClock = 0;
      }
    }

    this.separate();
    events |= this.trackLaps();
    this.tickRockets(dt, (e) => (events |= e));
    this.tickSlicks(dt, (e) => (events |= e));
    events |= this.tickCrates(dt);
    this.tickParticles(dt);
    this.rank();
    return events;
  }

  // -------------------------------------------------------------- contact

  /** Pushes overlapping karts apart and takes a little speed off both. */
  separate() {
    const ks = this.karts;
    for (let i = 0; i < ks.length; i++) {
      for (let j = i + 1; j < ks.length; j++) {
        const a = ks[i];
        const b = ks[j];
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        let d = Math.hypot(dx, dy);
        const want = KART_RADIUS * 2;
        if (d >= want) continue;
        if (d < 0.001) {
          dx = 1;
          dy = 0;
          d = 1;
        }
        const overlap = (want - d) * 0.5;
        const ux = dx / d;
        const uy = dy / d;
        a.x -= ux * overlap;
        a.y -= uy * overlap;
        b.x += ux * overlap;
        b.y += uy * overlap;
        // The kart in front keeps more of its speed than the one behind.
        const aLeads = a.progress >= b.progress;
        const front = aLeads ? a : b;
        const back = aLeads ? b : a;
        front.speed *= 1 - SEPARATE_FRONT_LOSS;
        back.speed *= 1 - SEPARATE_BACK_LOSS;
      }
    }
  }

  // -------------------------------------------------------------- laps and the flag

  /** Bookkeeping for every kart; returns the events the flag and the laps raised. */
  trackLaps() {
    let events = 0;
    for (const kart of this.karts) {
      if (kart.finished) continue;
      const crossed = trackLap(kart, this.track);
      if (crossed > 0) {
        if (kart.lapsDone >= this.laps) {
          kart.finished = true;
          kart.finishTime = this.clock;
          kart.lapsDone = this.laps;
          events |= EVENT_FINISH;
        } else {
          events |= EVENT_LAP;
        }
      }
    }
    if (this.player.finished && !this.over) {
      this.over = true;
      events |= EVENT_FINISH;
    }
    return events;
  }

  // -------------------------------------------------------------- items

  /** Gives a kart an item from the pool, drawn from the seeded generator. */
  grantItem(kart) {
    kart.held = this.random.pick(ITEM_POOL);
    return kart.held;
  }

  /**
   * Spends a held item. `decision` is what the driver asked for: {use:'boost'}, {use:'rocket',
   * target}, {use:'slick', target}, or the same from the player with no target.
   */
  useItem(kart, decision) {
    const held = kart.held;
    if (held === null) return false;
    kart.held = null;

    if (held === 'boost') {
      kart.boost = Math.max(kart.boost, BOOST_TIME);
      kart.boostGlow = 1;
      return true;
    }
    if (held === 'rocket') {
      this.launchRocket(kart);
      return true;
    }
    if (held === 'slick') {
      this.dropSlick(kart);
      return true;
    }
    return false;
  }

  /** A rocket leaves the nose of the kart, down its heading. */
  launchRocket(kart) {
    const cos = Math.cos(kart.angle);
    const sin = Math.sin(kart.angle);
    this.rockets.push({
      x: kart.x + cos * (KART_RADIUS + 8),
      y: kart.y + sin * (KART_RADIUS + 8),
      angle: kart.angle,
      life: ROCKET_LIFE,
      owner: kart.id,
      trail: [],
    });
  }

  /** A slick sits where the kart was. */
  dropSlick(kart) {
    this.slicks.push({
      x: kart.x,
      y: kart.y,
      life: SLICK_LIFE,
      owner: kart.id,
      radius: SLICK_RADIUS,
    });
  }

  /** Rockets fly, turn toward the nearest other kart and spin out what they touch. */
  tickRockets(dt, raise) {
    const track = this.track;
    for (let i = this.rockets.length - 1; i >= 0; i--) {
      const r = this.rockets[i];
      r.life -= dt;
      if (r.life <= 0) {
        this.rockets.splice(i, 1);
        continue;
      }

      // Turn toward the nearest other kart within reach.
      const target = this.nearestKartTo(r.x, r.y, r.owner, ROCKET_SEEK);
      if (target !== null) {
        const want = Math.atan2(target.y - r.y, target.x - r.x);
        let err = want - r.angle;
        while (err > Math.PI) err -= 2 * Math.PI;
        while (err < -Math.PI) err += 2 * Math.PI;
        const turn = ROCKET_TURN * dt;
        r.angle += clamp(err, -turn, turn);
      }

      r.x += Math.cos(r.angle) * ROCKET_SPEED * dt;
      r.y += Math.sin(r.angle) * ROCKET_SPEED * dt;
      r.trail.push({ x: r.x, y: r.y });
      if (r.trail.length > 9) r.trail.shift();

      let hit = null;
      for (const kart of this.karts) {
        if (kart.id === r.owner || kart.finished) continue;
        if (Math.hypot(kart.x - r.x, kart.y - r.y) <= ROCKET_HIT) {
          hit = kart;
          break;
        }
      }
      if (hit !== null) {
        spinOut(hit, SPIN_TIME);
        this.sparkAt(r.x, r.y, ROCKET_SPARKS);
        this.rockets.splice(i, 1);
        raise(EVENT_HIT);
        continue;
      }

      // A rocket that leaves the road or the world is done.
      const near = track.nearest(r.x, r.y);
      if (near.dist > track.outerWidth + 60 || r.x < 0 || r.y < 0 || r.x > 2760 || r.y > 1900) {
        this.sparkAt(r.x, r.y, 4);
        this.rockets.splice(i, 1);
      }
    }
  }

  /** Slicks age out and spin out the first kart to drive over them. */
  tickSlicks(dt, raise) {
    for (let i = this.slicks.length - 1; i >= 0; i--) {
      const s = this.slicks[i];
      s.life -= dt;
      if (s.life <= 0) {
        this.slicks.splice(i, 1);
        continue;
      }
      for (const kart of this.karts) {
        if (kart.finished) continue;
        if (Math.hypot(kart.x - s.x, kart.y - s.y) <= s.radius) {
          spinOut(kart, SPIN_TIME * SLICK_SPIN);
          this.slicks.splice(i, 1);
          raise(EVENT_HIT);
          break;
        }
      }
    }
  }

  /** Crates turn, come back after a while, and hand an item to a kart that touches one. */
  tickCrates(dt) {
    let events = 0;
    for (const c of this.crates) {
      c.spin += dt * 1.4;
      if (!c.active) {
        c.respawn -= dt;
        if (c.respawn <= 0) {
          c.active = true;
          c.respawn = 0;
        }
        continue;
      }
      for (const kart of this.karts) {
        if (kart.finished) continue;
        if (Math.hypot(kart.x - c.x, kart.y - c.y) <= c.radius + KART_RADIUS * 0.5) {
          c.active = false;
          c.respawn = CRATE_RESPAWN;
          if (kart.held === null) {
            this.grantItem(kart);
            events |= EVENT_PICKUP;
          }
          break;
        }
      }
    }
    return events;
  }

  // -------------------------------------------------------------- particles

  /** Ten sparks where a rocket went off. */
  sparkAt(x, y, count) {
    for (let i = 0; i < count; i++) {
      const a = this.random.range(0, Math.PI * 2);
      const v = this.random.range(60, 260);
      this.particles.push({
        x,
        y,
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v,
        life: this.random.range(0.25, 0.6),
        max: 0.6,
        size: this.random.range(2, 5),
        hue: this.random.chance(0.5) ? 34 : 8,
      });
    }
  }

  tickParticles(dt) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 1 - Math.min(0.9, 3 * dt);
      p.vy *= 1 - Math.min(0.9, 3 * dt);
    }
  }

  // -------------------------------------------------------------- order

  /** The kart nearest (x, y) other than `except`, within range. */
  nearestKartTo(x, y, except, range) {
    let best = null;
    let bestD = range;
    for (const kart of this.karts) {
      if (kart.id === except || kart.finished) continue;
      const d = Math.hypot(kart.x - x, kart.y - y);
      if (d < bestD) {
        bestD = d;
        best = kart;
      }
    }
    return best;
  }

  /**
   * Places: finished karts by finishing time first, then everyone else by how far along the race
   * they are. A finished kart's progress is capped so it can never drift past a faster finisher.
   */
  rank() {
    const order = [...this.karts];
    order.sort((a, b) => {
      if (a.finished && b.finished) return a.finishTime - b.finishTime || a.id - b.id;
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.progress - a.progress || a.id - b.id;
    });
    order.forEach((kart, i) => {
      kart.place = i + 1;
    });
    this.order = order;
    return order;
  }

  /** The lap the kart is on, 1-based and capped at the race length. */
  lapOf(kart) {
    return Math.min(this.laps, currentLap(kart, this.track));
  }

  /** Whether everyone has finished, or the player has. */
  get finishedAll() {
    return this.karts.every((k) => k.finished);
  }
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}
