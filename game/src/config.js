// Every tuned number in Apex Kart Run lives here, so the rest of the code reads as rhythm
// rather than arithmetic. Units are world units for length, seconds for time, radians for angles.

// ---------------------------------------------------------------- the world

export const WORLD_WIDTH = 2760;
export const WORLD_HEIGHT = 1900;

// Physics runs in fixed steps; a frame that takes longer than MAX_FRAME_TIME drops the extra
// time instead of replaying it, so a slow tab never turns into a fast-forward.
export const STEP = 1 / 60;
export const MAX_FRAME_TIME = 0.2;

// ---------------------------------------------------------------- the circuit

export const CONTROL_POINTS = [
  [392, 1382],
  [256, 1036],
  [340, 680],
  [640, 390],
  [1040, 300],
  [1400, 430],
  [1700, 280],
  [2100, 330],
  [2420, 610],
  [2460, 1040],
  [2160, 1330],
  [1760, 1400],
  [1450, 1170],
  [1159, 1251],
  [820, 1560],
  [699, 1150],
];

export const SAMPLE_COUNT = 480;
export const SPLINE_TENSION = 0.5;

export const HALF_WIDTH = 132;
export const SHOULDER = 26;
// A kart is "on track" while its centre is within the half width plus half the shoulder:
// the shoulder is a rumble strip, not a car park.
export const ON_TRACK_LIMIT = HALF_WIDTH + SHOULDER * 0.5;

export const CURB_LENGTH = 46;
export const CURB_RED = '#d64545';
export const CURB_WHITE = '#f2f0e8';

// Nearest-point lookup: a uniform grid of cells, each listing the samples near it.
export const GRID_CELL = 160;
export const GRID_REACH = HALF_WIDTH + SHOULDER + 260;
export const HINT_WINDOW = 26;

// ---------------------------------------------------------------- boost pads

export const PAD_COUNT = 6;
export const PAD_FIRST = 0.08;
export const PAD_STEP = 0.158;
export const PAD_LENGTH = 120;
export const PAD_WIDTH = 74;

// ---------------------------------------------------------------- item crates

export const CRATE_PLACES = 10;
export const CRATE_FIRST = 0.035;
export const CRATE_STEP = 0.0975;
export const CRATE_LANE = 0.52;
export const CRATE_RADIUS = 27;
export const CRATE_RESPAWN = 4.5;

// Seven slips: two boosts, two rockets, one slick, and the pool is drawn by index.
export const ITEM_POOL = ['boost', 'boost', 'rocket', 'rocket', 'slick'];

// ---------------------------------------------------------------- a kart

export const KART_RADIUS = 26;
export const MAX_SPEED = 560;
export const BOOST_SPEED = 800;
export const ACCEL = 520;
export const BRAKE = 760;
export const REVERSE_SPEED = 150;

export const ROLL_DRAG = 0.62;
export const OFFSET_DRAG = 3.4;
export const ROLL_STOP = 3;

export const STEER_RATE = 2.65;
export const STEER_REST = 0.55;
export const STEER_REF_SPEED = 170;
export const STEER_EASE = 12;

export const BOOST_TIME = 1.5;
export const BOOST_EASE = 4.2;

export const SPIN_TIME = 1.1;
export const SPIN_RATE = 12.5;
export const SPIN_DRAG = 3.4;

export const GRIP_ON_TRACK = 9;
export const GRIP_OFF_TRACK = 3.5;

export const SLICK_DRAG = 0.5;
export const SLICK_WOBBLE = 46;

export const KART_COLORS = [
  { body: '#3aa0ff', dark: '#1d5f9e' },
  { body: '#ff5d5d', dark: '#9c2f2f' },
  { body: '#ffc94a', dark: '#a87b16' },
  { body: '#7fdc6a', dark: '#3f7d33' },
];

export const PLAYER_COLOR_INDEX = 2;

// ---------------------------------------------------------------- the race

export const KART_COUNT = 4;
export const LAPS = 3;
export const COUNTDOWN = 3.2;

// Grid gaps: 96 units between the two karts in a row, 118 between rows.
export const GRID_START_BEHIND = 96;
export const GRID_ROW_GAP = 118;
export const GRID_LANE_GAP = 96;
// The player starts this far off the line, as a fraction of the half width.
export const GRID_LANE = 0.42;

export const SEPARATE_FRONT_LOSS = 0.06;
export const SEPARATE_BACK_LOSS = 0.02;

// ---------------------------------------------------------------- items in flight

export const ROCKET_SPEED = 980;
export const ROCKET_LIFE = 2.6;
export const ROCKET_TURN = 3.4;
export const ROCKET_SEEK = 700;
export const ROCKET_HIT = 40;
export const ROCKET_SPARKS = 10;

export const SLICK_LIFE = 14;
export const SLICK_RADIUS = 52;
export const SLICK_SPIN = 0.8;

export const ITEM_COOLDOWN = 0.5;

// ---------------------------------------------------------------- the drivers

export const DRIVERS = [
  { name: 'Aim', lookBias: 1.15, lane: 0.34, courage: 0.9, eagerness: 0.62 },
  { name: 'Flick', lookBias: 0.86, lane: -0.48, courage: 0.72, eagerness: 0.9 },
  { name: 'Grip', lookBias: 1.0, lane: 0.05, courage: 1.0, eagerness: 0.4 },
];

export const DRIVER_LOOK_MIN = 120;
export const DRIVER_LOOK_MAX = 430;
export const DRIVER_LOOK_SPEED = 0.62;
export const DRIVER_STEER_GAIN = 2.4;
export const DRIVER_OFFTRACK_GAIN = 3.6;
export const DRIVER_BEND_AHEAD = 260;
export const DRIVER_BEND_LIMIT = 0.55;
export const DRIVER_BRAKE_SPEED = 0.78;
export const DRIVER_BRAKE_THROTTLE = 0.62;
export const DRIVER_ROCKET_AHEAD_MIN = 60;
export const DRIVER_ROCKET_AHEAD_MAX = 520;
export const DRIVER_ROCKET_RANGE = 620;
export const DRIVER_ROCKET_CONE = 0.5;
export const DRIVER_ROCKET_ODDS = 0.8;
export const DRIVER_SLICK_BEHIND_MIN = 40;
export const DRIVER_SLICK_BEHIND_MAX = 240;
export const DRIVER_BOOST_SPEED = 0.7;
export const DRIVER_BOOST_BEND = 0.35;

// ---------------------------------------------------------------- the camera

export const CAMERA_ZOOM = 0.95;
export const CAMERA_EASE = 3.2;
export const CAMERA_LEAD_MAX = 75;
export const CAMERA_LEAD_SPEED = 560;

// ---------------------------------------------------------------- sound

export const ENGINE_MIN_HZ = 58;
export const ENGINE_MAX_HZ = 188;
export const ENGINE_GAIN = 0.05;
export const MIXER_DEFAULT = 0.8;

// ---------------------------------------------------------------- the shell

export const DEFAULT_SEED = 20261222;
export const RESULTS_AUTOPILOT_LIMIT = 400;
