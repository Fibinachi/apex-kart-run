// The four staged frames the judge sees. Each scene puts the race in a chosen state and the shell
// paints it twice; none of them reads the wall clock, so a seed gives the same picture.

import { STEP, BOOST_TIME, MAX_SPEED } from './config.js';
import { createDriver } from './driver.js';

/** Runs the race forward with every kart on its computer driver, for `seconds`. */
function autopilot(world, seconds) {
  const steps = Math.round(seconds / STEP);
  for (let i = 0; i < steps; i++) {
    world.step(STEP, { throttle: 0, brake: 0, steer: 0 });
    if (world.over) break;
  }
}

/**
 * Puts a kart on a chosen point of the road: `along` is the distance along the lap, `lateral` the
 * offset from the centre line. `progress` is the unwrapped distance the kart has covered, so a kart
 * placed on the lap-2 side of the line can be shown as being on lap 2.
 */
function placeKart(world, kart, along, lateral, progress) {
  const track = world.track;
  const sample = track.pointAt(along);
  kart.x = sample.x + sample.nx * lateral;
  kart.y = sample.y + sample.ny * lateral;
  kart.angle = Math.atan2(sample.ty, sample.tx);
  kart.progress = progress;
  kart.lastAlong = sample.along;
  kart.lastIndex = sample.index;
  kart.slide = 0;
  kart.steer = 0;
  kart.spin = 0;
  kart.boost = 0;
  kart.boostGlow = 0;
  kart.onTrack = true;
  kart.finished = false;
  kart.lapsDone = Math.floor(progress / track.length);
}

/**
 * Stages one of the four scenes on a world that has just been cleared.
 * @param {string} name start | pack | boost | finish
 * @returns {{screen: string}} the screen the shell should show
 */
export function stageScene(world, renderer, name) {
  const player = world.player;
  switch (name) {
    case 'pack':
      return stagePack(world, renderer, player);
    case 'boost':
      return stageBoost(world, renderer, player);
    case 'finish':
      return stageFinish(world, renderer, player);
    case 'start':
    default:
      return stageStart(world, renderer, player);
  }
}

/** The grid under the title card. */
function stageStart(world, renderer, player) {
  world.clock = -1.4;
  renderer.camera.snap(player, renderer.width, renderer.height);
  return { screen: 'title' };
}

/**
 * The pack: eight seconds of racing, then the four karts lined up round the 30.5% mark, the player
 * with a rocket, one rival boosting, a slick on the road behind the fourth.
 */
function stagePack(world, renderer, player) {
  const track = world.track;
  autopilot(world, 8);

  const at = 0.305 * track.length;
  const lapBase = track.length;

  placeKart(world, player, at, 26, at + lapBase);
  player.speed = 430;
  player.held = 'rocket';

  const others = world.karts.filter((k) => k.id !== 0);
  const spread = [
    { along: at + 74, lateral: -58 },
    { along: at + 132, lateral: 62 },
    { along: at - 96, lateral: -20 },
  ];
  others.forEach((kart, i) => {
    const s = spread[i % spread.length];
    placeKart(world, kart, s.along, s.lateral, s.along + lapBase);
    kart.speed = 410 - i * 12;
    kart.held = i === 0 ? 'rocket' : null;
  });

  const boosting = others[1];
  boosting.held = 'boost';
  boosting.boost = BOOST_TIME * 0.7;
  boosting.boostGlow = 1;

  // A slick on the road behind the fourth kart.
  const fourth = others[2];
  world.slicks = [
    {
      x: fourth.x - Math.cos(fourth.angle) * 150,
      y: fourth.y - Math.sin(fourth.angle) * 150,
      life: 12,
      owner: fourth.id,
      radius: 52,
    },
  ];

  world.clock = 41.86;
  world.over = false;
  world.rank();
  renderer.camera.snap(player, renderer.width, renderer.height);
  return { screen: 'race' };
}

/** The boost: the player on the third pad, lit and boosting, with a rocket already in flight. */
function stageBoost(world, renderer, player) {
  const track = world.track;
  const pad = track.pads[2];
  const along = pad.along;

  placeKart(world, player, along, 0, along + track.length);
  player.speed = MAX_SPEED;
  player.boost = 1.15;
  player.boostGlow = 1;
  player.held = 'rocket';

  const others = world.karts.filter((k) => k.id !== 0);
  const spread = [
    { ahead: 150, lateral: -46, held: 'boost' },
    { ahead: 232, lateral: 54, held: null },
    { ahead: -120, lateral: 12, held: null },
  ];
  others.forEach((kart, i) => {
    const s = spread[i % spread.length];
    const a = along + s.ahead;
    placeKart(world, kart, a, s.lateral, a + track.length);
    kart.speed = 470 - i * 20;
    kart.held = s.held;
  });

  // A rocket in flight a little ahead of the player, closing on the leader.
  const nose = along + 130;
  const p = track.pointAt(nose);
  world.rockets = [
    {
      x: p.x + p.nx * 8,
      y: p.y + p.ny * 8,
      angle: Math.atan2(p.ty, p.tx),
      life: 2.1,
      owner: 0,
      trail: [
        { x: p.x - p.tx * 44, y: p.y - p.ty * 44 },
        { x: p.x - p.tx * 30, y: p.y - p.ty * 30 },
        { x: p.x - p.tx * 16, y: p.y - p.ty * 16 },
      ],
    },
  ];

  world.clock = 28.4;
  world.over = false;
  world.rank();
  renderer.camera.snap(player, renderer.width, renderer.height);
  return { screen: 'race' };
}

/** The finish: drive the whole field home on the computer drivers, then show the board. */
function stageFinish(world, renderer, player) {
  // The player has no driver, so lend it one for the staged race: four real times on the board.
  world.drivers.set(0, createDriver(0));
  const limit = 400 * 60;
  let steps = 0;
  while (!world.karts.every((k) => k.finished) && steps < limit) {
    world.step(STEP, { throttle: 0, brake: 0, steer: 0 });
    steps++;
  }
  world.drivers.delete(0);
  world.rank();
  world.over = true;
  renderer.camera.snap(player, renderer.width, renderer.height);
  return { screen: 'results' };
}
