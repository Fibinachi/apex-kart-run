// One kart: its body, its motion, and the lap bookkeeping that turns positions into laps.
// The step is a pure function of the kart, a delta time, an intent and the surface under it, in the
// order the brief fixes, so that tuning one rule does not quietly move another.

import {
  KART_RADIUS,
  MAX_SPEED,
  BOOST_SPEED,
  ACCEL,
  BRAKE,
  REVERSE_SPEED,
  ROLL_DRAG,
  OFFSET_DRAG,
  ROLL_STOP,
  STEER_RATE,
  STEER_REST,
  STEER_REF_SPEED,
  STEER_EASE,
  BOOST_TIME,
  BOOST_EASE,
  SPIN_RATE,
  SPIN_DRAG,
  GRIP_ON_TRACK,
  GRIP_OFF_TRACK,
  SLICK_DRAG,
  SLICK_WOBBLE,
  ON_TRACK_LIMIT,
  WORLD_WIDTH,
  WORLD_HEIGHT,
  KART_COLORS,
} from './config.js';
import { shortestDelta } from './track.js';

export const EVENT_PAD = 16;

/** A kart on the grid, at a distance along the lap and an offset from the line. */
export function createKart(id, track, along, lateral, colorIndex = id) {
  const sample = track.pointAt(along);
  const kart = {
    id,
    x: sample.x + sample.nx * lateral,
    y: sample.y + sample.ny * lateral,
    // Point down the road: the heading is the tangent's angle.
    angle: Math.atan2(sample.ty, sample.tx),
    speed: 0,
    slide: 0,
    steer: 0,
    throttle: 0,
    brake: 0,
    boost: 0,
    spin: 0,
    slick: 0,
    onTrack: true,
    progress: 0,
    lastAlong: 0,
    lastIndex: 0,
    lapsDone: 0,
    place: id + 1,
    finished: false,
    finishTime: 0,
    held: null,
    boostGlow: 0,
    wheel: 0,
    wobble: 0,
    color: KART_COLORS[colorIndex % KART_COLORS.length],
    ...{ radius: KART_RADIUS, maxSpeed: MAX_SPEED },
  };

  // The grid sits behind the line, so the first lap is counted from a negative progress. progress
  // and lastAlong are set together: shifting one without the other credits a whole lap at once.
  kart.progress = sample.along - track.length;
  kart.lastAlong = sample.along;
  kart.lastIndex = sample.index;
  return kart;
}

/** A kart's forward unit vector. */
export function heading(kart) {
  return { x: Math.cos(kart.angle), y: Math.sin(kart.angle) };
}

/** A kart's left unit vector (a quarter turn from the heading). */
export function leftNormal(kart) {
  return { x: Math.sin(kart.angle), y: -Math.cos(kart.angle) };
}

/**
 * Advances a kart by dt.
 *
 * @param {object} kart
 * @param {number} dt seconds
 * @param {{throttle:number, brake:number, steer:number}} intent
 * @param {boolean} onPad whether a lit boost pad is under the kart
 * @param {number} maxSpin the full spin time, so a slick can apply a fraction of it
 * @returns {number} a bitmask of events (EVENT_PAD when a pad tops the boost up)
 */
