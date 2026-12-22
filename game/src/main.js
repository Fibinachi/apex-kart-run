// Boot and the frame loop: read the address, build the track once, then own the four screens
// (title, race, results, paused), the fixed-step clock, the sound and the live status line.

import {
  WORLD_WIDTH,
  WORLD_HEIGHT,
  STEP,
  MAX_FRAME_TIME,
  DEFAULT_SEED,
  LAPS,
  COUNTDOWN,
  CAMERA_ZOOM,
  PLAYER_COLOR_INDEX,
  KART_COLORS,
} from './config.js';
import { Track } from './track.js';
import { World, EVENT_LAP, EVENT_FINISH, EVENT_PICKUP, EVENT_HIT, EVENT_PAD } from './world.js';
import { Renderer, nameOf, formatTime } from './render.js';
import { Input } from './input.js';
import { Audio } from './audio.js';
import { stageScene } from './shots.js';
import { seedFromQuery, shotFromQuery } from './random.js';

const canvas = document.getElementById('game');
const statusEl = document.getElementById('status');

const seed = seedFromQuery(window.location.search, DEFAULT_SEED);
const shot = shotFromQuery(window.location.search);

const track = new Track();
const world = new World(track, seed);
const renderer = new Renderer(canvas, track);
const input = new Input();
const audio = new Audio();

// A small shell state: which screen is up, whether the clock is stopped, and the lap times.
const shell = {
  screen: 'title',
  paused: false,
  bestLap: 0,
  lapStart: 0,
  lastCount: null,
  finishedOrder: [],
};

// ---------------------------------------------------------------- the status line

/** Writes a line for a screen reader. Screen readers only announce changes, so repeats are skipped. */
let lastStatus = '';
function say(text) {
  if (text === lastStatus) return;
  lastStatus = text;
  if (statusEl) statusEl.textContent = text;
}

function describe() {
  const p = world.player;
  const place = p.place;
  const lap = world.lapOf(p);
  const speed = Math.round(Math.abs(p.speed));
  const held = p.held === null ? 'nothing' : p.held;
  if (shell.screen === 'title') return 'Apex Kart Run. Press Enter to race.';
  if (shell.screen === 'results') {
    const rows = (world.order ?? world.karts).map((k) => `${k.place} ${nameOf(k)} ${k.finished ? formatTime(k.finishTime) : 'DNF'}`);
    return `Race over. ${rows.join('. ')}. Press Enter to race again.`;
  }
  if (shell.paused) return `Paused. ${place} of 4, lap ${lap} of ${LAPS}.`;
  return `${place} of 4, lap ${lap} of ${LAPS}, ${speed} units a second, holding ${held}.`;
}

// ---------------------------------------------------------------- screens

function resetRace() {
  world.clear();
  shell.bestLap = 0;
  shell.lapStart = 0;
  shell.lastCount = null;
  shell.finishedOrder = [];
  shell.paused = false;
  renderer.camera.snap(world.player, renderer.width, renderer.height);
  setScreen('title');
}

function setScreen(screen) {
  shell.screen = screen;
  say(describe());
}

function startRace() {
  audio.start();
  if (shell.screen === 'results') resetRace();
  world.clear();
  shell.bestLap = 0;
  shell.lapStart = 0;
  shell.lastCount = null;
  shell.paused = false;
  shell.screen = 'race';
  renderer.camera.snap(world.player, renderer.width, renderer.height);
  say(`Get ready. ${LAPS} laps.`);
}

function togglePause() {
  if (shell.screen !== 'race') return;
  shell.paused = !shell.paused;
  say(shell.paused ? `Paused. ${describe()}` : 'Racing.');
}

// ---------------------------------------------------------------- one step of the race

function stepOnce() {
  const intent = shell.paused ? { throttle: 0, brake: 0, steer: 0 } : input.intent();

  // The player's item, before the step, so a rocket leaves from where it is now.
  if (!shell.paused && input.take('fire') && world.player.held !== null) {
    const used = world.player.held;
    world.useItem(world.player, { use: used });
    audio.boost();
    say(`Used the ${used}. ${describe()}`);
  }

  const before = world.player.lapsDone;
  const events = world.step(STEP, intent);

  // The countdown beeps, one per number, then the go.
  if (world.clock < 0) {
    const n = Math.ceil(-world.clock);
    if (n !== shell.lastCount) {
      shell.lastCount = n;
      if (n > 0) {
        audio.countdown(n);
        say(`${n}.`);
      }
    }
  } else if (shell.lastCount !== 0) {
    shell.lastCount = 0;
    audio.go();
    say(`Go. ${describe()}`);
  }

  if (events & EVENT_PAD) audio.boost();
  if (events & EVENT_PICKUP) {
    audio.pickup();
    say(`Picked up ${world.player.held ?? 'nothing'}. ${describe()}`);
  }
  if (events & EVENT_HIT) {
    audio.hit();
    say(`Hit. ${describe()}`);
  }
  if (events & EVENT_LAP) {
    const lapTime = world.clock - shell.lapStart;
    shell.lapStart = world.clock;
    if (shell.bestLap === 0 || lapTime < shell.bestLap) shell.bestLap = lapTime;
    audio.lap();
    say(`Lap ${Math.min(LAPS, world.player.lapsDone + 1)} of ${LAPS}. ${describe()}`);
  }
  if (before !== world.player.lapsDone && world.player.lapsDone >= LAPS) {
    audio.flag();
  }
  if (events & EVENT_FINISH && world.player.finished && shell.screen === 'race') {
    shell.finishedOrder = (world.order ?? world.karts).map((k) => k.name ?? nameOf(k));
    audio.flag();
    setScreen('results');
  }
  if (events & EVENT_FINISH && !world.player.finished) {
    audio.flag();
  }
}

