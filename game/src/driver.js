// The computer karts. Each driver is a personality: where it looks on the road, which lane it likes,
// how brave it is through a bend, and how eagerly it spends an item. Nothing here draws a random
// number from Math.random; every roll comes from the race's seeded generator.

import {
  DRIVERS,
  DRIVER_LOOK_MIN,
  DRIVER_LOOK_MAX,
  DRIVER_LOOK_SPEED,
  DRIVER_STEER_GAIN,
  DRIVER_OFFTRACK_GAIN,
  DRIVER_BEND_AHEAD,
  DRIVER_BEND_LIMIT,
  DRIVER_BRAKE_SPEED,
  DRIVER_BRAKE_THROTTLE,
  DRIVER_ROCKET_AHEAD_MIN,
  DRIVER_ROCKET_AHEAD_MAX,
  DRIVER_ROCKET_RANGE,
  DRIVER_ROCKET_CONE,
  DRIVER_ROCKET_ODDS,
  DRIVER_SLICK_BEHIND_MIN,
  DRIVER_SLICK_BEHIND_MAX,
  DRIVER_BOOST_SPEED,
  DRIVER_BOOST_BEND,
  MAX_SPEED,
  HALF_WIDTH,
} from './config.js';
import { clamp } from './kart.js';

/** A driver attached to a kart. Karts 1..3 take the three personalities in order. */
export function createDriver(index) {
  const spec = DRIVERS[index % DRIVERS.length];
  return {
    name: spec.name,
    lookBias: spec.lookBias,
    lane: spec.lane,
    courage: spec.courage,
    eagerness: spec.eagerness,
  };
}

/** The heading error (radians, wrapped to [-pi, pi]) from an angle to a target point. */
function errorTo(kart, tx, ty) {
  const want = Math.atan2(ty - kart.y, tx - kart.x);
  let err = want - kart.angle;
  while (err > Math.PI) err -= 2 * Math.PI;
  while (err < -Math.PI) err += 2 * Math.PI;
  return err;
}

/** The angle between the tangent here and the tangent further along: how hard the road bends. */
export function bendAhead(track, index) {
  const ahead = (index + Math.round(DRIVER_BEND_AHEAD / (track.length / track.count))) % track.count;
  const ax = track.tx[index];
  const ay = track.ty[index];
  const bx = track.tx[ahead];
  const by = track.ty[ahead];
  // atan2 of the cross and dot products, so the answer is the unsigned turn.
  return Math.abs(Math.atan2(ax * by - ay * bx, ax * bx + ay * by));
}

/**
 * One step of a computer driver's intent.
 *
 * @returns {{throttle:number, brake:number, steer:number}}
 */
export function driverIntent(kart, track, driver) {
  const intent = { throttle: 0, brake: 0, steer: 0 };

  // While spinning the kart is not listening, but the driver still aims, and does not brake.
  const spinning = kart.spin > 0;
  const index = kart.lastIndex;

  const look = Math.max(
    DRIVER_LOOK_MIN,
    Math.min(DRIVER_LOOK_MAX, Math.abs(kart.speed) * DRIVER_LOOK_SPEED * driver.lookBias)
  );
  const along = track.along[index] + look;
  const target = track.pointAt(along);
  // Nudge the aim point across to the driver's preferred lane.
  const tx = target.x + target.nx * driver.lane * HALF_WIDTH;
  const ty = target.y + target.ny * driver.lane * HALF_WIDTH;

  const err = errorTo(kart, tx, ty);
  const gain = kart.onTrack ? DRIVER_STEER_GAIN : DRIVER_OFFTRACK_GAIN;
  // Same sign convention as the player: screen y grows downward, so a positive steer turns clockwise.
  intent.steer = clamp(gain * err, -1, 1);

  if (spinning) {
    intent.throttle = 0;
    intent.brake = 0;
    return intent;
  }

  intent.throttle = 1;

  // Brake into a bend that the current speed would not hold.
  const speed = Math.abs(kart.speed);
  if (kart.onTrack) {
    const bend = bendAhead(track, index);
    const holdSpeed = MAX_SPEED * driver.courage * DRIVER_BRAKE_SPEED;
    if (bend > DRIVER_BEND_LIMIT && speed > holdSpeed) {
      intent.throttle = DRIVER_BRAKE_THROTTLE;
    }
  }

  return intent;
}

/**
 * The driver's item decision: what it wants to do with the item it holds, or null.
 *
 * @param {object} world the race, for the other karts and the seeded generator
 * @returns {object|null} the kart to aim a rocket at, or true for "use it now", or null
 */
export function driverItemDecision(kart, world, driver) {
  const held = kart.held;
  if (held === null) return null;

  const track = world.track;
  const index = kart.lastIndex;
  const bend = bendAhead(track, index);
  const speed = Math.abs(kart.speed);

  if (held === 'boost') {
    if (speed > MAX_SPEED * DRIVER_BOOST_SPEED && bend < DRIVER_BOOST_BEND) return { use: 'boost' };
    return null;
  }

  if (held === 'rocket') {
    const target = kartAhead(kart, world, DRIVER_ROCKET_AHEAD_MIN, DRIVER_ROCKET_AHEAD_MAX, DRIVER_ROCKET_RANGE);
    if (target === null) return null;
    if (world.random.next() > DRIVER_ROCKET_ODDS * driver.eagerness) return null;
    return { use: 'rocket', target };
  }

  if (held === 'slick') {
    const behind = kartBehind(kart, world, DRIVER_SLICK_BEHIND_MIN, DRIVER_SLICK_BEHIND_MAX);
    if (behind === null) return null;
    return { use: 'slick', target: behind };
  }

  return null;
}

/** The nearest other kart that is ahead of this one: in front along the heading, close, in the cone. */
function kartAhead(kart, world, minAlong, maxAlong, range) {
  const cos = Math.cos(kart.angle);
  const sin = Math.sin(kart.angle);
  let best = null;
  let bestD = Infinity;
  for (const other of world.karts) {
    if (other === kart) continue;
    const dx = other.x - kart.x;
    const dy = other.y - kart.y;
    const forward = dx * cos + dy * sin;
    const side = dx * -sin + dy * cos;
    const dist = Math.hypot(dx, dy);
    if (dist > range) continue;
    if (forward < minAlong || forward > maxAlong) continue;
    if (Math.abs(Math.atan2(side, forward)) > DRIVER_ROCKET_CONE) continue;
    if (dist < bestD) {
      bestD = dist;
      best = other;
    }
  }
  return best;
}

/** The nearest other kart that is close behind this one. */
function kartBehind(kart, world, minAlong, maxAlong) {
  const cos = Math.cos(kart.angle);
  const sin = Math.sin(kart.angle);
  let best = null;
  let bestD = Infinity;
  for (const other of world.karts) {
    if (other === kart) continue;
    const dx = other.x - kart.x;
    const dy = other.y - kart.y;
    const behind = -(dx * cos + dy * sin);
    const dist = Math.hypot(dx, dy);
    if (behind < minAlong || behind > maxAlong) continue;
    if (dist < bestD) {
      bestD = dist;
      best = other;
    }
  }
  return best;
}