export function stepKart(kart, dt, intent, onPad, slickWobble = 0) {
  let events = 0;
  const throttle = clamp(intent.throttle ?? 0, -1, 1);
  const brake = clamp(intent.brake ?? 0, 0, 1);
  const steerIntent = clamp(intent.steer ?? 0, -1, 1);

  kart.throttle = throttle;
  kart.brake = brake;

  // --- 1. spinning: the kart is out of the driver's hands
  if (kart.spin > 0) {
    kart.spin = Math.max(0, kart.spin - dt);
    // Alternate direction by id so two spinning karts do not turn as one.
    const dir = kart.id % 2 === 0 ? 1 : -1;
    kart.angle += dir * SPIN_RATE * dt;
    kart.speed *= 1 - Math.min(0.95, SPIN_DRAG * dt);
    kart.boost = 0;
    kart.boostGlow = 0;
    kart.steer = 0;
    kart.slide *= 1 - Math.min(0.95, 2 * dt);
    advance(kart, dt);
    return events;
  }

  // --- 2. boosting
  if (kart.boost > 0) {
    kart.boost = Math.max(0, kart.boost - dt);
    kart.speed += (BOOST_SPEED - kart.speed) * Math.min(1, BOOST_EASE * dt);
    kart.boostGlow = 1;
  } else {
    kart.boostGlow = Math.max(0, kart.boostGlow - dt * 4);
    // --- 3. throttle and brake
    if (throttle > 0) {
      kart.speed += ACCEL * throttle * dt;
      if (kart.speed > MAX_SPEED) kart.speed = MAX_SPEED;
    }
    if (brake > 0) {
      if (kart.speed > 0) {
        kart.speed -= BRAKE * brake * dt;
        if (kart.speed < 0) kart.speed = 0;
      } else {
        // Once stopped, brake becomes reverse.
        kart.speed -= ACCEL * 0.7 * brake * dt;
        if (kart.speed < -REVERSE_SPEED) kart.speed = -REVERSE_SPEED;
      }
    }

    // --- 4. rolling drag: only when the driver is off the throttle
    if (throttle < 0.05) {
      kart.speed *= 1 - Math.min(0.95, ROLL_DRAG * dt);
      if (Math.abs(kart.speed) < ROLL_STOP) kart.speed = 0;
    }
  }

  // Off the road costs speed on top of the rolling drag.
  if (!kart.onTrack) kart.speed *= 1 - Math.min(0.95, OFFSET_DRAG * dt);

  // --- 5. a slick under the kart
  if (kart.slick > 0) {
    kart.slick = Math.max(0, kart.slick - dt);
    kart.speed *= 1 - Math.min(0.95, SLICK_DRAG * dt);
    kart.wobble += dt * 14;
    kart.slide += Math.sin(kart.wobble) * slickWobble * dt;
  }

  // --- 6. steering
  kart.steer += (steerIntent - kart.steer) * Math.min(1, STEER_EASE * dt);
  const speedRatio = Math.min(1, Math.abs(kart.speed) / STEER_REF_SPEED);
  const turnRate = STEER_REST + (STEER_RATE - STEER_REST) * speedRatio;
  if (Math.abs(kart.speed) > 1) {
    const backwards = kart.speed < 0 ? -1 : 1;
    kart.angle += kart.steer * turnRate * backwards * dt;
  }
  kart.wheel += kart.steer * dt * 8;

  // --- 7. grip: the slide falls away, and the body moves along heading plus slide
  const grip = kart.onTrack ? GRIP_ON_TRACK : GRIP_OFF_TRACK;
  kart.slide *= 1 - Math.min(1, grip * dt);
  advance(kart, dt);

  // --- 8. a lit pad tops the boost up
  if (onPad) {
    kart.boost = Math.max(kart.boost, BOOST_TIME);
    kart.boostGlow = 1;
    events |= EVENT_PAD;
  }

  // --- 9. stay inside the world
  kart.x = clamp(kart.x, kart.radius, WORLD_WIDTH - kart.radius);
  kart.y = clamp(kart.y, kart.radius, WORLD_HEIGHT - kart.radius);

  return events;
}

/** Moves the kart by its heading's speed plus the left-normal slide, and rolls the wheels. */
function advance(kart, dt) {
  const cos = Math.cos(kart.angle);
  const sin = Math.sin(kart.angle);
  kart.x += (cos * kart.speed + sin * kart.slide) * dt;
  kart.y += (sin * kart.speed - cos * kart.slide) * dt;
  kart.wheel += kart.speed * dt * 0.02;
}

/**
 * Lap bookkeeping. Finds the sample the kart is nearest, decides whether it is on the road, and
 * advances its unwrapped progress by the shortest signed step from the last one (a step over half
 * the lap wraps the other way, which is what stops a kart stealing a lap by cutting across).
 *
 * @returns {number} how many whole laps were crossed this step
 */
export function trackLap(kart, track) {
  const near = track.nearest(kart.x, kart.y, kart.lastIndex);
  kart.onTrack = near.dist <= ON_TRACK_LIMIT;

  const delta = shortestDelta(kart.lastAlong, near.along, track.length);
  kart.progress += delta;
  kart.lastAlong = near.along;
  kart.lastIndex = near.index;

  let crossed = 0;
  // progress is unwrapped, so whole laps are progress over the loop length; count what is new.
  const laps = Math.floor(kart.progress / track.length);
  if (laps > kart.lapsDone) {
    crossed = laps - kart.lapsDone;
    kart.lapsDone = laps;
  }
  return crossed;
}

/** The lap the kart is on, 1-based, from its progress. */
export function currentLap(kart, track) {
  return Math.max(1, Math.floor(kart.progress / track.length) + 1);
}

/** Spins a kart out for some seconds, capped at the full spin time. */
export function spinOut(kart, seconds) {
  kart.spin = Math.max(kart.spin, seconds);
  kart.speed *= 0.25;
  kart.boost = 0;
}

export function clamp(value, lo, hi) {
  return value < lo ? lo : value > hi ? hi : value;
}