// ---------------------------------------------------------------- the frame

let acc = 0;
let lastTime = 0;

function frame(now) {
  const seconds = lastTime === 0 ? STEP : Math.min(MAX_FRAME_TIME, (now - lastTime) / 1000);
  lastTime = now;

  if (shell.screen === 'race' && !shell.paused) {
    acc += seconds;
    // A long frame drops the time it overran rather than replaying it.
    if (acc > MAX_FRAME_TIME) acc = MAX_FRAME_TIME;
    let guard = 0;
    while (acc >= STEP && guard < 16) {
      stepOnce();
      acc -= STEP;
      guard++;
      if (shell.screen !== 'race') break;
    }
  } else {
    acc = 0;
  }

  // One-shots that are not tied to a step.
  if (input.take('mute')) {
    const muted = audio.toggleMute();
    say(muted ? 'Sound off.' : 'Sound on.');
  }
  if (input.take('pause')) togglePause();
  if (input.take('restart')) {
    if (shell.screen === 'race' || shell.screen === 'results') startRace();
  }
  if (input.take('start')) {
    if (shell.screen === 'title' || shell.screen === 'results') startRace();
  }

  if (shell.screen === 'race') {
    renderer.camera.update(world.player, shell.paused ? 0 : seconds, renderer.width, renderer.height);
    audio.updateEngine(world.player.speed, world.player.throttle);
  }

  paint();
  requestAnimationFrame(frame);
}

function paint() {
  renderer.resize();
  const ctx = renderer.ctx;
  const d = renderer.dpr || 1;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#11160f';
  ctx.fillRect(0, 0, renderer.width, renderer.height);

  renderer.drawWorld();
  renderer.drawActors(world, 0);

  if (shell.screen === 'title') {
    renderer.drawTitle();
  } else if (shell.screen === 'results') {
    renderer.drawResults(world);
  } else {
    renderer.drawHud(world, shell);
    if (shell.paused) renderer.drawPause();
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  void d;
}

// ---------------------------------------------------------------- staged frames

function runShot(name) {
  renderer.resize();
  const staged = stageScene(world, renderer, name);
  shell.screen = staged.screen;
  shell.bestLap = 74.32;
  if (staged.screen === 'results') {
    shell.bestLap = 38.91;
  }
  renderer.camera.snap(world.player, renderer.width, renderer.height);
  say(describe());

  // Paint twice through requestAnimationFrame, then announce the frame is ready.
  requestAnimationFrame(() => {
    paint();
    requestAnimationFrame(() => {
      paint();
      window.__shotReady = true;
    });
  });
}

// ---------------------------------------------------------------- boot

renderer.resize();
renderer.camera.snap(world.player, renderer.width, renderer.height);
input.attach(window);
input.onFirstKey = () => audio.start();
window.addEventListener('resize', () => {
  renderer.resize();
  renderer.camera.clampToWorld(renderer.width, renderer.height);
});

window.addEventListener('keydown', (event) => {
  if (event.code === 'KeyM') audio.start();
});

// The harness reads this: the world, the renderer, the input, the sound and a snapshot of the shell.
window.__game = {
  world,
  renderer,
  audio,
  input,
  get screen() {
    return shell.screen;
  },
  state() {
    const p = world.player;
    return {
      screen: shell.screen,
      paused: shell.paused,
      place: p.place,
      lap: world.lapOf(p),
      laps: LAPS,
      lapDoneCount: p.lapsDone,
      speed: Math.round(p.speed),
      x: Math.round(p.x * 100) / 100,
      y: Math.round(p.y * 100) / 100,
      angle: Math.round(p.angle * 1000) / 1000,
      held: p.held,
      clock: Math.round(world.clock * 1000) / 1000,
      finished: p.finished,
      over: world.over,
      progress: Math.round(p.progress),
      onTrack: p.onTrack,
      order: (world.order ?? world.karts).map((k) => ({ place: k.place, name: nameOf(k), id: k.id })),
    };
  },
  /** Test hook: run the race forward without a real frame loop, as fast as the CPU allows. */
  advance(seconds) {
    const steps = Math.round(seconds / STEP);
    for (let i = 0; i < steps; i++) {
      if (shell.screen !== 'race') break;
      stepOnce();
    }
    return window.__game.state();
  },
  start: startRace,
  seed,
};

if (shot !== null) {
  runShot(shot);
} else {
  say(describe());
  requestAnimationFrame(frame);
}
