// Feeds random inputs to the game's real lap counting and ranking, and to an independent Python
// reimplementation of the same rules, then compares. Node runs this, Python runs crosscheck.py.
//
//   node crosscheck.mjs          # writes crosscheck-input.json and crosscheck-node.json
import { writeFileSync } from 'node:fs';
import { Track, shortestDelta } from './game/src/track.js';
import { trackLap } from './game/src/kart.js';
import { World } from './game/src/world.js';
import { Random } from './game/src/random.js';
import { LAPS } from './game/src/config.js';

const track = new Track();
const rng = new Random(987654321);

// ---------------------------------------------------------------- lap counting inputs

// Random walks: each kart starts on the centre line at a random distance along the lap, then takes
// a random step each tick in a random direction, sometimes a big jump (which is what a cut across
// the gap looks like). The real code sees the positions; the Python side sees the same positions.
const walks = [];
for (let k = 0; k < 200; k++) {
  const along = rng.range(0, track.length);
  const sample = track.pointAt(along);
  const lateral = rng.range(-200, 200);
  let x = sample.x + sample.nx * lateral;
  let y = sample.y + sample.ny * lateral;
  let heading = rng.range(0, Math.PI * 2);
  const steps = [];
  // Half the walks march round the loop (so laps are crossed and counted); the rest wander and
  // teleport, which is what a cut across the gap or a bad snap looks like.
  const marcher = k % 2 === 0;
  let march = rng.range(0, track.length);
  for (let i = 0; i < 400; i++) {
    if (marcher) {
      march += rng.range(-24, 70);
      const s = track.pointAt(march);
      const jitter = rng.range(-60, 60);
      x = s.x + s.nx * jitter;
      y = s.y + s.ny * jitter;
      if (rng.chance(0.02)) {
        const hop = track.pointAt(march + rng.range(-1600, 1600));
        x = hop.x;
        y = hop.y;
      }
    } else if (rng.chance(0.06)) {
      x += rng.range(-900, 900);
      y += rng.range(-900, 900);
    } else {
      heading += rng.range(-0.5, 0.5);
      const d = rng.range(0, 40);
      x += Math.cos(heading) * d;
      y += Math.sin(heading) * d;
    }
    x = Math.max(0, Math.min(2760, x));
    y = Math.max(0, Math.min(1900, y));
    steps.push([x, y]);
  }
  walks.push({ startIndex: sample.index, startAlong: sample.along, steps });
}

// The real code's answers, replaying each walk through trackLap exactly as the race does.
const lapAnswers = walks.map((walk) => {
  const kart = {
    x: 0, y: 0, lastIndex: walk.startIndex, lastAlong: walk.startAlong,
    progress: walk.startAlong - track.length, lapsDone: 0, onTrack: true,
  };
  const per = [];
  for (const [x, y] of walk.steps) {
    kart.x = x;
    kart.y = y;
    const crossed = trackLap(kart, track);
    per.push({ crossed, progress: kart.progress, lapsDone: kart.lapsDone, lastIndex: kart.lastIndex, lastAlong: kart.lastAlong, onTrack: kart.onTrack });
  }
  return per;
});

// ---------------------------------------------------------------- ranking inputs

const fields = [];
for (let f = 0; f < 200; f++) {
  const karts = [];
  for (let i = 0; i < 4; i++) {
    const finished = rng.chance(0.5);
    karts.push({
      id: i,
      finished,
      finishTime: finished ? rng.range(20, 90) : 0,
      progress: rng.range(-200, track.length * LAPS),
    });
  }
  fields.push(karts);
}

// The real rank(), through a real World with its karts replaced by the random field.
const world = new World(track, 1);
const rankAnswers = fields.map((field) => {
  world.karts = field.map((k) => ({ ...k, place: 0 }));
  world.order = world.karts;
  world.rank();
  return world.karts.map((k) => ({ id: k.id, place: k.place }));
});

// ---------------------------------------------------------------- write it all out

const payload = {
  trackLength: track.length,
  walkCount: walks.length,
  walks,
  lapAnswers,
  fields,
  rankAnswers,
  shortestDeltaSamples: (() => {
    const out = [];
    for (let i = 0; i < 500; i++) {
      const a = rng.range(0, track.length);
      const b = rng.range(0, track.length);
      out.push([a, b, shortestDelta(a, b, track.length)]);
    }
    return out;
  })(),
};

writeFileSync('crosscheck-input.json', JSON.stringify(payload));
console.log(`wrote crosscheck-input.json: ${walks.length} walks x ${walks[0].steps.length} steps, ${fields.length} fields`);
